// =============================================================================
// Stage 4 · Sprint 4.4 — Hardened Express API Router
// - WebAuthn: per-IP rate-limited & challenge-quota isolated; mandatory
//   authData/attestationObject COSE/SPKI binding + 409 anti-squatting on
//   /register; server-authoritative role assignment (Q-01, Q-02, Q-06).
// - Payments: server-calculated catalog deposit pricing (Q-03), deterministic
//   booking idempotency, Origin mutation checks (Q-07), minimal /health (Q-06),
//   and sanitized Stripe webhook error responses (Q-09).
// =============================================================================

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express, { NextFunction, Request, Response, Router } from 'express';
import { createId, createShortId } from '../domain/ids';
import { isAllowedPaymentCurrency, toPublicDepositIntentView } from '../domain/payments';
import {
  isSafeReviewIdentifier,
  toEligibleBookingView,
  validateCreateReviewPayload,
} from '../domain/reviews';
import {
  CanonicalServiceCatalogEntry,
  resolveAuthoritativeDepositQuote,
} from '../domain/serviceCatalog';
import { ServerErrorCode } from '../i18n/messages';
import {
  AdCategory,
  AdTargetAudience,
  ChatMessage,
  CryptoDepositRecord,
  FriendJurorRecord,
  ModerationCaseRecord,
  PortfolioItem,
  ServerReminderRecord,
  ServiceCategory,
  SponsoredAd,
  UserRole,
} from '../types';
import { normalizeTimeSlotTo24h } from '../utils/calendarSync';
import { ServerSecurityAuditLog } from './auditLog';
import { defaultChallengeStubStore, WebAuthnChallengeStubStore } from './challengeService';
import { registerInstagramApiRoutes } from './oauthInstagram';
import {
  resolveTrustedCheckoutOriginUrl,
  validateMutationOriginHeader,
  validateRpIdForOrigin,
  validateWebAuthnOrigin,
} from './originPolicy';
import { createSlidingWindowRateLimiter, getClientIpKey } from './rateLimiter';
import type { RealtimeHub } from './realtimeHub';
import { InMemoryServerStateStore, ServerStateStore } from './serverStore';
import { ServerSessionService } from './sessionService';
import { StripeCheckoutConflictError, StripeHostedCheckoutService } from './stripeProvider';
import {
  verifyAssertionSignatureOnServer,
  verifyRegistrationBindingOnServer,
} from './webAuthnServerVerifier';

function asyncRoute(
  fn: (req: Request, res: Response) => Promise<void>
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    void fn(req, res).catch(next);
  };
}

function extractClientDataOrigin(clientDataJSONBase64Url: string): string | undefined {
  try {
    const padded = clientDataJSONBase64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const raw = Buffer.from(`${padded}${'='.repeat(padLen)}`, 'base64').toString('utf8');
    const parsed = JSON.parse(raw) as { origin?: unknown };
    return typeof parsed.origin === 'string' ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
}

function hashInviteCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

function resolveConfiguredInviteHashes(explicit?: string[]): string[] {
  const envRaw = process.env.NAILIX_MASTER_INVITE_CODES ?? '';
  const combined = [
    ...(explicit ?? []),
    ...envRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ];
  return Array.from(
    new Set(combined.filter((code) => code.length >= 16).map((code) => hashInviteCode(code)))
  );
}

export interface FoundationRouterDependencies {
  challengeStore?: WebAuthnChallengeStubStore;
  stateStore?: ServerStateStore;
  sessionService?: ServerSessionService;
  stripeService?: StripeHostedCheckoutService;
  realtimeHub?: RealtimeHub;
  allowedOrigins?: string[];
  auditLog?: ServerSecurityAuditLog;
  isProduction?: boolean;
  masterInviteCodes?: string[];
  serviceCatalog?: readonly CanonicalServiceCatalogEntry[];
  rateLimits?: {
    windowMs?: number;
    authMax?: number;
    checkoutMax?: number;
    reviewMax?: number;
  };
}

export function createFoundationApiRouter(
  challengeStoreOrDeps:
    WebAuthnChallengeStubStore | FoundationRouterDependencies = defaultChallengeStubStore
): Router {
  const deps: FoundationRouterDependencies =
    challengeStoreOrDeps instanceof WebAuthnChallengeStubStore
      ? { challengeStore: challengeStoreOrDeps }
      : challengeStoreOrDeps;

  const challengeStore = deps.challengeStore ?? defaultChallengeStubStore;
  const stateStore = deps.stateStore ?? new InMemoryServerStateStore();
  const sessionService = deps.sessionService ?? new ServerSessionService({ store: stateStore });
  const stripeService =
    deps.stripeService ?? new StripeHostedCheckoutService({ store: stateStore });
  const realtimeHub = deps.realtimeHub;
  const explicitOrigins = deps.allowedOrigins;
  const auditLog = deps.auditLog ?? new ServerSecurityAuditLog();
  const isProduction = deps.isProduction ?? process.env.NODE_ENV === 'production';

  const validInviteHashes = resolveConfiguredInviteHashes(deps.masterInviteCodes);

  const matchConfiguredInviteHash = (candidate: string): string | null => {
    if (candidate.length < 16) return null;
    const candidateBuf = Buffer.from(hashInviteCode(candidate), 'hex');
    let matched: string | null = null;
    for (const configuredHash of validInviteHashes) {
      const configuredBuf = Buffer.from(configuredHash, 'hex');
      if (
        configuredBuf.length === candidateBuf.length &&
        timingSafeEqual(candidateBuf, configuredBuf)
      ) {
        matched = configuredHash;
      }
    }
    return matched;
  };

  const windowMs = deps.rateLimits?.windowMs ?? 60_000;
  const authRateLimiter = createSlidingWindowRateLimiter({
    windowMs,
    maxRequests: deps.rateLimits?.authMax ?? 60,
    bucketLabel: 'auth',
    onRateLimited: (_key, label) => {
      auditLog.record('security.rate_limited', 'rejected', label);
    },
  });
  const checkoutRateLimiter = createSlidingWindowRateLimiter({
    windowMs,
    maxRequests: deps.rateLimits?.checkoutMax ?? 20,
    bucketLabel: 'checkout',
    onRateLimited: (_key, label) => {
      auditLog.record('security.rate_limited', 'rejected', label);
    },
  });
  const reviewRateLimiter = createSlidingWindowRateLimiter({
    windowMs,
    maxRequests: deps.rateLimits?.reviewMax ?? 20,
    bucketLabel: 'review',
    onRateLimited: (_key, label) => {
      auditLog.record('security.rate_limited', 'rejected', label);
    },
  });

  const requireTrustedOrigin = (req: Request, res: Response): boolean => {
    const check = validateMutationOriginHeader({ req, explicitOrigins, isProduction });
    if (!check.ok) {
      auditLog.record('security.origin.rejected', 'rejected', check.error);
      const code: ServerErrorCode = 'origin_untrusted';
      res.status(403).json({ code, error: check.error });
      return false;
    }
    return true;
  };

  const router = express.Router();

  // Never allow proxies or Service Workers to cache API auth cookies, challenges, or intents
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // Stripe webhook route MUST receive raw Buffer BEFORE express.json() alters formatting
  router.post(
    '/payments/webhooks/stripe',
    express.raw({ type: 'application/json', limit: '256kb' }),
    asyncRoute(async (req, res) => {
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));

      try {
        const result = await stripeService.handleWebhookEvent({
          rawBody,
          signatureHeader: req.header('stripe-signature'),
        });
        if (result.rejectedReason) {
          auditLog.record('payments.webhook.rejected', 'rejected', result.rejectedReason);
        } else if (result.unmatched) {
          auditLog.record('payments.webhook.unmatched', 'rejected', result.eventType);
        } else if (result.newStatus === 'released' || result.newStatus === 'partially_refunded') {
          auditLog.record(
            'payments.refund.processed',
            'ok',
            `${result.eventType}:${result.newStatus}`
          );
        } else {
          auditLog.record(
            result.duplicate ? 'payments.webhook.duplicate' : 'payments.webhook.processed',
            'ok',
            result.eventType
          );
        }
        res.status(200).json(result);
      } catch (err) {
        const internalMsg = err instanceof Error ? err.message : 'Invalid Stripe webhook payload.';
        auditLog.record('payments.webhook.rejected', 'rejected', internalMsg);
        // Q-09: never reflect raw internal parser/signature details to untrusted callers
        res.status(400).json({
          received: false,
          code: 'webhook_invalid' satisfies ServerErrorCode,
          error: 'Invalid Stripe webhook.',
        });
      }
    })
  );

  // Stage 6: Larger 2MB JSON parser strictly scoped to portfolio image uploads
  router.post(
    '/portfolio',
    express.json({ limit: '2mb' }),
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      const artistId = typeof body.artistId === 'string' ? body.artistId.trim().slice(0, 64) : '';
      const artistName =
        typeof body.artistName === 'string' && body.artistName.trim()
          ? body.artistName.trim().slice(0, 80)
          : 'Nailix Studio Artist';
      const artistHandle =
        typeof body.artistHandle === 'string' && body.artistHandle.trim()
          ? body.artistHandle.trim().slice(0, 64)
          : '@nailix.studio';
      const artistAvatar =
        typeof body.artistAvatar === 'string' && body.artistAvatar.trim()
          ? body.artistAvatar.trim().slice(0, 512)
          : '/assets/images/avatar_master_artist_1790123890131.jpg';
      const image = typeof body.image === 'string' ? body.image.trim() : '';
      const description =
        typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '';
      const category = (
        typeof body.category === 'string' ? body.category.trim() : 'Sculptural 3D Chrome'
      ) as ServiceCategory;
      const priceUSD =
        typeof body.priceUSD === 'number' && Number.isFinite(body.priceUSD) && body.priceUSD > 0
          ? Math.min(2000, Math.round(body.priceUSD))
          : 150;
      const durationMinutes =
        typeof body.durationMinutes === 'number' &&
        Number.isFinite(body.durationMinutes) &&
        body.durationMinutes > 0
          ? Math.min(360, Math.round(body.durationMinutes))
          : 90;
      const materials = Array.isArray(body.materials)
        ? body.materials
            .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
            .slice(0, 8)
        : ['Hard Builder Gel', 'Chrome Pigment'];

      const validImage =
        /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image) ||
        /^https:\/\/[^\s"'<>]+$/i.test(image) ||
        /^\/assets\/images\/[A-Za-z0-9_.-]+$/.test(image);

      if (!title || !artistId || !validImage) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error:
            'Valid title, artistId, and safe image (data URL or HTTPS image link) are required.',
        });
        return;
      }

      const rawId =
        typeof body.id === 'string' && isSafeReviewIdentifier(body.id, 64)
          ? body.id.trim()
          : createShortId('look');
      const contentHash = `0x${createHash('sha256')
        .update(`${rawId}|${artistId}|${title}|${image.slice(0, 256)}`, 'utf8')
        .digest('hex')}`;

      const item: PortfolioItem = {
        id: rawId,
        title,
        artistId,
        artistName,
        artistHandle,
        artistAvatar,
        category,
        image,
        likes: 1,
        saves: 0,
        date:
          typeof body.date === 'string' && body.date
            ? body.date
            : new Date().toISOString().slice(0, 10),
        description: description || `${title} published to Nailix studio catalog.`,
        materials,
        durationMinutes,
        priceUSD,
        ...(typeof body.igPostId === 'string' && body.igPostId ? { igPostId: body.igPostId } : {}),
        ...(typeof body.igLikes === 'number' ? { igLikes: body.igLikes } : {}),
        contentHash,
        origin: 'user',
      };

      const saved = await stateStore.upsertPortfolioItem(item);
      const ledgerEntry = await stateStore.appendAuditEntry({
        eventType: 'portfolio.published',
        summary: `Published look "${saved.title}" by ${saved.artistName}`,
        payload: { id: saved.id, artistId: saved.artistId, contentHash: saved.contentHash },
      });
      realtimeHub?.broadcast('portfolio:added', { item: saved });
      realtimeHub?.broadcast('ledger:entry', { entry: ledgerEntry });

      res.status(201).json({ ok: true, item: saved });
    })
  );

  router.use(express.json({ limit: '128kb' }));

  // Stage 6: Third-Party Instagram OAuth 2.0 API routes
  registerInstagramApiRoutes(router, { isProduction, explicitOrigins });

  // Q-06: Public health probe exposes minimal { ok: true } only
  router.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  router.get('/payments/provider', (_req, res) => {
    res.json(stripeService.getProviderStatus());
  });

  // V-05: Server-authoritative catalog pricing quote endpoint
  router.get('/payments/quote', (req, res) => {
    const artistId = typeof req.query.artistId === 'string' ? req.query.artistId.trim() : '';
    const serviceId = typeof req.query.serviceId === 'string' ? req.query.serviceId.trim() : '';
    const rawTip =
      typeof req.query.tipPercentage === 'string' ? Number(req.query.tipPercentage) : 0;

    if (!artistId || !serviceId || !Number.isFinite(rawTip)) {
      res.status(400).json({
        code: 'invalid_request' satisfies ServerErrorCode,
        error: 'Valid artistId, serviceId, and tipPercentage query parameters are required.',
      });
      return;
    }

    const quoteRes = resolveAuthoritativeDepositQuote({
      artistId,
      serviceId,
      tipPercentage: rawTip,
      catalog: deps.serviceCatalog,
    });
    if (!quoteRes.ok) {
      res.status(400).json({
        code: 'quote_invalid' satisfies ServerErrorCode,
        error: quoteRes.error,
      });
      return;
    }

    res.status(200).json({ ok: true, quote: quoteRes.quote });
  });

  router.post(
    '/payments/checkout-session',
    checkoutRateLimiter,
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      if (!stripeService.isConfigured()) {
        res.status(503).json({
          code: 'stripe_unavailable' satisfies ServerErrorCode,
          error: 'Stripe Hosted Checkout is not configured on the server; use [SIM] demo preview.',
          providerStatus: stripeService.getProviderStatus(),
        });
        return;
      }

      const bookingReferenceId =
        typeof body.bookingReferenceId === 'string' ? body.bookingReferenceId.trim() : '';
      const artistId = typeof body.artistId === 'string' ? body.artistId.trim() : '';
      const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
      const tipPercentage = typeof body.tipPercentage === 'number' ? body.tipPercentage : 0;

      if (body.displayCurrency !== undefined && !isAllowedPaymentCurrency(body.displayCurrency)) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'Unsupported displayCurrency.',
        });
        return;
      }
      const displayCurrency =
        body.displayCurrency !== undefined && isAllowedPaymentCurrency(body.displayCurrency)
          ? body.displayCurrency
          : 'USD';

      const rawDate =
        typeof body.appointmentDate === 'string' ? body.appointmentDate.trim() : undefined;
      const rawTimeSlotInput =
        typeof body.appointmentTimeSlot === 'string' ? body.appointmentTimeSlot.trim() : undefined;
      if (rawDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'Invalid appointmentDate format (expected YYYY-MM-DD).',
        });
        return;
      }
      let normalizedTimeSlot: string | undefined;
      if (rawTimeSlotInput !== undefined) {
        const parsedSlot = normalizeTimeSlotTo24h(rawTimeSlotInput);
        if (!parsedSlot) {
          res.status(400).json({
            code: 'invalid_request' satisfies ServerErrorCode,
            error: 'Invalid appointmentTimeSlot format (expected HH:MM).',
          });
          return;
        }
        normalizedTimeSlot = parsedSlot;
      }

      if (
        !bookingReferenceId ||
        bookingReferenceId.length > 64 ||
        !artistId ||
        artistId.length > 64 ||
        !serviceId ||
        serviceId.length > 64
      ) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'Valid bookingReferenceId, artistId, and serviceId (max 64 chars) are required.',
        });
        return;
      }

      // Q-03: Server computes price & canonical labels from authoritative catalog (ignores client amountUsd)
      const quoteRes = resolveAuthoritativeDepositQuote({
        artistId,
        serviceId,
        tipPercentage,
        catalog: deps.serviceCatalog,
      });

      if (!quoteRes.ok) {
        auditLog.record('payments.checkout.rejected', 'rejected', quoteRes.error);
        res.status(400).json({
          code: 'quote_invalid' satisfies ServerErrorCode,
          error: quoteRes.error,
        });
        return;
      }

      const originResolution = resolveTrustedCheckoutOriginUrl({
        candidateOriginUrl: typeof body.originUrl === 'string' ? body.originUrl : undefined,
        req,
        explicitOrigins,
        isProduction,
      });

      if (!originResolution.ok) {
        auditLog.record('payments.checkout.rejected', 'rejected', originResolution.error);
        res.status(400).json({
          code: 'origin_untrusted' satisfies ServerErrorCode,
          error: originResolution.error,
        });
        return;
      }

      const activeSession = await sessionService.getActiveSessionFromRequest(req);
      const ownerCredentialId =
        activeSession?.verificationLevel === 'server_spki_verified'
          ? activeSession.credentialId
          : undefined;

      try {
        const intent = await stripeService.createHostedCheckoutSession({
          bookingReferenceId,
          artistId: quoteRes.quote.artistId,
          artistName: quoteRes.quote.artistName,
          serviceId: quoteRes.quote.serviceId,
          serviceName: quoteRes.quote.serviceName,
          amountUsd: quoteRes.quote.totalUsd,
          displayCurrency,
          originUrl: originResolution.originUrl,
          appointmentDate: rawDate,
          appointmentTimeSlot: normalizedTimeSlot,
          ...(ownerCredentialId ? { ownerCredentialId } : {}),
        });
        auditLog.record('payments.checkout.created', 'ok', intent.providerId);
        res.status(201).json({ intent, hostedCheckoutUrl: intent.hostedCheckoutUrl });
      } catch (err) {
        if (err instanceof StripeCheckoutConflictError) {
          auditLog.record('payments.checkout.rejected', 'rejected', err.message);
          res.status(409).json({
            code: 'checkout_conflict' satisfies ServerErrorCode,
            error: err.message,
          });
          return;
        }
        const msg =
          err instanceof Error ? err.message : 'Unable to create Stripe Hosted Checkout session.';
        auditLog.record('payments.checkout.rejected', 'rejected', msg);
        res.status(502).json({
          code: 'stripe_unavailable' satisfies ServerErrorCode,
          error: 'Unable to initialize Stripe Hosted Checkout session.',
        });
      }
    })
  );

  // V-02: Return minimal non-sensitive intent status view (no hostedCheckoutUrl / providerId)
  router.get(
    '/payments/intents/:intentId',
    asyncRoute(async (req, res) => {
      const intentId = typeof req.params.intentId === 'string' ? req.params.intentId : '';
      if (!intentId || intentId.length > 96) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'Missing or invalid intentId.',
        });
        return;
      }
      const intent = await stateStore.getDepositIntent(intentId);
      if (!intent) {
        res.status(404).json({
          code: 'intent_not_found' satisfies ServerErrorCode,
          error: 'Deposit intent not found.',
        });
        return;
      }
      res.json({ intent: toPublicDepositIntentView(intent) });
    })
  );

  router.post('/auth/webauthn/challenge', authRateLimiter, (req, res) => {
    if (!requireTrustedOrigin(req, res)) return;

    const body =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const ceremony = body.ceremony === 'registration' ? 'registration' : 'authentication';
    // Q-02: Challenge ignores client-supplied role; server enforces client default on register
    const clientKey = getClientIpKey(req);

    const issued = challengeStore.issueChallenge({ ceremony, clientKey });
    auditLog.record('auth.challenge.issued', 'ok', ceremony);
    res.status(200).json(issued);
  });

  router.post(
    '/auth/webauthn/register',
    authRateLimiter,
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
      const credentialId = typeof body.credentialId === 'string' ? body.credentialId.trim() : '';
      const rawIdInput = typeof body.rawIdBase64Url === 'string' ? body.rawIdBase64Url.trim() : '';
      if (rawIdInput && rawIdInput !== credentialId) {
        res.status(400).json({
          registered: false,
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'credentialId must match rawIdBase64Url.',
        });
        return;
      }
      const rawIdBase64Url = rawIdInput || credentialId;
      const publicKeySpkiBase64Url =
        typeof body.publicKeySpkiBase64Url === 'string' ? body.publicKeySpkiBase64Url.trim() : '';
      const clientDataJSONBase64Url =
        typeof body.clientDataJSONBase64Url === 'string' ? body.clientDataJSONBase64Url : '';
      const authenticatorDataBase64Url =
        typeof body.authenticatorDataBase64Url === 'string'
          ? body.authenticatorDataBase64Url
          : undefined;
      const attestationObjectBase64Url =
        typeof body.attestationObjectBase64Url === 'string'
          ? body.attestationObjectBase64Url
          : undefined;
      const bodyExpectedOrigin =
        typeof body.expectedOrigin === 'string' ? body.expectedOrigin : undefined;
      const rpId = typeof body.rpId === 'string' ? body.rpId.trim().toLowerCase() : '';
      const displayName =
        typeof body.displayName === 'string' && body.displayName.trim()
          ? body.displayName.trim().slice(0, 64)
          : 'Salon Guest';
      const algorithm = typeof body.algorithm === 'number' ? body.algorithm : -7;
      const masterInviteCode =
        typeof body.masterInviteCode === 'string' ? body.masterInviteCode.trim() : '';

      if (
        !challengeId ||
        !credentialId ||
        !publicKeySpkiBase64Url ||
        !clientDataJSONBase64Url ||
        !rpId ||
        (!authenticatorDataBase64Url && !attestationObjectBase64Url)
      ) {
        res.status(400).json({
          registered: false,
          code: 'invalid_request' satisfies ServerErrorCode,
          error:
            'challengeId, credentialId, publicKeySpkiBase64Url, clientDataJSONBase64Url, rpId, and authenticatorData/attestationObject are required.',
        });
        return;
      }

      const consumed = challengeStore.consumeChallengeRecord(challengeId);
      if (consumed.status !== 'ok') {
        const err =
          consumed.status === 'expired'
            ? 'Registration challenge expired (TTL exceeded).'
            : 'Unknown or already-consumed registration challenge.';
        const code: ServerErrorCode =
          consumed.status === 'expired' ? 'challenge_expired' : 'challenge_invalid';
        auditLog.record('auth.register.rejected', 'rejected', err);
        res.status(400).json({ registered: false, code, error: err });
        return;
      }

      if (consumed.record.ceremony !== 'registration') {
        const err = 'Challenge was not issued for WebAuthn registration.';
        auditLog.record('auth.register.rejected', 'rejected', err);
        res.status(400).json({
          registered: false,
          code: 'challenge_invalid' satisfies ServerErrorCode,
          error: err,
        });
        return;
      }

      // Q-01: Prevent credentialId squatting/overwriting without active session ownership
      const existingCred = await stateStore.getPasskey(credentialId);
      const allCreds = await stateStore.listPasskeysByRole();
      const conflictingRawId = allCreds.find(
        (c) => c.rawIdBase64Url === rawIdBase64Url && c.id !== credentialId
      );
      if (conflictingRawId) {
        auditLog.record('auth.register.conflict', 'rejected', 'rawId-conflict');
        res.status(409).json({
          registered: false,
          code: 'credential_conflict' satisfies ServerErrorCode,
          error: 'Credential rawId is already registered.',
        });
        return;
      }

      if (existingCred) {
        const activeSession = await sessionService.getActiveSessionFromRequest(req);
        const ownsExisting =
          activeSession !== null &&
          activeSession.credentialId === credentialId &&
          activeSession.verificationLevel === 'server_spki_verified';
        if (!ownsExisting) {
          auditLog.record('auth.register.conflict', 'rejected', 'credentialId-conflict');
          res.status(409).json({
            registered: false,
            code: 'credential_conflict' satisfies ServerErrorCode,
            error: 'Credential ID is already registered.',
          });
          return;
        }
      }

      // Q-02 & V-04: Role is NEVER taken from client body/challenge. Default is 'client'.
      let assignedRole: UserRole = existingCred?.role ?? 'client';
      let matchedInviteHash: string | null = null;
      if (masterInviteCode) {
        const candidateHash = matchConfiguredInviteHash(masterInviteCode);
        const alreadyConsumed = candidateHash
          ? await stateStore.isMasterInviteHashConsumed(candidateHash)
          : false;
        if (!candidateHash || alreadyConsumed) {
          auditLog.record('auth.master.rejected', 'rejected', 'invalid-invite-code');
          res.status(403).json({
            registered: false,
            code: 'invite_invalid' satisfies ServerErrorCode,
            error: 'Invalid or already consumed master invite code.',
          });
          return;
        }
        matchedInviteHash = candidateHash;
        assignedRole = 'master';
      }

      const clientOrigin = extractClientDataOrigin(clientDataJSONBase64Url);
      const originCheck = validateWebAuthnOrigin({
        clientOrigin,
        bodyExpectedOrigin,
        req,
        explicitOrigins,
        isProduction,
      });
      if (!originCheck.ok) {
        auditLog.record('auth.register.rejected', 'rejected', originCheck.error);
        res.status(400).json({
          registered: false,
          code: 'origin_untrusted' satisfies ServerErrorCode,
          error: originCheck.error,
        });
        return;
      }

      if (!validateRpIdForOrigin(rpId, originCheck.authoritativeOrigin)) {
        const err = `WebAuthn rpId "${rpId}" is not permitted for origin ${originCheck.authoritativeOrigin}.`;
        auditLog.record('auth.register.rejected', 'rejected', err);
        res.status(400).json({
          registered: false,
          code: 'origin_untrusted' satisfies ServerErrorCode,
          error: err,
        });
        return;
      }

      const check = verifyRegistrationBindingOnServer({
        expectedChallengeBase64Url: consumed.record.challengeBase64Url,
        clientDataJSONBase64Url,
        publicKeySpkiBase64Url,
        expectedOrigin: originCheck.authoritativeOrigin,
        rpId,
        algorithm,
        role: assignedRole,
        rawIdBase64Url,
        authenticatorDataBase64Url,
        attestationObjectBase64Url,
      });

      if (!check.ok) {
        auditLog.record('auth.register.rejected', 'rejected', check.error);
        res.status(400).json({
          registered: false,
          code: 'signature_invalid' satisfies ServerErrorCode,
          error: check.error,
        });
        return;
      }

      if (matchedInviteHash) {
        const consumedOk = await stateStore.consumeMasterInviteHash(matchedInviteHash);
        if (!consumedOk) {
          auditLog.record('auth.master.rejected', 'rejected', 'concurrent-invite-consume');
          res.status(403).json({
            registered: false,
            code: 'invite_invalid' satisfies ServerErrorCode,
            error: 'Invalid or already consumed master invite code.',
          });
          return;
        }
        auditLog.record('auth.master.promoted', 'ok', 'registration-invite');
      }

      const nowIso = new Date().toISOString();
      await stateStore.upsertPasskey({
        id: credentialId,
        rawIdBase64Url,
        publicKeySpkiBase64Url,
        algorithm,
        displayName,
        role: assignedRole,
        rpId,
        signCount: check.initialSignCount,
        createdAt: existingCred?.createdAt ?? nowIso,
        lastUsedAt: nowIso,
      });

      const session = await sessionService.createAndSetSession(req, res, {
        credentialId,
        displayName,
        role: assignedRole,
        verificationLevel: 'server_spki_verified',
      });

      auditLog.record('auth.register.ok', 'ok', assignedRole);
      res.status(201).json({
        registered: true,
        verificationTier: 'server_spki_verified',
        cryptographicServerVerified: true,
        session,
      });
    })
  );

  // Q-02: Explicit server-side master promotion using a configured one-time invite code
  router.post(
    '/auth/webauthn/promote-master',
    authRateLimiter,
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;

      const activeSession = await sessionService.getActiveSessionFromRequest(req);
      if (!activeSession || activeSession.verificationLevel !== 'server_spki_verified') {
        res.status(401).json({
          code: 'session_required' satisfies ServerErrorCode,
          error: 'Active server_spki_verified session required.',
        });
        return;
      }

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const inviteCode =
        typeof body.masterInviteCode === 'string' ? body.masterInviteCode.trim() : '';

      const stored = await stateStore.getPasskey(activeSession.credentialId);
      if (!stored) {
        res.status(404).json({
          code: 'credential_not_found' satisfies ServerErrorCode,
          error: 'Registered credential for session not found.',
        });
        return;
      }

      // V-04: Match hash and consume atomically via durable store BEFORE role elevation
      const matchedHash = inviteCode ? matchConfiguredInviteHash(inviteCode) : null;
      const consumedOk = matchedHash
        ? await stateStore.consumeMasterInviteHash(matchedHash)
        : false;
      if (!consumedOk) {
        auditLog.record('auth.master.rejected', 'rejected', 'promote-invalid-invite');
        res.status(403).json({
          code: 'invite_invalid' satisfies ServerErrorCode,
          error: 'Invalid or already consumed master invite code.',
        });
        return;
      }

      await stateStore.upsertPasskey({
        ...stored,
        role: 'master',
        lastUsedAt: new Date().toISOString(),
      });
      await sessionService.revokeSessionFromRequest(req, res);
      const updatedSession = await sessionService.createAndSetSession(req, res, {
        credentialId: stored.id,
        displayName: stored.displayName,
        role: 'master',
        verificationLevel: 'server_spki_verified',
      });

      auditLog.record('auth.master.promoted', 'ok', 'session-invite');
      res.status(200).json({
        promoted: true,
        role: 'master',
        session: updatedSession,
      });
    })
  );

  router.post(
    '/auth/webauthn/verify',
    authRateLimiter,
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;

      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
      const clientDataJSONBase64Url =
        typeof body.clientDataJSONBase64Url === 'string' ? body.clientDataJSONBase64Url : '';
      const authenticatorDataBase64Url =
        typeof body.authenticatorDataBase64Url === 'string'
          ? body.authenticatorDataBase64Url
          : undefined;
      const bodyExpectedOrigin =
        typeof body.expectedOrigin === 'string' ? body.expectedOrigin : undefined;
      const credentialId =
        typeof body.credentialId === 'string' ? body.credentialId.trim() : undefined;
      const signatureBase64Url =
        typeof body.signatureBase64Url === 'string' ? body.signatureBase64Url : undefined;

      if (!challengeId || !clientDataJSONBase64Url) {
        res.status(400).json({
          accepted: false,
          code: 'invalid_request' satisfies ServerErrorCode,
          verificationTier: 'challenge_stub_only',
          cryptographicServerVerified: false,
          challengeConsumed: false,
          error: 'challengeId and clientDataJSONBase64Url are required.',
        });
        return;
      }

      const stubCheck = challengeStore.verifyChallengeStub({
        challengeId,
        clientDataJSONBase64Url,
        authenticatorDataBase64Url,
        expectedOrigin: bodyExpectedOrigin,
      });

      if (!stubCheck.accepted) {
        auditLog.record('auth.verify.spki_rejected', 'rejected', stubCheck.error);
        const errText = stubCheck.error ?? '';
        const stubCode: ServerErrorCode = /expired/i.test(errText)
          ? 'challenge_expired'
          : 'challenge_invalid';
        res.status(400).json({ ...stubCheck, code: stubCode });
        return;
      }

      if (stubCheck.ceremony !== 'authentication') {
        const err = 'Verify endpoint accepts authentication challenges only.';
        auditLog.record('auth.verify.spki_rejected', 'rejected', err);
        res.status(400).json({
          accepted: false,
          code: 'challenge_invalid' satisfies ServerErrorCode,
          verificationTier: 'challenge_stub_only',
          cryptographicServerVerified: false,
          challengeConsumed: true,
          error: err,
        });
        return;
      }

      // Server-authoritative origin validation (never blindly trust body.expectedOrigin)
      const originCheck = validateWebAuthnOrigin({
        clientOrigin: stubCheck.origin,
        bodyExpectedOrigin,
        req,
        explicitOrigins,
        isProduction,
      });

      if (!originCheck.ok) {
        auditLog.record('auth.verify.spki_rejected', 'rejected', originCheck.error);
        res.status(400).json({
          accepted: false,
          code: 'origin_untrusted' satisfies ServerErrorCode,
          verificationTier: 'challenge_stub_only',
          cryptographicServerVerified: false,
          challengeConsumed: true,
          error: originCheck.error,
        });
        return;
      }

      // Look up credentialId in persistent server SPKI store
      const storedCred = credentialId ? await stateStore.getPasskey(credentialId) : undefined;
      if (storedCred) {
        // Anti-downgrade guard: registered passkeys MUST present full signature + authenticatorData
        if (!authenticatorDataBase64Url || !signatureBase64Url) {
          const err =
            'Registered credential requires cryptographic signature and authenticatorData; downgrade to challenge stub is rejected.';
          auditLog.record('auth.verify.downgrade_blocked', 'rejected', err);
          res.status(401).json({
            accepted: false,
            code: 'signature_invalid' satisfies ServerErrorCode,
            verificationTier: 'server_spki_verified',
            cryptographicServerVerified: false,
            challengeConsumed: true,
            error: err,
          });
          return;
        }

        const cryptoCheck = verifyAssertionSignatureOnServer({
          storedCredential: storedCred,
          clientDataJSONBase64Url,
          authenticatorDataBase64Url,
          signatureBase64Url,
          expectedOrigin: originCheck.authoritativeOrigin,
        });

        if (!cryptoCheck.cryptographicSignatureValid) {
          auditLog.record('auth.verify.spki_rejected', 'rejected', cryptoCheck.error);
          res.status(401).json({
            accepted: false,
            code: 'signature_invalid' satisfies ServerErrorCode,
            verificationTier: 'server_spki_verified',
            cryptographicServerVerified: false,
            challengeConsumed: true,
            error: cryptoCheck.error,
            warnings: cryptoCheck.warnings,
          });
          return;
        }

        await stateStore.upsertPasskey({
          ...storedCred,
          signCount: cryptoCheck.nextSignCount,
          lastUsedAt: new Date().toISOString(),
        });

        const session = await sessionService.createAndSetSession(req, res, {
          credentialId: storedCred.id,
          displayName: storedCred.displayName,
          role: storedCred.role,
          verificationLevel: 'server_spki_verified',
        });

        auditLog.record('auth.verify.spki_ok', 'ok', storedCred.role);
        res.status(200).json({
          accepted: true,
          verificationTier: 'server_spki_verified',
          cryptographicServerVerified: true,
          challengeConsumed: true,
          ceremony: stubCheck.ceremony,
          origin: originCheck.authoritativeOrigin,
          warnings: cryptoCheck.warnings,
          session,
          notice:
            'Server confirmed ECDSA/RSASSA SPKI assertion signature and issued signed HttpOnly session cookie.',
        });
        return;
      }

      // Honest fallback when credential is not registered in server SPKI store
      auditLog.record('auth.verify.stub_fallback', 'fallback', 'unregistered-credential');
      res.status(200).json(stubCheck);
    })
  );

  router.get(
    '/auth/session',
    asyncRoute(async (req, res) => {
      const session = await sessionService.getActiveSessionFromRequest(req);
      if (!session) {
        res.status(200).json({
          authenticated: false,
          verificationScope: 'client_local_only',
        });
        return;
      }
      res.status(200).json({
        authenticated: true,
        credentialId: session.credentialId,
        displayName: session.displayName,
        role: session.role,
        verificationScope: session.verificationLevel,
        signedInAt: session.createdAt,
        expiresAt: session.expiresAt,
      });
    })
  );

  router.post(
    '/auth/logout',
    authRateLimiter,
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;

      await sessionService.revokeSessionFromRequest(req, res);
      auditLog.record('auth.session.revoked', 'ok');
      res.status(200).json({ signedOut: true });
    })
  );

  // ===========================================================================
  // Sprint 5.2 — Booking-Gated Reviews & Sum-Preserving Server Artist Ratings
  // ===========================================================================
  router.get(
    '/reviews',
    asyncRoute(async (req, res) => {
      let artistFilter: string | undefined;
      if (req.query.artistId !== undefined) {
        if (!isSafeReviewIdentifier(req.query.artistId, 64)) {
          res.status(400).json({
            code: 'invalid_request' satisfies ServerErrorCode,
            error: 'Invalid artistId query parameter.',
          });
          return;
        }
        artistFilter = req.query.artistId.trim();
      }

      const [reviews, artistRatings] = await Promise.all([
        stateStore.listReviews(artistFilter),
        stateStore.listArtistRatingSummaries(artistFilter),
      ]);
      res.status(200).json({
        ok: true,
        reviews,
        artistRatings,
      });
    })
  );

  router.get(
    '/reviews/eligible',
    asyncRoute(async (req, res) => {
      const activeSession = await sessionService.getActiveSessionFromRequest(req);
      if (!activeSession || activeSession.verificationLevel !== 'server_spki_verified') {
        res.status(401).json({
          code: 'session_required' satisfies ServerErrorCode,
          error: 'Active server_spki_verified session required.',
        });
        return;
      }

      const eligibleIntents = await stateStore.listEligibleIntentsForCredential(
        activeSession.credentialId
      );
      const eligibleBookings = eligibleIntents.map((intent) =>
        toEligibleBookingView(intent, deps.serviceCatalog)
      );
      res.status(200).json({
        ok: true,
        eligibleBookings,
      });
    })
  );

  router.post(
    '/reviews',
    reviewRateLimiter,
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;

      const activeSession = await sessionService.getActiveSessionFromRequest(req);
      if (!activeSession || activeSession.verificationLevel !== 'server_spki_verified') {
        auditLog.record('reviews.rejected', 'rejected', 'session_required');
        res.status(401).json({
          code: 'session_required' satisfies ServerErrorCode,
          error: 'Active server_spki_verified session required.',
        });
        return;
      }

      const parsed = validateCreateReviewPayload(req.body);
      if (!parsed.ok) {
        auditLog.record('reviews.rejected', 'rejected', parsed.error);
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: parsed.error,
        });
        return;
      }

      const intent = await stateStore.getDepositIntentByBookingRef(parsed.value.bookingReferenceId);
      if (
        !intent ||
        intent.status !== 'captured' ||
        !intent.ownerCredentialId ||
        intent.ownerCredentialId !== activeSession.credentialId
      ) {
        auditLog.record('reviews.rejected', 'rejected', 'booking_not_eligible');
        res.status(403).json({
          code: 'booking_not_eligible' satisfies ServerErrorCode,
          error:
            'No captured booking owned by the active Passkey session matches this bookingReferenceId.',
        });
        return;
      }

      if (intent.artistId !== parsed.value.artistId) {
        auditLog.record('reviews.rejected', 'rejected', 'review_artist_mismatch');
        res.status(403).json({
          code: 'review_artist_mismatch' satisfies ServerErrorCode,
          error: 'Selected artistId does not match the booked appointment.',
        });
        return;
      }

      const persisted = await stateStore.createOrReplayReview({
        intent,
        input: parsed.value,
        authorCredentialId: activeSession.credentialId,
        authorDisplayName: activeSession.displayName,
        authorRole: activeSession.role,
      });

      if (persisted.outcome === 'conflict') {
        auditLog.record('reviews.rejected', 'rejected', 'review_duplicate');
        res.status(409).json({
          code: 'review_duplicate' satisfies ServerErrorCode,
          error: 'A conflicting review already exists for this bookingReferenceId.',
        });
        return;
      }

      if (persisted.outcome === 'replayed') {
        auditLog.record('reviews.idempotent_replay', 'ok', persisted.review.artistId);
        res.status(200).json({
          ok: true,
          idempotentReplay: true,
          review: persisted.review,
          artistRating: persisted.artistRating,
        });
        return;
      }

      auditLog.record('reviews.created', 'ok', persisted.review.artistId);
      const ledgerEntry = await stateStore.appendAuditEntry({
        eventType: 'review.created',
        summary: `Confirmed booking review for ${persisted.review.artistName} (${persisted.review.rating}/5)`,
        payload: {
          reviewId: persisted.review.id,
          bookingReferenceId: persisted.review.bookingReferenceId,
          artistId: persisted.review.artistId,
        },
      });
      realtimeHub?.broadcast('ledger:entry', { entry: ledgerEntry });
      res.status(201).json({
        ok: true,
        idempotentReplay: false,
        review: persisted.review,
        artistRating: persisted.artistRating,
      });
    })
  );

  // ===========================================================================
  // Stage 6 — Real-Time Chat Concierge, Moderation Quorum, Portfolio, Ads,
  //           Server Reminders, Outbox Sync, Crypto Deposits & SHA-256 Ledger
  // ===========================================================================
  router.get(
    '/chats',
    asyncRoute(async (_req, res) => {
      const messages = await stateStore.listChatMessages();
      res.status(200).json({ ok: true, messages });
    })
  );

  router.post(
    '/chats',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1000) : '';
      const recipientId =
        typeof body.recipientId === 'string' && body.recipientId.trim()
          ? body.recipientId.trim().slice(0, 64)
          : 'art-1';
      const threadId =
        typeof body.threadId === 'string' && body.threadId.trim()
          ? body.threadId.trim().slice(0, 96)
          : `thread_${recipientId}`;
      if (!text) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'Non-empty message text is required.',
        });
        return;
      }

      const activeSession = await sessionService.getActiveSessionFromRequest(req);
      const senderId = activeSession ? activeSession.credentialId : 'guest-client';
      const senderName =
        activeSession?.displayName ||
        (typeof body.senderName === 'string' && body.senderName.trim()
          ? body.senderName.trim().slice(0, 64)
          : 'Studio Guest');
      const senderRole: UserRole =
        activeSession?.role ?? (body.senderRole === 'master' ? 'master' : 'client');

      const rawId =
        typeof body.id === 'string' && isSafeReviewIdentifier(body.id, 64)
          ? body.id.trim()
          : createShortId('msg');

      let quoteAttachment: ChatMessage['quoteAttachment'];
      if (body.quoteAttachment && typeof body.quoteAttachment === 'object') {
        const qa = body.quoteAttachment as Record<string, unknown>;
        if (
          typeof qa.serviceName === 'string' &&
          typeof qa.price === 'number' &&
          Number.isFinite(qa.price) &&
          qa.price > 0
        ) {
          quoteAttachment = {
            serviceName: qa.serviceName.trim().slice(0, 80),
            price: Math.round(qa.price),
            currency: isAllowedPaymentCurrency(qa.currency) ? qa.currency : 'USD',
            durationMinutes:
              typeof qa.durationMinutes === 'number' && Number.isFinite(qa.durationMinutes)
                ? Math.max(15, Math.round(qa.durationMinutes))
                : 90,
          };
        }
      }

      const message: ChatMessage = {
        id: rawId,
        threadId,
        senderId,
        senderName,
        senderRole,
        recipientId,
        text,
        timestamp: new Date().toISOString(),
        ...(quoteAttachment ? { quoteAttachment } : {}),
        origin: 'user',
      };

      const saved = await stateStore.appendChatMessage(message);
      if (saved.created) {
        realtimeHub?.broadcast('chat:message', { message: saved.message });
      }
      res.status(saved.created ? 201 : 200).json({ ok: true, message: saved.message });
    })
  );

  router.get(
    '/moderation',
    asyncRoute(async (_req, res) => {
      const state = await stateStore.getModerationState();
      res.status(200).json({ ok: true, jurors: state.jurors, cases: state.cases });
    })
  );

  router.post(
    '/moderation/jurors',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const handleRaw = typeof body.handle === 'string' ? body.handle.trim().slice(0, 48) : '';
      if (!handleRaw) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'Valid friend handle is required.',
        });
        return;
      }
      const normalizedHandle = handleRaw.startsWith('@') ? handleRaw : `@${handleRaw}`;
      const name =
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 64)
          : normalizedHandle.replace(/^@/, '');

      const juror: FriendJurorRecord = {
        id: createShortId('juror'),
        name,
        handle: normalizedHandle,
        trustWeight: 1,
        status: 'invited',
        joinedAt: new Date().toISOString(),
      };
      const saved = await stateStore.addModerationJuror(juror);
      const state = await stateStore.getModerationState();
      realtimeHub?.broadcast('moderation:updated', state);
      res.status(201).json({ ok: true, juror: saved, ...state });
    })
  );

  router.post(
    '/moderation/cases',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const targetTitle =
        typeof body.targetTitle === 'string' ? body.targetTitle.trim().slice(0, 120) : '';
      const targetArtist =
        typeof body.targetArtist === 'string' ? body.targetArtist.trim().slice(0, 80) : '';
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 280) : '';
      const targetImage =
        typeof body.targetImage === 'string' && body.targetImage.trim()
          ? body.targetImage.trim().slice(0, 512)
          : '/assets/images/portfolio_gaudi_mosaic_nails_1790126128212.jpg';
      if (!targetTitle || !reason) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'targetTitle and reason are required to open a moderation case.',
        });
        return;
      }

      const activeSession = await sessionService.getActiveSessionFromRequest(req);
      const item: ModerationCaseRecord = {
        id: createShortId('case'),
        targetTitle,
        targetArtist: targetArtist || 'Studio Creator',
        targetImage,
        reason,
        submittedBy: activeSession?.displayName ?? 'Community Member',
        submittedAt: new Date().toISOString(),
        approvalsCount: 0,
        rejectionsCount: 0,
        quorumNeeded:
          typeof body.quorumNeeded === 'number' &&
          Number.isFinite(body.quorumNeeded) &&
          body.quorumNeeded >= 2
            ? Math.min(7, Math.round(body.quorumNeeded))
            : 3,
        status: 'voting',
      };

      const saved = await stateStore.createModerationCase(item);
      const ledgerEntry = await stateStore.appendAuditEntry({
        eventType: 'moderation.case_opened',
        summary: `Opened moderation case for "${saved.targetTitle}"`,
        payload: { caseId: saved.id, reason: saved.reason },
      });
      const state = await stateStore.getModerationState();
      realtimeHub?.broadcast('moderation:updated', state);
      realtimeHub?.broadcast('ledger:entry', { entry: ledgerEntry });
      res.status(201).json({ ok: true, item: saved, ...state });
    })
  );

  router.post(
    '/moderation/cases/:caseId/vote',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const caseId = typeof req.params.caseId === 'string' ? req.params.caseId.trim() : '';
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const vote = body.vote === 'approved' || body.vote === 'rejected' ? body.vote : null;
      if (!caseId || !vote) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'Valid caseId and vote ("approved" | "rejected") are required.',
        });
        return;
      }

      const activeSession = await sessionService.getActiveSessionFromRequest(req);
      let voterKey = activeSession ? `sess:${activeSession.credentialId}` : '';
      if (!voterKey) {
        const cookieHeader = req.header('cookie') ?? '';
        const match = /(?:^|;\s*)nailix_voter_id=([A-Za-z0-9_-]+)/.exec(cookieHeader);
        if (match && match[1]) {
          voterKey = `cookie:${match[1]}`;
        } else {
          const freshId = randomBytes(12).toString('hex');
          voterKey = `cookie:${freshId}`;
          const secure =
            req.secure ||
            req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase() === 'https' ||
            isProduction;
          const sameSite = secure ? 'None' : 'Lax';
          const secureAttr = secure ? '; Secure' : '';
          res.setHeader(
            'Set-Cookie',
            `nailix_voter_id=${freshId}; Max-Age=2592000; Path=/; HttpOnly; SameSite=${sameSite}${secureAttr}`
          );
        }
      }

      const voteRes = await stateStore.castModerationVote({ caseId, voterKey, vote });
      if (!voteRes.ok) {
        const status = voteRes.reason === 'not_found' ? 404 : 409;
        res.status(status).json({
          code:
            voteRes.reason === 'already_voted'
              ? ('moderation_vote_conflict' satisfies ServerErrorCode)
              : ('invalid_request' satisfies ServerErrorCode),
          error:
            voteRes.reason === 'not_found'
              ? 'Moderation case not found.'
              : voteRes.reason === 'already_voted'
                ? 'Your vote is already recorded for this case.'
                : 'Moderation case is already resolved.',
        });
        return;
      }

      const ledgerEntry = await stateStore.appendAuditEntry({
        eventType: 'moderation.vote_cast',
        summary: `Quorum vote (${vote}) on "${voteRes.updated.targetTitle}" -> ${voteRes.updated.status}`,
        payload: {
          caseId: voteRes.updated.id,
          approvals: voteRes.updated.approvalsCount,
          rejections: voteRes.updated.rejectionsCount,
          status: voteRes.updated.status,
        },
      });
      const state = await stateStore.getModerationState();
      realtimeHub?.broadcast('moderation:updated', state);
      realtimeHub?.broadcast('ledger:entry', { entry: ledgerEntry });
      res.status(200).json({ ok: true, item: voteRes.updated, ...state });
    })
  );

  router.get(
    '/portfolio',
    asyncRoute(async (_req, res) => {
      const items = await stateStore.listPortfolioItems();
      res.status(200).json({ ok: true, items });
    })
  );

  router.get(
    '/ads',
    asyncRoute(async (_req, res) => {
      const ads = await stateStore.listSponsoredAds();
      res.status(200).json({ ok: true, ads });
    })
  );

  router.post(
    '/ads',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      const brandName =
        typeof body.brandName === 'string' ? body.brandName.trim().slice(0, 80) : '';
      const tagline = typeof body.tagline === 'string' ? body.tagline.trim().slice(0, 140) : '';
      const description =
        typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '';
      if (!title || !brandName || !tagline) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'title, brandName, and tagline are required.',
        });
        return;
      }

      const bannerImage =
        typeof body.bannerImage === 'string' && body.bannerImage.trim()
          ? body.bannerImage.trim().slice(0, 512)
          : '/assets/images/portfolio_baroque_gold_1790126183079.jpg';
      const targetAudience: AdTargetAudience =
        body.targetAudience === 'client' ||
        body.targetAudience === 'master' ||
        body.targetAudience === 'all'
          ? body.targetAudience
          : 'all';
      const category: AdCategory =
        body.category === 'salon_spa' ||
        body.category === 'tools_supplies' ||
        body.category === 'education' ||
        body.category === 'cosmetics'
          ? body.category
          : 'cosmetics';
      const bidPerClickNAIL =
        typeof body.bidPerClickNAIL === 'number' &&
        Number.isFinite(body.bidPerClickNAIL) &&
        body.bidPerClickNAIL > 0
          ? Math.round(body.bidPerClickNAIL * 100) / 100
          : 1.5;

      const rawId =
        typeof body.id === 'string' && isSafeReviewIdentifier(body.id, 64)
          ? body.id.trim()
          : createShortId('ad');

      const ad: SponsoredAd = {
        id: rawId,
        title,
        brandName,
        tagline,
        description: description || tagline,
        targetAudience,
        category,
        bannerImage,
        ctaText:
          typeof body.ctaText === 'string' && body.ctaText.trim()
            ? body.ctaText.trim().slice(0, 48)
            : 'Explore Offer',
        ...(typeof body.discountCode === 'string' && body.discountCode.trim()
          ? { discountCode: body.discountCode.trim().slice(0, 32) }
          : {}),
        ...(typeof body.discountPercent === 'number' && Number.isFinite(body.discountPercent)
          ? { discountPercent: Math.min(90, Math.max(1, Math.round(body.discountPercent))) }
          : {}),
        bidPerClickNAIL,
        impressions: 0,
        clicks: 0,
        isActive: body.isActive !== false,
        sponsoredBadge: 'Sponsored Campaign',
        origin: 'user',
      };

      const saved = await stateStore.upsertSponsoredAd(ad);
      const ads = await stateStore.listSponsoredAds();
      realtimeHub?.broadcast('ads:updated', { ads });
      res.status(201).json({ ok: true, ad: saved, ads });
    })
  );

  router.post(
    '/ads/:adId/event',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const adId = typeof req.params.adId === 'string' ? req.params.adId.trim() : '';
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const eventType =
        body.eventType === 'impression' || body.eventType === 'click' ? body.eventType : null;
      if (!adId || !eventType) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'adId and eventType ("impression" | "click") are required.',
        });
        return;
      }
      const updated = await stateStore.recordAdEvent(adId, eventType);
      if (!updated) {
        res.status(404).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'Campaign not found on server.',
        });
        return;
      }
      const ads = await stateStore.listSponsoredAds();
      realtimeHub?.broadcast('ads:updated', { ads });
      res.status(200).json({ ok: true, ad: updated });
    })
  );

  router.get(
    '/reminders',
    asyncRoute(async (_req, res) => {
      const reminders = await stateStore.listReminders();
      res.status(200).json({
        ok: true,
        externalWebhookConfigured: Boolean(process.env.REMINDER_WEBHOOK_URL?.trim()),
        reminders,
      });
    })
  );

  router.post(
    '/reminders',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const bookingReferenceId =
        typeof body.bookingReferenceId === 'string'
          ? body.bookingReferenceId.trim().slice(0, 64)
          : '';
      const artistName =
        typeof body.artistName === 'string' ? body.artistName.trim().slice(0, 80) : '';
      const serviceName =
        typeof body.serviceName === 'string' ? body.serviceName.trim().slice(0, 80) : '';
      const clientName =
        typeof body.clientName === 'string' && body.clientName.trim()
          ? body.clientName.trim().slice(0, 80)
          : 'Studio Guest';
      const scheduledForIso =
        typeof body.scheduledForIso === 'string' &&
        Number.isFinite(Date.parse(body.scheduledForIso))
          ? new Date(body.scheduledForIso).toISOString()
          : new Date(Date.now() + 5000).toISOString();

      if (!bookingReferenceId || !artistName || !serviceName) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'bookingReferenceId, artistName, and serviceName are required.',
        });
        return;
      }

      const reminder: ServerReminderRecord = {
        id: createShortId('rem'),
        bookingReferenceId,
        artistName,
        serviceName,
        clientName,
        ...(typeof body.clientPhone === 'string' && body.clientPhone.trim()
          ? { clientPhone: body.clientPhone.trim().slice(0, 32) }
          : {}),
        channel: body.channel === 'webhook_sms' ? 'webhook_sms' : 'push',
        scheduledForIso,
        createdAt: new Date().toISOString(),
        status: 'scheduled',
      };

      const saved = await stateStore.upsertReminder(reminder);
      realtimeHub?.broadcast('reminder:scheduled', { reminder: saved });
      res.status(201).json({ ok: true, reminder: saved });
    })
  );

  router.post(
    '/reminders/:id/trigger',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const updated = id ? await stateStore.markReminderDelivered(id) : null;
      if (!updated) {
        res.status(404).json({
          code: 'reminder_not_found' satisfies ServerErrorCode,
          error: 'Scheduled reminder not found.',
        });
        return;
      }
      realtimeHub?.broadcast('reminder:due', { reminder: updated });
      res.status(200).json({ ok: true, reminder: updated });
    })
  );

  router.delete(
    '/reminders/:id',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
      const updated = id ? await stateStore.cancelReminder(id) : null;
      if (!updated) {
        res.status(404).json({
          code: 'reminder_not_found' satisfies ServerErrorCode,
          error: 'Scheduled reminder not found.',
        });
        return;
      }
      res.status(200).json({ ok: true, reminder: updated });
    })
  );

  router.get(
    '/sync/status',
    asyncRoute(async (_req, res) => {
      const [auditChain, chats, portfolio, ads, reminders] = await Promise.all([
        stateStore.verifyAuditChain(),
        stateStore.listChatMessages(),
        stateStore.listPortfolioItems(),
        stateStore.listSponsoredAds(),
        stateStore.listReminders(),
      ]);
      res.status(200).json({
        ok: true,
        connectedClients: realtimeHub?.getPresenceList() ?? [],
        wsConnectedCount: realtimeHub?.getConnectedCount() ?? 0,
        auditChain,
        counts: {
          chats: chats.length,
          portfolio: portfolio.length,
          ads: ads.length,
          reminders: reminders.length,
        },
      });
    })
  );

  router.post(
    '/sync/outbox',
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const mutations = Array.isArray(body.mutations) ? body.mutations : [];
      const ids: string[] = [];
      for (const m of mutations.slice(0, 100)) {
        if (m && typeof m === 'object') {
          const rec = m as Record<string, unknown>;
          if (typeof rec.id === 'string' && rec.id.trim()) {
            ids.push(rec.id.trim());
          }
        }
      }
      if (ids.length === 0) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error: 'At least one outbox mutation id is required.',
        });
        return;
      }

      const acked = await stateStore.ackOutboxMutations(ids);
      const ledgerEntry = await stateStore.appendAuditEntry({
        eventType: 'sync.outbox_flushed',
        summary: `Synced ${acked.newlyAcked.length} client outbox mutation(s) to server state`,
        payload: { newlyAcked: acked.newlyAcked, totalProcessed: acked.totalProcessed },
      });
      realtimeHub?.broadcast('sync:outbox_acked', acked);
      realtimeHub?.broadcast('ledger:entry', { entry: ledgerEntry });
      res.status(200).json({ ok: true, ...acked, ledgerEntry });
    })
  );

  router.get(
    '/ledger',
    asyncRoute(async (_req, res) => {
      const [entries, verification] = await Promise.all([
        stateStore.listAuditEntries(),
        stateStore.verifyAuditChain(),
      ]);
      res.status(200).json({ ok: true, verification, entries });
    })
  );

  router.get(
    '/ledger/verify',
    asyncRoute(async (_req, res) => {
      const verification = await stateStore.verifyAuditChain();
      res.status(200).json({ ok: true, ...verification });
    })
  );

  router.get(
    '/payments/crypto-intents',
    asyncRoute(async (_req, res) => {
      const deposits = await stateStore.listCryptoDeposits();
      res.status(200).json({ ok: true, deposits });
    })
  );

  router.post(
    '/payments/crypto-intent',
    checkoutRateLimiter,
    asyncRoute(async (req, res) => {
      if (!requireTrustedOrigin(req, res)) return;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const bookingReferenceId =
        typeof body.bookingReferenceId === 'string' ? body.bookingReferenceId.trim() : '';
      const artistId = typeof body.artistId === 'string' ? body.artistId.trim() : '';
      const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
      const tipPercentage = typeof body.tipPercentage === 'number' ? body.tipPercentage : 0;
      const txHash = typeof body.txHash === 'string' ? body.txHash.trim() : '';
      const payerAddress = typeof body.payerAddress === 'string' ? body.payerAddress.trim() : '';
      const recipientAddress =
        typeof body.recipientAddress === 'string' ? body.recipientAddress.trim() : '';
      const chainIdHex = typeof body.chainIdHex === 'string' ? body.chainIdHex.trim() : '';
      const valueWeiHex = typeof body.valueWeiHex === 'string' ? body.valueWeiHex.trim() : '0x0';

      if (
        !bookingReferenceId ||
        !artistId ||
        !serviceId ||
        !/^0x[a-fA-F0-9]{64}$/.test(txHash) ||
        !/^0x[a-fA-F0-9]{40}$/.test(payerAddress) ||
        !/^0x[a-fA-F0-9]{40}$/.test(recipientAddress) ||
        !/^0x[a-fA-F0-9]+$/.test(chainIdHex)
      ) {
        res.status(400).json({
          code: 'invalid_request' satisfies ServerErrorCode,
          error:
            'Valid bookingReferenceId, artistId, serviceId, EVM addresses, chainIdHex, and 64-hex txHash are required.',
        });
        return;
      }

      const quoteRes = resolveAuthoritativeDepositQuote({
        artistId,
        serviceId,
        tipPercentage,
        catalog: deps.serviceCatalog,
      });
      if (!quoteRes.ok) {
        res.status(400).json({
          code: 'quote_invalid' satisfies ServerErrorCode,
          error: quoteRes.error,
        });
        return;
      }

      const deposit: CryptoDepositRecord = {
        id: createId('eth_dep'),
        bookingReferenceId,
        artistId: quoteRes.quote.artistId,
        artistName: quoteRes.quote.artistName,
        serviceId: quoteRes.quote.serviceId,
        serviceName: quoteRes.quote.serviceName,
        amountUsd: quoteRes.quote.totalUsd,
        chainIdHex,
        payerAddress,
        recipientAddress,
        txHash,
        valueWeiHex,
        recordedAt: new Date().toISOString(),
      };

      const saved = await stateStore.recordCryptoDeposit(deposit);
      const ledgerEntry = await stateStore.appendAuditEntry({
        eventType: 'payment.eip1193_recorded',
        summary: `EVM wallet transfer ${saved.txHash.slice(0, 12)}... recorded for ${saved.artistName}`,
        payload: {
          depositId: saved.id,
          bookingReferenceId: saved.bookingReferenceId,
          chainIdHex: saved.chainIdHex,
          txHash: saved.txHash,
        },
      });
      realtimeHub?.broadcast('ledger:entry', { entry: ledgerEntry });
      res.status(201).json({ ok: true, deposit: saved, ledgerEntry });
    })
  );

  return router;
}
