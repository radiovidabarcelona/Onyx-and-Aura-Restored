import React, { useEffect, useState } from 'react';
import { X, ShieldCheck, CheckCircle2, CreditCard, Lock, Wallet, ExternalLink } from 'lucide-react';
import { Artist, NailService, PaymentCurrency, PortfolioItem, Appointment } from '../types';
import { createShortId } from '../domain/ids';
import { PaymentProviderCapabilities } from '../domain/payments';
import { AuthoritativeDepositQuote } from '../domain/serviceCatalog';
import {
  createServerHostedCheckoutSession,
  fetchServerDepositQuote,
  resolveActivePaymentCapabilities,
} from '../infrastructure/payments/hostedCheckoutProvider';
import { defaultPaymentProvider } from '../infrastructure/payments/mockPaymentProvider';
import {
  connectEvmWallet,
  isEvmWalletAvailable,
  sendAndRecordEvmDeposit,
} from '../services/evmWalletProvider';
import { normalizeTimeSlotTo24h } from '../utils/calendarSync';
import { CornerFlourish } from './OrnamentalFlourish';
import { CalendarSyncButtons } from './CalendarSyncButtons';

interface BookingDetailsPayload {
  artist: Artist;
  service: NailService;
  date: string;
  timeSlot: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  customNotes: string;
  enablePush: boolean;
  enableSMS: boolean;
  referenceLook?: PortfolioItem;
}

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookingDetails: BookingDetailsPayload | null;
  onPaymentSuccess: (appointment: Appointment) => void;
  onHostedPendingCreated?: (appointment: Appointment) => Promise<void> | void;
}

const RATES: Record<PaymentCurrency, { rate: number; symbol: string; isCrypto: boolean }> = {
  USD: { rate: 1.0, symbol: '$', isCrypto: false },
  EUR: { rate: 0.92, symbol: '€', isCrypto: false },
  GBP: { rate: 0.79, symbol: '£', isCrypto: false },
  USDC: { rate: 1.0, symbol: 'USDC', isCrypto: true },
  ETH: { rate: 0.00034, symbol: 'ETH', isCrypto: true },
  SOL: { rate: 0.0071, symbol: 'SOL', isCrypto: true },
  NAIL: { rate: 4.5, symbol: '$NAIL [SIM]', isCrypto: true },
};

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  bookingDetails,
  onPaymentSuccess,
  onHostedPendingCreated,
}) => {
  if (!isOpen || !bookingDetails) return null;

  return (
    <CheckoutModalContent
      onClose={onClose}
      bookingDetails={bookingDetails}
      onPaymentSuccess={onPaymentSuccess}
      onHostedPendingCreated={onHostedPendingCreated}
    />
  );
};

interface CheckoutModalContentProps {
  onClose: () => void;
  bookingDetails: BookingDetailsPayload;
  onPaymentSuccess: (appointment: Appointment) => void;
  onHostedPendingCreated?: (appointment: Appointment) => Promise<void> | void;
}

const CheckoutModalContent: React.FC<CheckoutModalContentProps> = ({
  onClose,
  bookingDetails,
  onPaymentSuccess,
  onHostedPendingCreated,
}) => {
  const [selectedCurrency, setSelectedCurrency] = useState<PaymentCurrency>('ETH');
  const [tipPercentage, setTipPercentage] = useState<number>(18);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<PaymentProviderCapabilities>(() =>
    defaultPaymentProvider.getCapabilities()
  );
  const [serverQuote, setServerQuote] = useState<AuthoritativeDepositQuote | null>(null);
  const [walletAvailable] = useState<boolean>(() => isEvmWalletAvailable());
  const [connectedWallet, setConnectedWallet] = useState<{
    address: string;
    chainIdHex: string;
  } | null>(null);

  const [completedTx, setCompletedTx] = useState<{
    txHash: string;
    isRealSha256: boolean;
    isRealWalletTx?: boolean;
    totalAmount: string;
    currency: PaymentCurrency;
  } | null>(null);
  const [confirmedAppointment, setConfirmedAppointment] = useState<Appointment | null>(null);

  useEffect(() => {
    let active = true;
    resolveActivePaymentCapabilities()
      .then((caps) => {
        if (active) setCapabilities(caps);
      })
      .catch(() => undefined);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const currencyInfo = RATES[selectedCurrency];
  const isHostedStripeFlow = !currencyInfo.isCrypto && !capabilities.isSimulated;
  const isRealEvmWalletFlow =
    (selectedCurrency === 'ETH' || selectedCurrency === 'USDC') && walletAvailable;

  const canonicalTimeSlot =
    normalizeTimeSlotTo24h(bookingDetails.timeSlot) ?? bookingDetails.timeSlot;

  useEffect(() => {
    if (!isHostedStripeFlow) {
      setServerQuote(null);
      return;
    }
    let active = true;
    fetchServerDepositQuote({
      artistId: bookingDetails.artist.id,
      serviceId: bookingDetails.service.id,
      tipPercentage,
    })
      .then((quote) => {
        if (active) setServerQuote(quote);
      })
      .catch(() => {
        if (active) setServerQuote(null);
      });
    return () => {
      active = false;
    };
  }, [isHostedStripeFlow, bookingDetails.artist.id, bookingDetails.service.id, tipPercentage]);

  const basePriceUSD =
    isHostedStripeFlow && serverQuote ? serverQuote.basePriceUsd : bookingDetails.service.priceUSD;
  const tipAmountUSD =
    isHostedStripeFlow && serverQuote
      ? serverQuote.tipAmountUsd
      : Math.round((basePriceUSD * tipPercentage) / 100);
  const totalUSD =
    isHostedStripeFlow && serverQuote ? serverQuote.totalUsd : basePriceUSD + tipAmountUSD;

  const convertedTotal = (totalUSD * currencyInfo.rate).toFixed(currencyInfo.isCrypto ? 4 : 2);

  const handleConnectWallet = async () => {
    setErrorMessage(null);
    try {
      const info = await connectEvmWallet();
      setConnectedWallet(info);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to connect wallet.');
    }
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessing(true);
    setErrorMessage(null);

    try {
      const bookingRefId = createShortId('apt');

      if (isHostedStripeFlow) {
        const { intent, hostedCheckoutUrl } = await createServerHostedCheckoutSession({
          bookingReferenceId: bookingRefId,
          artistId: bookingDetails.artist.id,
          serviceId: bookingDetails.service.id,
          tipPercentage,
          displayCurrency: selectedCurrency,
          appointmentDate: bookingDetails.date,
          appointmentTimeSlot: canonicalTimeSlot,
        });

        const pendingAppointment: Appointment = {
          id: bookingRefId,
          clientName: bookingDetails.clientName,
          clientPhone: bookingDetails.clientPhone,
          clientEmail: bookingDetails.clientEmail,
          artistId: bookingDetails.artist.id,
          artistName: bookingDetails.artist.name,
          artistAvatar: bookingDetails.artist.avatar,
          serviceId: bookingDetails.service.id,
          serviceName: bookingDetails.service.name,
          durationMinutes: bookingDetails.service.durationMinutes,
          price: Number((intent.amountMinor / 100).toFixed(2)),
          currency: intent.currency,
          date: bookingDetails.date,
          timeSlot: canonicalTimeSlot,
          status: 'pending',
          escrowTxHash: intent.id,
          remindersEnabled: bookingDetails.enablePush || bookingDetails.enableSMS,
          pushReminderScheduled: bookingDetails.enablePush,
          smsReminderScheduled: bookingDetails.enableSMS,
          referenceLookTitle: bookingDetails.referenceLook?.title,
          referenceLookImage: bookingDetails.referenceLook?.image,
          customNotes: bookingDetails.customNotes,
          createdAt: intent.createdAt,
          origin: 'user',
        };
        await onHostedPendingCreated?.(pendingAppointment);

        window.location.assign(hostedCheckoutUrl);
        return;
      }

      if (isRealEvmWalletFlow) {
        const deposit = await sendAndRecordEvmDeposit({
          bookingReferenceId: bookingRefId,
          artistId: bookingDetails.artist.id,
          serviceId: bookingDetails.service.id,
          tipPercentage,
          amountUsd: totalUSD,
          recipientAddress: bookingDetails.artist.walletAddress,
        });

        const newAppointment: Appointment = {
          id: bookingRefId,
          clientName: bookingDetails.clientName,
          clientPhone: bookingDetails.clientPhone,
          clientEmail: bookingDetails.clientEmail,
          artistId: bookingDetails.artist.id,
          artistName: bookingDetails.artist.name,
          artistAvatar: bookingDetails.artist.avatar,
          serviceId: bookingDetails.service.id,
          serviceName: bookingDetails.service.name,
          durationMinutes: bookingDetails.service.durationMinutes,
          price: Number(deposit.amountUsd.toFixed(2)),
          currency: selectedCurrency,
          cryptoEquivalent: `${convertedTotal} ${currencyInfo.symbol}`,
          date: bookingDetails.date,
          timeSlot: canonicalTimeSlot,
          status: 'escrow_locked',
          escrowTxHash: deposit.txHash,
          remindersEnabled: bookingDetails.enablePush || bookingDetails.enableSMS,
          pushReminderScheduled: bookingDetails.enablePush,
          smsReminderScheduled: bookingDetails.enableSMS,
          referenceLookTitle: bookingDetails.referenceLook?.title,
          referenceLookImage: bookingDetails.referenceLook?.image,
          customNotes: bookingDetails.customNotes,
          createdAt: deposit.recordedAt,
          origin: 'user',
        };

        setCompletedTx({
          txHash: deposit.txHash,
          isRealSha256: true,
          isRealWalletTx: true,
          totalAmount: convertedTotal,
          currency: selectedCurrency,
        });
        setConfirmedAppointment(newAppointment);
        onPaymentSuccess(newAppointment);
        return;
      }

      const intent = await defaultPaymentProvider.createDepositIntent({
        bookingReferenceId: bookingRefId,
        artistId: bookingDetails.artist.id,
        serviceId: bookingDetails.service.id,
        amountUsd: totalUSD,
        displayCurrency: selectedCurrency,
      });

      const session = await defaultPaymentProvider.confirmDeposit({
        intent,
        idempotencyKey: `idem-${bookingRefId}`,
      });

      const newAppointment: Appointment = {
        id: bookingRefId,
        clientName: bookingDetails.clientName,
        clientPhone: bookingDetails.clientPhone,
        clientEmail: bookingDetails.clientEmail,
        artistId: bookingDetails.artist.id,
        artistName: bookingDetails.artist.name,
        artistAvatar: bookingDetails.artist.avatar,
        serviceId: bookingDetails.service.id,
        serviceName: bookingDetails.service.name,
        durationMinutes: bookingDetails.service.durationMinutes,
        price: totalUSD,
        currency: selectedCurrency,
        cryptoEquivalent: currencyInfo.isCrypto
          ? `${convertedTotal} ${currencyInfo.symbol}`
          : undefined,
        date: bookingDetails.date,
        timeSlot: canonicalTimeSlot,
        status: 'escrow_locked',
        escrowTxHash: session.authorizationRef,
        remindersEnabled: bookingDetails.enablePush || bookingDetails.enableSMS,
        pushReminderScheduled: bookingDetails.enablePush,
        smsReminderScheduled: bookingDetails.enableSMS,
        referenceLookTitle: bookingDetails.referenceLook?.title,
        referenceLookImage: bookingDetails.referenceLook?.image,
        customNotes: bookingDetails.customNotes,
        createdAt: session.recordedAt,
      };

      setCompletedTx({
        txHash: session.authorizationRef,
        isRealSha256: session.isRealSha256,
        totalAmount: convertedTotal,
        currency: selectedCurrency,
      });
      setConfirmedAppointment(newAppointment);
      onPaymentSuccess(newAppointment);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to complete checkout request.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Close checkout dialog"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-sm cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-modal-title"
        className="relative z-10 w-full max-w-xl rounded-xl bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-xl flex flex-col max-h-[92vh] overflow-hidden"
      >
        <CornerFlourish position="top-left" />
        <CornerFlourish position="top-right" />

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)]">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-mono text-[var(--accent)]">
                STEP 2 OF 2 · MULTI-CURRENCY DEPOSIT
              </span>
              <span
                className={`px-1.5 py-0.5 text-[9px] font-mono font-semibold rounded border tracking-wider ${
                  isHostedStripeFlow || isRealEvmWalletFlow
                    ? 'bg-emerald-500/10 text-[var(--success)] border-emerald-500/35'
                    : 'bg-red-500/10 text-[var(--danger)] border-red-500/35'
                }`}
              >
                {isHostedStripeFlow
                  ? 'STRIPE HOSTED CHECKOUT'
                  : isRealEvmWalletFlow
                    ? 'EIP-1193 BROWSER WALLET'
                    : '[SIM] DEMO PREVIEW'}
              </span>
            </div>
            <h2
              id="checkout-modal-title"
              className="font-display text-xl font-medium text-[var(--text)]"
            >
              {isHostedStripeFlow
                ? 'Deposit Checkout (Stripe SAQ-A)'
                : isRealEvmWalletFlow
                  ? 'EIP-1193 Wallet Deposit Checkout'
                  : 'Deposit Checkout [SIM]'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        {!completedTx ? (
          <form
            onSubmit={(e) => {
              void handlePay(e);
            }}
            className="p-6 overflow-y-auto space-y-5"
          >
            {errorMessage && (
              <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/35 text-xs text-[var(--danger)]">
                {errorMessage}
              </div>
            )}

            {/* Order Summary Item */}
            <div className="p-4 bg-[var(--surface-muted)] rounded-lg border border-[var(--border)] flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono text-[var(--accent)]">BOOKING SUMMARY</span>
                <h4 className="text-sm font-medium text-[var(--text)]">
                  {bookingDetails.service.name}
                </h4>
                <p className="text-xs text-[var(--text-secondary)]">
                  With {bookingDetails.artist.name} · {bookingDetails.date} at {canonicalTimeSlot}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-mono text-base font-medium text-[var(--text)] tabular-nums">
                  ${basePriceUSD} USD
                </p>
                <p className="text-[10px] text-[var(--text-muted)]">
                  {bookingDetails.service.durationMinutes} mins
                </p>
              </div>
            </div>

            {/* Currency Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p
                  id="checkout-currency-label"
                  className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  Select Payment Currency
                </p>
                {selectedCurrency === 'NAIL' && (
                  <span className="text-[11px] text-[var(--success)] font-mono">
                    [SIM] Demo Token Preview
                  </span>
                )}
              </div>
              <div
                role="group"
                aria-labelledby="checkout-currency-label"
                className="grid grid-cols-4 sm:grid-cols-7 gap-2"
              >
                {(['ETH', 'USDC', 'SOL', 'NAIL', 'USD', 'EUR', 'GBP'] as PaymentCurrency[]).map(
                  (curr) => {
                    const isSelected = selectedCurrency === curr;
                    return (
                      <button
                        key={curr}
                        type="button"
                        onClick={() => setSelectedCurrency(curr)}
                        className={`py-2 px-1 text-xs font-mono font-medium rounded-lg border text-center transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)]'
                        }`}
                      >
                        {curr}
                      </button>
                    );
                  }
                )}
              </div>
              {isHostedStripeFlow && selectedCurrency !== 'USD' && (
                <p className="text-[11px] text-[var(--warning)]">
                  Display estimate ~{convertedTotal} {selectedCurrency}; Stripe Checkout settles
                  authoritatively in USD (${totalUSD} USD).
                </p>
              )}
            </div>

            {/* Tip Selection */}
            <div className="space-y-2">
              <p
                id="checkout-tip-label"
                className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
              >
                Add Master Artist Gratuity
              </p>
              <div
                role="group"
                aria-labelledby="checkout-tip-label"
                className="grid grid-cols-4 gap-2"
              >
                {[0, 15, 18, 22].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setTipPercentage(pct)}
                    className={`py-2 text-xs font-mono rounded-lg border transition-colors cursor-pointer tabular-nums ${
                      tipPercentage === pct
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)] font-medium'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {pct === 0 ? 'No Tip' : `${pct}% (+$${Math.round((basePriceUSD * pct) / 100)})`}
                  </button>
                ))}
              </div>
            </div>

            {/* Payment Method Interface */}
            {currencyInfo.isCrypto ? (
              isRealEvmWalletFlow ? (
                <div className="p-4 bg-[var(--surface-muted)] rounded-lg border border-emerald-500/35 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)] flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-[var(--success)]" />
                      <span>Browser EIP-1193 Signer Detected</span>
                    </span>
                    <span className="font-mono text-[var(--success)] text-[11px]">
                      {connectedWallet ? `Chain ${connectedWallet.chainIdHex}` : 'Ready to Connect'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1 p-2.5 bg-[var(--surface)] rounded-md border border-[var(--border)] font-mono text-xs text-[var(--text)] truncate">
                      {connectedWallet
                        ? connectedWallet.address
                        : 'Click Connect Wallet or Confirm Deposit to sign via MetaMask/Rabby'}
                    </div>
                    {!connectedWallet && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleConnectWallet();
                        }}
                        className="px-3 py-2 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-[var(--success)] text-xs font-mono hover:bg-emerald-500/25 cursor-pointer"
                      >
                        Connect
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Signs real `eth_sendTransaction` via your browser wallet and logs the resulting
                    txHash in Express (`/api/payments/crypto-intent`).
                  </p>
                </div>
              ) : (
                <div className="p-4 bg-[var(--surface-muted)] rounded-lg border border-red-500/30 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)] flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>Wallet Preview [SIM]</span>
                    </span>
                    <span className="font-mono text-[var(--danger)] text-[11px]">
                      {walletAvailable ? '[SIM] Token Not Supported' : '[SIM] No Wallet Extension'}
                    </span>
                  </div>
                  <div className="p-2.5 bg-[var(--surface)] rounded-md border border-[var(--border)] font-mono text-xs text-[var(--text)] truncate">
                    0xSIM_WALLET_71cA9...8E29 (Demo Preview)
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    [SIM] Install MetaMask/Rabby and select ETH/USDC for live `window.ethereum`
                    signing; current mode creates a local preview record only.
                  </p>
                </div>
              )
            ) : (
              <div
                className={`p-4 bg-[var(--surface-muted)] rounded-lg border space-y-2.5 ${
                  isHostedStripeFlow ? 'border-emerald-500/35' : 'border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-secondary)] flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>{capabilities.label}</span>
                  </span>
                  <span
                    className={`text-[10px] font-mono ${
                      isHostedStripeFlow ? 'text-[var(--success)]' : 'text-[var(--danger)]'
                    }`}
                  >
                    {isHostedStripeFlow ? 'SAQ-A · ZERO CARD INPUTS' : '[SIM] ZERO CARD INPUTS'}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  {capabilities.notice}
                </p>
              </div>
            )}

            {/* Honest Deposit Notice Box */}
            <div
              className={`p-3.5 rounded-lg border flex items-start gap-3 ${
                isHostedStripeFlow || isRealEvmWalletFlow
                  ? 'bg-emerald-500/5 border-emerald-500/30'
                  : 'bg-red-500/5 border-red-500/30'
              }`}
            >
              <ShieldCheck
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  isHostedStripeFlow || isRealEvmWalletFlow
                    ? 'text-[var(--success)]'
                    : 'text-[var(--danger)]'
                }`}
              />
              <div className="text-xs space-y-1">
                <p className="font-medium text-[var(--text)]">
                  {isHostedStripeFlow
                    ? 'Stripe Hosted Checkout (SAQ-A)'
                    : isRealEvmWalletFlow
                      ? 'Client-Signed EIP-1193 Wallet Transaction'
                      : 'Demo Deposit Guarantee [SIM]'}
                </p>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isHostedStripeFlow
                    ? 'You will be redirected to Stripe Hosted Checkout. Nailix never renders card inputs or sees PAN/CVC details.'
                    : isRealEvmWalletFlow
                      ? 'Your browser wallet signs and submits the deposit transaction directly; Nailix stores your transaction receipt in Express.'
                      : '[SIM] Local session simulation: no real money, card charge, or smart contract execution takes place. Booking state lives in memory for this browser session.'}
                </p>
              </div>
            </div>

            {/* Total Breakdown */}
            <div className="space-y-1.5 pt-3 border-t border-[var(--border)] text-xs">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Service Base</span>
                <span className="font-mono tabular-nums">${basePriceUSD}</span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Gratuity ({tipPercentage}%)</span>
                <span className="font-mono tabular-nums">${tipAmountUSD}</span>
              </div>
              <div className="flex justify-between text-[var(--text)] font-medium text-sm pt-2 border-t border-[var(--border)]">
                <span>
                  {isHostedStripeFlow
                    ? 'Stripe Charge Total (USD)'
                    : isRealEvmWalletFlow
                      ? `Wallet Deposit (${selectedCurrency})`
                      : 'Simulated Total [SIM]'}
                </span>
                <span className="font-mono text-base text-[var(--accent)] tabular-nums">
                  {isHostedStripeFlow
                    ? `$${totalUSD} USD`
                    : `${convertedTotal} ${selectedCurrency} ($${totalUSD} USD)`}
                </span>
              </div>
            </div>

            {/* Submit Button */}
            <div className="pt-1">
              <button
                type="submit"
                disabled={isProcessing}
                className="w-full py-3 text-xs font-medium editorial-btn-primary flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isProcessing ? (
                  <>
                    <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                    <span>
                      {isHostedStripeFlow
                        ? 'Connecting to Stripe Checkout...'
                        : isRealEvmWalletFlow
                          ? 'Awaiting Wallet Signature...'
                          : 'Saving Demo Booking [SIM]...'}
                    </span>
                  </>
                ) : isHostedStripeFlow ? (
                  <>
                    <ExternalLink className="w-4 h-4" />
                    <span>Proceed to Stripe Checkout (${totalUSD} USD)</span>
                  </>
                ) : isRealEvmWalletFlow ? (
                  <>
                    <Wallet className="w-4 h-4" />
                    <span>
                      Sign Wallet Deposit ({convertedTotal} {selectedCurrency})
                    </span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>
                      Confirm Demo Deposit ({convertedTotal} {selectedCurrency}) [SIM]
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          /* Confirmation State */
          <div className="p-8 text-center space-y-5 overflow-y-auto">
            <div className="w-14 h-14 rounded-full bg-emerald-500/10 text-[var(--success)] flex items-center justify-center mx-auto border border-emerald-500/30">
              <CheckCircle2 className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <h3 className="font-display text-2xl font-medium text-[var(--text)]">
                {completedTx.isRealWalletTx
                  ? 'Wallet Deposit Recorded'
                  : 'Demo Booking Recorded [SIM]'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                Your session with{' '}
                <span className="text-[var(--text)] font-medium">{bookingDetails.artist.name}</span>{' '}
                for{' '}
                <span className="text-[var(--text)] font-medium">
                  {bookingDetails.service.name}
                </span>{' '}
                is set for{' '}
                <span className="text-[var(--accent)] font-medium">{bookingDetails.date}</span> at{' '}
                <span className="text-[var(--accent)] font-medium">{canonicalTimeSlot}</span>.
              </p>
            </div>

            {/* Transaction Hash */}
            <div
              className={`p-3 bg-[var(--surface-muted)] rounded-lg border text-left text-xs font-mono space-y-1 ${
                completedTx.isRealWalletTx ? 'border-emerald-500/35' : 'border-red-500/35'
              }`}
            >
              <div className="flex justify-between text-[var(--text-secondary)] text-[11px]">
                <span className="flex items-center gap-1.5">
                  {!completedTx.isRealWalletTx && (
                    <span className="px-1 py-0.2 bg-red-500/15 text-[var(--danger)] rounded text-[9px] font-bold">
                      [SIM]
                    </span>
                  )}
                  <span>
                    {completedTx.isRealWalletTx ? 'EVM WALLET TX HASH' : 'LOCAL BOOKING REF'}
                  </span>
                </span>
                <span
                  className={`font-semibold ${
                    completedTx.isRealWalletTx ? 'text-[var(--success)]' : 'text-[var(--danger)]'
                  }`}
                >
                  {completedTx.isRealWalletTx
                    ? 'SERVER RECORDED RECEIPT'
                    : completedTx.isRealSha256
                      ? '[SIM] LOCAL SHA-256'
                      : '[SIM] PSEUDOHASH (non-HTTPS)'}
                </span>
              </div>
              <p className="text-[var(--text)] truncate">{completedTx.txHash}</p>
              <div className="flex justify-between text-[11px] text-[var(--text-secondary)] pt-1">
                <span>
                  Amount: {completedTx.totalAmount} {completedTx.currency}
                </span>
                <span>
                  {completedTx.isRealWalletTx ? 'Server Ledger' : 'Browser Session [SIM]'}
                </span>
              </div>
            </div>

            {/* Reminder Badge */}
            <div className="text-xs text-[var(--text-secondary)] space-y-1">
              {bookingDetails.enableSMS && (
                <p>
                  ✓ [SIM] SMS carrier webhook optional — in-app reminder scheduled for{' '}
                  {bookingDetails.clientPhone}
                </p>
              )}
              {bookingDetails.enablePush && (
                <p>✓ Server-scheduled push alert queued on Express `/api/reminders`</p>
              )}
            </div>

            {confirmedAppointment && (
              <div className="pt-2 text-left">
                <CalendarSyncButtons
                  appointment={confirmedAppointment}
                  artist={bookingDetails.artist}
                  variant="banner"
                />
              </div>
            )}

            <div className="pt-3 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="editorial-btn-primary px-6 py-2.5 text-xs font-medium cursor-pointer"
              >
                Return to Salon
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
