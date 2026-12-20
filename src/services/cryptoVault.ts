// =============================================================================
// Stage 6 — Real Web Crypto Vault (PBKDF2-SHA256 + AES-GCM Authenticated Seal)
// - Uses Web Crypto API: PBKDF2 (150,000 iterations, SHA-256, 16-byte CSPRNG salt)
//   to derive an AES-GCM 256-bit CryptoKey, sealing user records with a fresh 12B IV
//   into a `.nailix-vault.json` archive + integrity SHA-256 digest.
// =============================================================================

import { assertNoSecretLikeFields } from '../infrastructure/identity/secretHygiene';
import { SalonRepository } from '../infrastructure/storage/salonRepository';
import { computeSHA256Detailed } from '../simulation/cryptocloud';
import { Appointment, ChatMessage, PortfolioItem, Review } from '../types';

export interface VaultBackupPayload {
  appointments: Appointment[];
  reviews: Review[];
  portfolio: PortfolioItem[];
  chats: ChatMessage[];
}

export interface SealedVaultEnvelope {
  format: 'nailix-vault-v1';
  algorithm: 'PBKDF2-SHA256+AES-GCM';
  kdfIterations: number;
  saltBase64: string;
  ivBase64: string;
  ciphertextBase64: string;
  payloadSha256: string;
  createdAt: string;
  recordCounts: {
    appointments: number;
    reviews: number;
    portfolio: number;
    chats: number;
  };
}

const PBKDF2_ITERATIONS = 150_000;

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

async function deriveVaultKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto Subtle API is unavailable in this browser context.');
  }
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function sealVaultBackup(
  data: VaultBackupPayload,
  passphrase: string
): Promise<{
  filename: string;
  blob: Blob;
  envelope: SealedVaultEnvelope;
  checksum: string;
}> {
  const trimmedPass = passphrase.trim();
  if (trimmedPass.length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }

  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle || !cryptoObj.getRandomValues) {
    throw new Error('Web Crypto API is required to seal vault backups.');
  }

  const filteredPayload: VaultBackupPayload = {
    appointments: SalonRepository.filterUserRecords(data.appointments),
    reviews: SalonRepository.filterUserRecords(data.reviews),
    portfolio: SalonRepository.filterUserRecords(data.portfolio),
    chats: SalonRepository.filterUserRecords(data.chats),
  };

  const plaintext = JSON.stringify({
    exportedAt: new Date().toISOString(),
    payload: filteredPayload,
  });
  assertNoSecretLikeFields(plaintext);

  const { hash: payloadSha256 } = await computeSHA256Detailed(plaintext);
  const salt = cryptoObj.getRandomValues(new Uint8Array(16));
  const iv = cryptoObj.getRandomValues(new Uint8Array(12));
  const key = await deriveVaultKey(trimmedPass, salt);

  const cipherBuf = await cryptoObj.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    new TextEncoder().encode(plaintext)
  );

  const envelope: SealedVaultEnvelope = {
    format: 'nailix-vault-v1',
    algorithm: 'PBKDF2-SHA256+AES-GCM',
    kdfIterations: PBKDF2_ITERATIONS,
    saltBase64: toBase64(salt),
    ivBase64: toBase64(iv),
    ciphertextBase64: toBase64(new Uint8Array(cipherBuf)),
    payloadSha256,
    createdAt: new Date().toISOString(),
    recordCounts: {
      appointments: filteredPayload.appointments.length,
      reviews: filteredPayload.reviews.length,
      portfolio: filteredPayload.portfolio.length,
      chats: filteredPayload.chats.length,
    },
  };

  const json = JSON.stringify(envelope, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `nailix_vault_${dateStr}.nailix-vault.json`;

  return { filename, blob, envelope, checksum: payloadSha256 };
}

export async function openVaultBackup(
  rawJson: string,
  passphrase: string
): Promise<VaultBackupPayload> {
  const trimmedPass = passphrase.trim();
  if (trimmedPass.length < 6) {
    throw new Error('Passphrase must be at least 6 characters.');
  }
  let parsed: Partial<SealedVaultEnvelope>;
  try {
    parsed = JSON.parse(rawJson) as Partial<SealedVaultEnvelope>;
  } catch {
    throw new Error('Invalid vault file: malformed JSON.');
  }

  if (
    parsed.format !== 'nailix-vault-v1' ||
    !parsed.saltBase64 ||
    !parsed.ivBase64 ||
    !parsed.ciphertextBase64
  ) {
    throw new Error('Unrecognized vault archive format.');
  }

  const salt = fromBase64(parsed.saltBase64);
  const iv = fromBase64(parsed.ivBase64);
  const ciphertext = fromBase64(parsed.ciphertextBase64);
  const key = await deriveVaultKey(trimmedPass, salt);

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext)
    );
  } catch {
    throw new Error('Wrong passphrase or tampered vault archive (AES-GCM tag mismatch).');
  }

  const plainText = new TextDecoder().decode(plainBuf);
  const { hash } = await computeSHA256Detailed(plainText);
  if (parsed.payloadSha256 && parsed.payloadSha256 !== hash) {
    throw new Error('Vault SHA-256 digest mismatch.');
  }

  const decoded = JSON.parse(plainText) as { payload?: Partial<VaultBackupPayload> };
  const payload = decoded.payload ?? {};
  return {
    appointments: Array.isArray(payload.appointments) ? payload.appointments : [],
    reviews: Array.isArray(payload.reviews) ? payload.reviews : [],
    portfolio: Array.isArray(payload.portfolio) ? payload.portfolio : [],
    chats: Array.isArray(payload.chats) ? payload.chats : [],
  };
}
