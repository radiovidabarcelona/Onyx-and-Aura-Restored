// =============================================================================
// Stage 6 — Real EIP-1193 Browser Wallet Service (MetaMask / Rabby / Coinbase)
// - Detects window.ethereum, requests signer account access honestly, computes
//   deposit wei payload, triggers native eth_sendTransaction, and persists the
//   resulting txHash onto the Nailix server audit ledger.
// - Never generates fake tx hashes when window.ethereum is absent.
// =============================================================================

import type { CryptoDepositRecord } from '../types';

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

export function isEvmWalletAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.ethereum?.request === 'function';
}

export async function connectEvmWallet(): Promise<{
  address: string;
  chainIdHex: string;
}> {
  if (!isEvmWalletAvailable() || !window.ethereum) {
    throw new Error('No EIP-1193 browser wallet extension (MetaMask / Rabby) detected.');
  }
  const accounts = (await window.ethereum.request({
    method: 'eth_requestAccounts',
  })) as string[];
  const address = Array.isArray(accounts) && typeof accounts[0] === 'string' ? accounts[0] : '';
  if (!address) {
    throw new Error('Wallet connection rejected or returned no accounts.');
  }
  const chainIdHex = (await window.ethereum.request({ method: 'eth_chainId' })) as string;
  return {
    address,
    chainIdHex: typeof chainIdHex === 'string' ? chainIdHex : '0x1',
  };
}

export function usdToWeiHex(amountUsd: number, ethPriceUsd: number = 3200): string {
  const ethAmount = Math.max(0.0001, amountUsd / ethPriceUsd);
  const weiBigInt = BigInt(Math.round(ethAmount * 1e9)) * BigInt(1e9);
  return `0x${weiBigInt.toString(16)}`;
}

export async function sendAndRecordEvmDeposit(params: {
  bookingReferenceId: string;
  artistId: string;
  serviceId: string;
  tipPercentage: number;
  amountUsd: number;
  recipientAddress: string;
}): Promise<CryptoDepositRecord> {
  if (!isEvmWalletAvailable() || !window.ethereum) {
    throw new Error('No EIP-1193 browser wallet detected in this browser.');
  }

  const { address, chainIdHex } = await connectEvmWallet();
  const recipient = /^0x[a-fA-F0-9]{40}$/.test(params.recipientAddress)
    ? params.recipientAddress
    : address;
  const valueWeiHex = usdToWeiHex(params.amountUsd);

  const txHash = (await window.ethereum.request({
    method: 'eth_sendTransaction',
    params: [
      {
        from: address,
        to: recipient,
        value: valueWeiHex,
      },
    ],
  })) as string;

  if (typeof txHash !== 'string' || !/^0x[a-fA-F0-9]{64}$/.test(txHash)) {
    throw new Error('Wallet did not return a valid transaction hash.');
  }

  const res = await fetch('/api/payments/crypto-intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      bookingReferenceId: params.bookingReferenceId,
      artistId: params.artistId,
      serviceId: params.serviceId,
      tipPercentage: params.tipPercentage,
      txHash,
      payerAddress: address,
      recipientAddress: recipient,
      chainIdHex,
      valueWeiHex,
    }),
  });

  const payload = (await res.json()) as {
    ok?: boolean;
    deposit?: CryptoDepositRecord;
    error?: string;
  };
  if (!res.ok || !payload.deposit) {
    throw new Error(payload.error || `Server rejected crypto deposit receipt (${res.status}).`);
  }

  return payload.deposit;
}
