// =============================================================================
// Stage 4 · Sprint 4.2 + Stage 6 — Persistent Server State Store (.data/nailix-server.json)
// - Stores registered WebAuthn public keys (SPKI only, zero private keys),
//   server sessions, deposit intents, reviews, chats, moderation quorum,
//   portfolio uploads, sponsored ads, scheduled reminders, outbox sync ACKs,
//   crypto intents, and a SHA-256 hash-linked server audit ledger.
// - Serializes writes atomically via temp file + rename to prevent torn JSON.
// =============================================================================

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createId } from '../domain/ids';
import { DepositIntent } from '../domain/payments';
import { computeExactArtistRatingUpdate } from '../domain/rating';
import {
  NormalizedCreateReviewInput,
  PublicReviewView,
  resolveCanonicalArtistName,
  reviewsMatchIdempotently,
  ServerArtistRatingSummary,
  ServerReviewRecord,
  toPublicReviewView,
} from '../domain/reviews';
import {
  ChatMessage,
  CryptoDepositRecord,
  FriendJurorRecord,
  ModerationCaseRecord,
  PortfolioItem,
  ServerAuditLedgerEntry,
  ServerReminderRecord,
  SponsoredAd,
  UserRole,
} from '../types';

export interface ServerPasskeyRecord {
  id: string;
  rawIdBase64Url: string;
  publicKeySpkiBase64Url: string;
  algorithm: number;
  displayName: string;
  role: UserRole;
  rpId: string;
  signCount: number;
  createdAt: string;
  lastUsedAt: string;
}

export interface ServerSessionRecord {
  sessionId: string;
  credentialId: string;
  displayName: string;
  role: UserRole;
  verificationLevel: 'server_spki_verified' | 'presence_only';
  createdAt: string;
  expiresAt: string;
}

export interface PersistedServerSnapshot {
  version: 1;
  passkeys: Record<string, ServerPasskeyRecord>;
  sessions: Record<string, ServerSessionRecord>;
  depositIntents: Record<string, DepositIntent>;
  processedWebhookEvents: string[];
  consumedInviteHashes: string[];
  reviews: Record<string, ServerReviewRecord>;
  artistRatings: Record<string, ServerArtistRatingSummary>;
  chatMessages: ChatMessage[];
  moderationJurors: FriendJurorRecord[];
  moderationCases: ModerationCaseRecord[];
  moderationVotes: Record<string, Record<string, 'approved' | 'rejected'>>;
  portfolioItems: PortfolioItem[];
  sponsoredAds: SponsoredAd[];
  scheduledReminders: ServerReminderRecord[];
  auditLedger: ServerAuditLedgerEntry[];
  processedOutboxIds: string[];
  cryptoDeposits: CryptoDepositRecord[];
}

const GENESIS_AUDIT_HASH = `0x${'0'.repeat(64)}`;

function sha256Hex(payload: string): string {
  return `0x${createHash('sha256').update(payload, 'utf8').digest('hex')}`;
}

function emptySnapshot(): PersistedServerSnapshot {
  return {
    version: 1,
    passkeys: {},
    sessions: {},
    depositIntents: {},
    processedWebhookEvents: [],
    consumedInviteHashes: [],
    reviews: {},
    artistRatings: {},
    chatMessages: [],
    moderationJurors: [],
    moderationCases: [],
    moderationVotes: {},
    portfolioItems: [],
    sponsoredAds: [],
    scheduledReminders: [],
    auditLedger: [],
    processedOutboxIds: [],
    cryptoDeposits: [],
  };
}

const FORBIDDEN_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function assertSafeRecordId(id: string, kind: string): void {
  if (!id || FORBIDDEN_RECORD_KEYS.has(id)) {
    throw new Error(`Invalid ${kind} identifier.`);
  }
}

function assertPublicOnlyPasskey(record: ServerPasskeyRecord): void {
  assertSafeRecordId(record.id, 'passkey');
  const forbidden = record as unknown as Record<string, unknown>;
  for (const key of ['privateKey', 'secretKey', 'seedPhrase', 'mnemonic', 'password']) {
    if (key in forbidden && forbidden[key] !== undefined) {
      throw new Error(
        `Refusing to persist disallowed secret field "${key}" in server passkey store.`
      );
    }
  }
}

export interface ServerStateStore {
  getPasskey(credentialId: string): Promise<ServerPasskeyRecord | undefined>;
  listPasskeysByRole(role?: UserRole): Promise<ServerPasskeyRecord[]>;
  upsertPasskey(record: ServerPasskeyRecord): Promise<void>;
  getSession(sessionId: string): Promise<ServerSessionRecord | undefined>;
  saveSession(session: ServerSessionRecord): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
  getDepositIntent(intentId: string): Promise<DepositIntent | undefined>;
  getDepositIntentByBookingRef(bookingReferenceId: string): Promise<DepositIntent | undefined>;
  getDepositIntentByPaymentIntentId(paymentIntentId: string): Promise<DepositIntent | undefined>;
  saveDepositIntent(intent: DepositIntent): Promise<void>;
  hasProcessedWebhookEvent(eventId: string): Promise<boolean>;
  markWebhookEventProcessed(eventId: string): Promise<void>;
  consumeMasterInviteHash(hashHex: string): Promise<boolean>;
  isMasterInviteHashConsumed(hashHex: string): Promise<boolean>;
  listReviews(artistId?: string): Promise<PublicReviewView[]>;
  listArtistRatingSummaries(artistId?: string): Promise<Record<string, ServerArtistRatingSummary>>;
  listEligibleIntentsForCredential(credentialId: string): Promise<DepositIntent[]>;
  createOrReplayReview(params: {
    intent: DepositIntent;
    input: NormalizedCreateReviewInput;
    authorCredentialId: string;
    authorDisplayName: string;
    authorRole: UserRole;
  }): Promise<
    | {
        outcome: 'created' | 'replayed';
        review: PublicReviewView;
        artistRating: ServerArtistRatingSummary;
      }
    | { outcome: 'conflict' }
  >;

  // Stage 6 Full-Stack Real-Time Collections
  listChatMessages(): Promise<ChatMessage[]>;
  appendChatMessage(msg: ChatMessage): Promise<{ created: boolean; message: ChatMessage }>;
  getModerationState(): Promise<{
    jurors: FriendJurorRecord[];
    cases: ModerationCaseRecord[];
  }>;
  addModerationJuror(juror: FriendJurorRecord): Promise<FriendJurorRecord>;
  createModerationCase(item: ModerationCaseRecord): Promise<ModerationCaseRecord>;
  castModerationVote(params: {
    caseId: string;
    voterKey: string;
    vote: 'approved' | 'rejected';
  }): Promise<
    | { ok: true; updated: ModerationCaseRecord }
    | { ok: false; reason: 'not_found' | 'already_voted' | 'already_resolved' }
  >;
  listPortfolioItems(): Promise<PortfolioItem[]>;
  upsertPortfolioItem(item: PortfolioItem): Promise<PortfolioItem>;
  listSponsoredAds(): Promise<SponsoredAd[]>;
  upsertSponsoredAd(ad: SponsoredAd): Promise<SponsoredAd>;
  recordAdEvent(adId: string, eventType: 'impression' | 'click'): Promise<SponsoredAd | null>;
  listReminders(): Promise<ServerReminderRecord[]>;
  upsertReminder(reminder: ServerReminderRecord): Promise<ServerReminderRecord>;
  markReminderDelivered(id: string): Promise<ServerReminderRecord | null>;
  cancelReminder(id: string): Promise<ServerReminderRecord | null>;
  ackOutboxMutations(mutationIds: string[]): Promise<{
    newlyAcked: string[];
    alreadyAcked: string[];
    totalProcessed: number;
  }>;
  listCryptoDeposits(): Promise<CryptoDepositRecord[]>;
  recordCryptoDeposit(deposit: CryptoDepositRecord): Promise<CryptoDepositRecord>;
  appendAuditEntry(params: {
    eventType: string;
    summary: string;
    payload: unknown;
  }): Promise<ServerAuditLedgerEntry>;
  listAuditEntries(): Promise<ServerAuditLedgerEntry[]>;
  verifyAuditChain(): Promise<{
    valid: boolean;
    length: number;
    latestHash: string;
    brokenAtIndex?: number;
  }>;
}

const MAX_WEBHOOK_EVENT_HISTORY = 500;
const MAX_PASSKEYS_STORE = 1000;
const MAX_SESSIONS_STORE = 2000;
const MAX_DEPOSIT_INTENTS = 500;
const MAX_REVIEWS_STORE = 2000;
const MAX_CHAT_HISTORY = 500;
const MAX_MODERATION_CASES = 300;
const MAX_PORTFOLIO_ITEMS = 300;
const MAX_SPONSORED_ADS = 100;
const MAX_REMINDERS_STORE = 300;
const MAX_AUDIT_LEDGER = 1000;
const MAX_OUTBOX_IDS = 1000;
const MAX_CRYPTO_DEPOSITS = 300;

export class InMemoryServerStateStore implements ServerStateStore {
  protected snapshot: PersistedServerSnapshot = emptySnapshot();

  public async getPasskey(credentialId: string): Promise<ServerPasskeyRecord | undefined> {
    if (!credentialId || FORBIDDEN_RECORD_KEYS.has(credentialId)) return undefined;
    await this.ensureLoaded();
    return Object.prototype.hasOwnProperty.call(this.snapshot.passkeys, credentialId)
      ? this.snapshot.passkeys[credentialId]
      : undefined;
  }

  public async listPasskeysByRole(role?: UserRole): Promise<ServerPasskeyRecord[]> {
    await this.ensureLoaded();
    const all = Object.values(this.snapshot.passkeys);
    return role ? all.filter((pk) => pk.role === role) : all;
  }

  public async upsertPasskey(record: ServerPasskeyRecord): Promise<void> {
    assertPublicOnlyPasskey(record);
    await this.mutate((state) => {
      const exists = Object.prototype.hasOwnProperty.call(state.passkeys, record.id);
      if (!exists && Object.keys(state.passkeys).length >= MAX_PASSKEYS_STORE) {
        throw new Error('Server passkey registry capacity limit reached.');
      }
      state.passkeys[record.id] = { ...record };
    });
  }

  public async getSession(sessionId: string): Promise<ServerSessionRecord | undefined> {
    if (!sessionId || FORBIDDEN_RECORD_KEYS.has(sessionId)) return undefined;
    await this.ensureLoaded();
    if (!Object.prototype.hasOwnProperty.call(this.snapshot.sessions, sessionId)) {
      return undefined;
    }
    const rec = this.snapshot.sessions[sessionId];
    const expiresMs = Date.parse(rec.expiresAt);
    if (!Number.isFinite(expiresMs) || Date.now() >= expiresMs) {
      await this.deleteSession(sessionId);
      return undefined;
    }
    return rec;
  }

  public async saveSession(session: ServerSessionRecord): Promise<void> {
    assertSafeRecordId(session.sessionId, 'session');
    const expiresMs = Date.parse(session.expiresAt);
    if (!Number.isFinite(expiresMs)) {
      throw new Error('Refusing to persist session with invalid expiresAt timestamp.');
    }
    await this.mutate((state) => {
      const now = Date.now();
      for (const [sid, existing] of Object.entries(state.sessions)) {
        const exp = Date.parse(existing.expiresAt);
        if (!Number.isFinite(exp) || now >= exp) {
          delete state.sessions[sid];
        }
      }
      const sessionIds = Object.keys(state.sessions);
      if (sessionIds.length >= MAX_SESSIONS_STORE) {
        const oldest = sessionIds[0];
        if (oldest) delete state.sessions[oldest];
      }
      state.sessions[session.sessionId] = { ...session };
    });
  }

  public async deleteSession(sessionId: string): Promise<void> {
    if (!sessionId || FORBIDDEN_RECORD_KEYS.has(sessionId)) return;
    await this.mutate((state) => {
      delete state.sessions[sessionId];
    });
  }

  public async getDepositIntent(intentId: string): Promise<DepositIntent | undefined> {
    if (!intentId || FORBIDDEN_RECORD_KEYS.has(intentId)) return undefined;
    await this.ensureLoaded();
    return Object.prototype.hasOwnProperty.call(this.snapshot.depositIntents, intentId)
      ? this.snapshot.depositIntents[intentId]
      : undefined;
  }

  public async getDepositIntentByBookingRef(
    bookingReferenceId: string
  ): Promise<DepositIntent | undefined> {
    if (!bookingReferenceId) return undefined;
    await this.ensureLoaded();
    const candidates = Object.values(this.snapshot.depositIntents).filter(
      (item) => item.bookingReferenceId === bookingReferenceId
    );
    return candidates[candidates.length - 1];
  }

  public async getDepositIntentByPaymentIntentId(
    paymentIntentId: string
  ): Promise<DepositIntent | undefined> {
    if (!paymentIntentId) return undefined;
    await this.ensureLoaded();
    const candidates = Object.values(this.snapshot.depositIntents).filter(
      (item) => item.stripePaymentIntentId === paymentIntentId
    );
    return candidates[candidates.length - 1];
  }

  public async saveDepositIntent(intent: DepositIntent): Promise<void> {
    assertSafeRecordId(intent.id, 'deposit intent');
    await this.mutate((state) => {
      const now = Date.now();
      if (Object.keys(state.depositIntents).length >= MAX_DEPOSIT_INTENTS) {
        for (const [id, existing] of Object.entries(state.depositIntents)) {
          const exp = Date.parse(existing.expiresAt);
          const isExpiredUnpaid =
            existing.status === 'requires_action' && Number.isFinite(exp) && now >= exp;
          const isFinished =
            existing.status === 'canceled' ||
            existing.status === 'failed' ||
            existing.status === 'released';
          if (isExpiredUnpaid || isFinished) {
            delete state.depositIntents[id];
          }
          if (Object.keys(state.depositIntents).length < MAX_DEPOSIT_INTENTS) break;
        }
        if (Object.keys(state.depositIntents).length >= MAX_DEPOSIT_INTENTS) {
          for (const [id, existing] of Object.entries(state.depositIntents)) {
            if (existing.status !== 'captured') {
              delete state.depositIntents[id];
            }
            if (Object.keys(state.depositIntents).length < MAX_DEPOSIT_INTENTS) break;
          }
        }
        if (Object.keys(state.depositIntents).length >= MAX_DEPOSIT_INTENTS) {
          for (const [id, existing] of Object.entries(state.depositIntents)) {
            if (
              existing.status === 'captured' &&
              Object.prototype.hasOwnProperty.call(state.reviews, existing.bookingReferenceId)
            ) {
              delete state.depositIntents[id];
            }
            if (Object.keys(state.depositIntents).length < MAX_DEPOSIT_INTENTS) break;
          }
        }
      }
      state.depositIntents[intent.id] = { ...intent };
    });
  }

  public async hasProcessedWebhookEvent(eventId: string): Promise<boolean> {
    await this.ensureLoaded();
    return this.snapshot.processedWebhookEvents.includes(eventId);
  }

  public async markWebhookEventProcessed(eventId: string): Promise<void> {
    await this.mutate((state) => {
      if (!state.processedWebhookEvents.includes(eventId)) {
        state.processedWebhookEvents.push(eventId);
        if (state.processedWebhookEvents.length > MAX_WEBHOOK_EVENT_HISTORY) {
          state.processedWebhookEvents =
            state.processedWebhookEvents.slice(-MAX_WEBHOOK_EVENT_HISTORY);
        }
      }
    });
  }

  public async isMasterInviteHashConsumed(hashHex: string): Promise<boolean> {
    if (!hashHex) return false;
    await this.ensureLoaded();
    return this.snapshot.consumedInviteHashes.includes(hashHex);
  }

  public async consumeMasterInviteHash(hashHex: string): Promise<boolean> {
    if (!hashHex || FORBIDDEN_RECORD_KEYS.has(hashHex)) return false;
    let newlyConsumed = false;
    await this.mutate((state) => {
      if (state.consumedInviteHashes.includes(hashHex)) {
        newlyConsumed = false;
        return;
      }
      state.consumedInviteHashes.push(hashHex);
      if (state.consumedInviteHashes.length > 500) {
        state.consumedInviteHashes = state.consumedInviteHashes.slice(-500);
      }
      newlyConsumed = true;
    });
    return newlyConsumed;
  }

  public async listReviews(artistId?: string): Promise<PublicReviewView[]> {
    if (artistId !== undefined && FORBIDDEN_RECORD_KEYS.has(artistId)) return [];
    await this.ensureLoaded();
    const records = Object.values(this.snapshot.reviews)
      .filter((rec) => !artistId || rec.artistId === artistId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return records.map(toPublicReviewView);
  }

  public async listArtistRatingSummaries(
    artistId?: string
  ): Promise<Record<string, ServerArtistRatingSummary>> {
    if (artistId !== undefined && FORBIDDEN_RECORD_KEYS.has(artistId)) return {};
    await this.ensureLoaded();
    if (artistId) {
      return Object.prototype.hasOwnProperty.call(this.snapshot.artistRatings, artistId)
        ? { [artistId]: { ...this.snapshot.artistRatings[artistId] } }
        : {};
    }
    const result: Record<string, ServerArtistRatingSummary> = {};
    for (const [key, summary] of Object.entries(this.snapshot.artistRatings)) {
      if (!FORBIDDEN_RECORD_KEYS.has(key)) {
        result[key] = { ...summary };
      }
    }
    return result;
  }

  public async listEligibleIntentsForCredential(credentialId: string): Promise<DepositIntent[]> {
    if (!credentialId || FORBIDDEN_RECORD_KEYS.has(credentialId)) return [];
    await this.ensureLoaded();
    return Object.values(this.snapshot.depositIntents)
      .filter(
        (intent) =>
          intent.status === 'captured' &&
          intent.ownerCredentialId === credentialId &&
          !Object.prototype.hasOwnProperty.call(this.snapshot.reviews, intent.bookingReferenceId)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public async createOrReplayReview(params: {
    intent: DepositIntent;
    input: NormalizedCreateReviewInput;
    authorCredentialId: string;
    authorDisplayName: string;
    authorRole: UserRole;
  }): Promise<
    | {
        outcome: 'created' | 'replayed';
        review: PublicReviewView;
        artistRating: ServerArtistRatingSummary;
      }
    | { outcome: 'conflict' }
  > {
    const { intent, input, authorCredentialId, authorDisplayName, authorRole } = params;
    assertSafeRecordId(input.bookingReferenceId, 'bookingReferenceId');
    assertSafeRecordId(input.artistId, 'artistId');
    assertSafeRecordId(authorCredentialId, 'credentialId');

    let result:
      | {
          outcome: 'created' | 'replayed';
          review: PublicReviewView;
          artistRating: ServerArtistRatingSummary;
        }
      | { outcome: 'conflict' } = { outcome: 'conflict' };

    await this.mutate((state) => {
      if (Object.prototype.hasOwnProperty.call(state.reviews, input.bookingReferenceId)) {
        const existing = state.reviews[input.bookingReferenceId];
        if (!reviewsMatchIdempotently(existing, input, authorCredentialId)) {
          result = { outcome: 'conflict' };
          return;
        }
        const existingSummary: ServerArtistRatingSummary = Object.prototype.hasOwnProperty.call(
          state.artistRatings,
          existing.artistId
        )
          ? { ...state.artistRatings[existing.artistId] }
          : {
              artistId: existing.artistId,
              artistName: existing.artistName,
              rating: existing.rating,
              totalReviews: 1,
              ratingSum: existing.rating,
              updatedAt: existing.createdAt,
            };
        result = {
          outcome: 'replayed',
          review: toPublicReviewView(existing),
          artistRating: existingSummary,
        };
        return;
      }

      if (Object.keys(state.reviews).length >= MAX_REVIEWS_STORE) {
        throw new Error('Server review store capacity limit reached.');
      }

      const nowIso = new Date().toISOString();
      const artistName = resolveCanonicalArtistName(input.artistId);
      const record: ServerReviewRecord = {
        id: createId('rev_srv'),
        bookingReferenceId: input.bookingReferenceId,
        intentId: intent.id,
        artistId: input.artistId,
        artistName,
        authorCredentialId,
        authorDisplayName,
        authorRole,
        rating: input.rating,
        breakdown: { ...input.breakdown },
        text: input.text,
        createdAt: nowIso,
        bookingConfirmed: true,
        ...(intent.appointmentDate ? { appointmentDate: intent.appointmentDate } : {}),
        ...(intent.appointmentTimeSlot ? { appointmentTimeSlot: intent.appointmentTimeSlot } : {}),
      };
      state.reviews[input.bookingReferenceId] = record;

      const prevSummary = Object.prototype.hasOwnProperty.call(state.artistRatings, input.artistId)
        ? state.artistRatings[input.artistId]
        : undefined;
      const calc = computeExactArtistRatingUpdate({
        currentRating: prevSummary?.rating ?? 0,
        totalReviews: prevSummary?.totalReviews ?? 0,
        ratingSum: prevSummary?.ratingSum ?? 0,
        newRating: input.rating,
      });
      const nextSummary: ServerArtistRatingSummary = {
        artistId: input.artistId,
        artistName,
        rating: calc.rating,
        totalReviews: calc.totalReviews,
        ratingSum: calc.ratingSum,
        updatedAt: nowIso,
      };
      state.artistRatings[input.artistId] = nextSummary;

      result = {
        outcome: 'created',
        review: toPublicReviewView(record),
        artistRating: { ...nextSummary },
      };
    });

    return result;
  }

  public async listChatMessages(): Promise<ChatMessage[]> {
    await this.ensureLoaded();
    return this.snapshot.chatMessages.map((msg) => ({ ...msg }));
  }

  public async appendChatMessage(
    msg: ChatMessage
  ): Promise<{ created: boolean; message: ChatMessage }> {
    assertSafeRecordId(msg.id, 'chatMessage');
    let outcome: { created: boolean; message: ChatMessage } = { created: false, message: msg };
    await this.mutate((state) => {
      const existing = state.chatMessages.find((item) => item.id === msg.id);
      if (existing) {
        outcome = { created: false, message: { ...existing } };
        return;
      }
      const next: ChatMessage = { ...msg, origin: 'user' };
      state.chatMessages.push(next);
      if (state.chatMessages.length > MAX_CHAT_HISTORY) {
        state.chatMessages = state.chatMessages.slice(-MAX_CHAT_HISTORY);
      }
      outcome = { created: true, message: next };
    });
    return outcome;
  }

  public async getModerationState(): Promise<{
    jurors: FriendJurorRecord[];
    cases: ModerationCaseRecord[];
  }> {
    await this.ensureLoaded();
    return {
      jurors: this.snapshot.moderationJurors.map((j) => ({ ...j })),
      cases: this.snapshot.moderationCases.map((c) => ({ ...c })),
    };
  }

  public async addModerationJuror(juror: FriendJurorRecord): Promise<FriendJurorRecord> {
    assertSafeRecordId(juror.id, 'moderationJuror');
    let saved = juror;
    await this.mutate((state) => {
      const existing = state.moderationJurors.find(
        (j) => j.id === juror.id || j.handle.toLowerCase() === juror.handle.toLowerCase()
      );
      if (existing) {
        saved = existing;
        return;
      }
      state.moderationJurors.push({ ...juror });
      if (state.moderationJurors.length > 200) {
        state.moderationJurors = state.moderationJurors.slice(-200);
      }
      saved = { ...juror };
    });
    return saved;
  }

  public async createModerationCase(item: ModerationCaseRecord): Promise<ModerationCaseRecord> {
    assertSafeRecordId(item.id, 'moderationCase');
    let saved = item;
    await this.mutate((state) => {
      const existing = state.moderationCases.find((c) => c.id === item.id);
      if (existing) {
        saved = existing;
        return;
      }
      state.moderationCases.unshift({ ...item });
      if (state.moderationCases.length > MAX_MODERATION_CASES) {
        state.moderationCases = state.moderationCases.slice(0, MAX_MODERATION_CASES);
      }
      saved = { ...item };
    });
    return saved;
  }

  public async castModerationVote(params: {
    caseId: string;
    voterKey: string;
    vote: 'approved' | 'rejected';
  }): Promise<
    | { ok: true; updated: ModerationCaseRecord }
    | { ok: false; reason: 'not_found' | 'already_voted' | 'already_resolved' }
  > {
    assertSafeRecordId(params.caseId, 'moderationCase');
    assertSafeRecordId(params.voterKey, 'voterKey');
    let outcome:
      | { ok: true; updated: ModerationCaseRecord }
      | { ok: false; reason: 'not_found' | 'already_voted' | 'already_resolved' } = {
      ok: false,
      reason: 'not_found',
    };

    await this.mutate((state) => {
      const idx = state.moderationCases.findIndex((c) => c.id === params.caseId);
      if (idx < 0) {
        outcome = { ok: false, reason: 'not_found' };
        return;
      }
      const target = state.moderationCases[idx];
      if (target.status !== 'voting') {
        outcome = { ok: false, reason: 'already_resolved' };
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(state.moderationVotes, params.caseId)) {
        state.moderationVotes[params.caseId] = {};
      }
      const votersMap = state.moderationVotes[params.caseId];
      if (Object.prototype.hasOwnProperty.call(votersMap, params.voterKey)) {
        outcome = { ok: false, reason: 'already_voted' };
        return;
      }
      votersMap[params.voterKey] = params.vote;
      const nextApprovals = target.approvalsCount + (params.vote === 'approved' ? 1 : 0);
      const nextRejections = target.rejectionsCount + (params.vote === 'rejected' ? 1 : 0);
      let nextStatus: ModerationCaseRecord['status'] = target.status;
      if (nextApprovals >= target.quorumNeeded) {
        nextStatus = 'approved_kept';
      } else if (nextRejections >= target.quorumNeeded) {
        nextStatus = 'removed_spam';
      }
      const updated: ModerationCaseRecord = {
        ...target,
        approvalsCount: nextApprovals,
        rejectionsCount: nextRejections,
        status: nextStatus,
      };
      state.moderationCases[idx] = updated;
      outcome = { ok: true, updated };
    });

    return outcome;
  }

  public async listPortfolioItems(): Promise<PortfolioItem[]> {
    await this.ensureLoaded();
    return this.snapshot.portfolioItems.map((item) => ({ ...item }));
  }

  public async upsertPortfolioItem(item: PortfolioItem): Promise<PortfolioItem> {
    assertSafeRecordId(item.id, 'portfolioItem');
    let saved = item;
    await this.mutate((state) => {
      const idx = state.portfolioItems.findIndex((p) => p.id === item.id);
      const next: PortfolioItem = { ...item, origin: 'user' };
      if (idx >= 0) {
        state.portfolioItems[idx] = next;
      } else {
        state.portfolioItems.unshift(next);
        if (state.portfolioItems.length > MAX_PORTFOLIO_ITEMS) {
          state.portfolioItems = state.portfolioItems.slice(0, MAX_PORTFOLIO_ITEMS);
        }
      }
      saved = next;
    });
    return saved;
  }

  public async listSponsoredAds(): Promise<SponsoredAd[]> {
    await this.ensureLoaded();
    return this.snapshot.sponsoredAds.map((ad) => ({ ...ad }));
  }

  public async upsertSponsoredAd(ad: SponsoredAd): Promise<SponsoredAd> {
    assertSafeRecordId(ad.id, 'sponsoredAd');
    let saved = ad;
    await this.mutate((state) => {
      const idx = state.sponsoredAds.findIndex((a) => a.id === ad.id);
      const next: SponsoredAd = { ...ad, origin: 'user' };
      if (idx >= 0) {
        state.sponsoredAds[idx] = next;
      } else {
        state.sponsoredAds.unshift(next);
        if (state.sponsoredAds.length > MAX_SPONSORED_ADS) {
          state.sponsoredAds = state.sponsoredAds.slice(0, MAX_SPONSORED_ADS);
        }
      }
      saved = next;
    });
    return saved;
  }

  public async recordAdEvent(
    adId: string,
    eventType: 'impression' | 'click'
  ): Promise<SponsoredAd | null> {
    assertSafeRecordId(adId, 'sponsoredAd');
    let updated: SponsoredAd | null = null;
    await this.mutate((state) => {
      const idx = state.sponsoredAds.findIndex((a) => a.id === adId);
      if (idx < 0) {
        updated = null;
        return;
      }
      const target = state.sponsoredAds[idx];
      const next: SponsoredAd = {
        ...target,
        impressions: eventType === 'impression' ? target.impressions + 1 : target.impressions,
        clicks: eventType === 'click' ? target.clicks + 1 : target.clicks,
      };
      state.sponsoredAds[idx] = next;
      updated = next;
    });
    return updated;
  }

  public async listReminders(): Promise<ServerReminderRecord[]> {
    await this.ensureLoaded();
    return this.snapshot.scheduledReminders.map((r) => ({ ...r }));
  }

  public async upsertReminder(reminder: ServerReminderRecord): Promise<ServerReminderRecord> {
    assertSafeRecordId(reminder.id, 'reminder');
    let saved = reminder;
    await this.mutate((state) => {
      const idx = state.scheduledReminders.findIndex((r) => r.id === reminder.id);
      const next: ServerReminderRecord = { ...reminder };
      if (idx >= 0) {
        state.scheduledReminders[idx] = next;
      } else {
        state.scheduledReminders.unshift(next);
        if (state.scheduledReminders.length > MAX_REMINDERS_STORE) {
          state.scheduledReminders = state.scheduledReminders.slice(0, MAX_REMINDERS_STORE);
        }
      }
      saved = next;
    });
    return saved;
  }

  public async markReminderDelivered(id: string): Promise<ServerReminderRecord | null> {
    if (!id || FORBIDDEN_RECORD_KEYS.has(id)) return null;
    let updated: ServerReminderRecord | null = null;
    await this.mutate((state) => {
      const idx = state.scheduledReminders.findIndex((r) => r.id === id);
      if (idx < 0) return;
      const target = state.scheduledReminders[idx];
      const next: ServerReminderRecord = {
        ...target,
        status: 'delivered',
        triggeredAt: new Date().toISOString(),
      };
      state.scheduledReminders[idx] = next;
      updated = next;
    });
    return updated;
  }

  public async cancelReminder(id: string): Promise<ServerReminderRecord | null> {
    if (!id || FORBIDDEN_RECORD_KEYS.has(id)) return null;
    let updated: ServerReminderRecord | null = null;
    await this.mutate((state) => {
      const idx = state.scheduledReminders.findIndex((r) => r.id === id);
      if (idx < 0) return;
      const next: ServerReminderRecord = {
        ...state.scheduledReminders[idx],
        status: 'cancelled',
      };
      state.scheduledReminders[idx] = next;
      updated = next;
    });
    return updated;
  }

  public async ackOutboxMutations(mutationIds: string[]): Promise<{
    newlyAcked: string[];
    alreadyAcked: string[];
    totalProcessed: number;
  }> {
    const newlyAcked: string[] = [];
    const alreadyAcked: string[] = [];
    let totalProcessed = 0;

    await this.mutate((state) => {
      const existingSet = new Set(state.processedOutboxIds);
      for (const rawId of mutationIds) {
        const id = rawId.trim();
        if (!id || FORBIDDEN_RECORD_KEYS.has(id)) continue;
        if (existingSet.has(id)) {
          alreadyAcked.push(id);
        } else {
          existingSet.add(id);
          state.processedOutboxIds.push(id);
          newlyAcked.push(id);
        }
      }
      if (state.processedOutboxIds.length > MAX_OUTBOX_IDS) {
        state.processedOutboxIds = state.processedOutboxIds.slice(-MAX_OUTBOX_IDS);
      }
      totalProcessed = state.processedOutboxIds.length;
    });

    return { newlyAcked, alreadyAcked, totalProcessed };
  }

  public async listCryptoDeposits(): Promise<CryptoDepositRecord[]> {
    await this.ensureLoaded();
    return this.snapshot.cryptoDeposits.map((d) => ({ ...d }));
  }

  public async recordCryptoDeposit(deposit: CryptoDepositRecord): Promise<CryptoDepositRecord> {
    assertSafeRecordId(deposit.id, 'cryptoDeposit');
    let saved = deposit;
    await this.mutate((state) => {
      const existing = state.cryptoDeposits.find(
        (d) => d.txHash.toLowerCase() === deposit.txHash.toLowerCase()
      );
      if (existing) {
        saved = existing;
        return;
      }
      state.cryptoDeposits.unshift({ ...deposit });
      if (state.cryptoDeposits.length > MAX_CRYPTO_DEPOSITS) {
        state.cryptoDeposits = state.cryptoDeposits.slice(0, MAX_CRYPTO_DEPOSITS);
      }
      saved = { ...deposit };
    });
    return saved;
  }

  public async appendAuditEntry(params: {
    eventType: string;
    summary: string;
    payload: unknown;
  }): Promise<ServerAuditLedgerEntry> {
    let created!: ServerAuditLedgerEntry;
    await this.mutate((state) => {
      const prev = state.auditLedger[state.auditLedger.length - 1];
      const index = prev ? prev.index + 1 : 1;
      const prevHash = prev ? prev.entryHash : GENESIS_AUDIT_HASH;
      const timestamp = new Date().toISOString();
      const payloadHash = sha256Hex(JSON.stringify(params.payload ?? {}));
      const entryHash = sha256Hex(
        `${index}|${prevHash}|${params.eventType}|${params.summary}|${payloadHash}|${timestamp}`
      );
      created = {
        index,
        id: createId('aud'),
        eventType: params.eventType,
        summary: params.summary,
        payloadHash,
        prevHash,
        entryHash,
        timestamp,
      };
      state.auditLedger.push(created);
      if (state.auditLedger.length > MAX_AUDIT_LEDGER) {
        state.auditLedger = state.auditLedger.slice(-MAX_AUDIT_LEDGER);
      }
    });
    return created;
  }

  public async listAuditEntries(): Promise<ServerAuditLedgerEntry[]> {
    await this.ensureLoaded();
    return this.snapshot.auditLedger.map((e) => ({ ...e }));
  }

  public async verifyAuditChain(): Promise<{
    valid: boolean;
    length: number;
    latestHash: string;
    brokenAtIndex?: number;
  }> {
    await this.ensureLoaded();
    const entries = this.snapshot.auditLedger;
    if (entries.length === 0) {
      return { valid: true, length: 0, latestHash: GENESIS_AUDIT_HASH };
    }
    let expectedPrev = entries[0].index === 1 ? GENESIS_AUDIT_HASH : entries[0].prevHash;
    for (const entry of entries) {
      if (entry.prevHash !== expectedPrev) {
        return {
          valid: false,
          length: entries.length,
          latestHash: entries[entries.length - 1].entryHash,
          brokenAtIndex: entry.index,
        };
      }
      const recomputed = sha256Hex(
        `${entry.index}|${entry.prevHash}|${entry.eventType}|${entry.summary}|${entry.payloadHash}|${entry.timestamp}`
      );
      if (recomputed !== entry.entryHash) {
        return {
          valid: false,
          length: entries.length,
          latestHash: entries[entries.length - 1].entryHash,
          brokenAtIndex: entry.index,
        };
      }
      expectedPrev = entry.entryHash;
    }
    return {
      valid: true,
      length: entries.length,
      latestHash: entries[entries.length - 1].entryHash,
    };
  }

  protected async ensureLoaded(): Promise<void> {
    // Base in-memory implementation needs no disk initialization
  }

  protected async mutate(fn: (state: PersistedServerSnapshot) => void): Promise<void> {
    await this.ensureLoaded();
    fn(this.snapshot);
  }
}

export class FileServerStateStore extends InMemoryServerStateStore {
  private readonly filePath: string;
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(filePath: string = path.resolve(process.cwd(), '.data', 'nailix-server.json')) {
    super();
    this.filePath = filePath;
  }

  protected override async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedServerSnapshot>;
      this.snapshot = {
        version: 1,
        passkeys: parsed.passkeys && typeof parsed.passkeys === 'object' ? parsed.passkeys : {},
        sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
        depositIntents:
          parsed.depositIntents && typeof parsed.depositIntents === 'object'
            ? parsed.depositIntents
            : {},
        processedWebhookEvents: Array.isArray(parsed.processedWebhookEvents)
          ? parsed.processedWebhookEvents.filter((id): id is string => typeof id === 'string')
          : [],
        consumedInviteHashes: Array.isArray(parsed.consumedInviteHashes)
          ? parsed.consumedInviteHashes.filter((h): h is string => typeof h === 'string')
          : [],
        reviews: parsed.reviews && typeof parsed.reviews === 'object' ? parsed.reviews : {},
        artistRatings:
          parsed.artistRatings && typeof parsed.artistRatings === 'object'
            ? parsed.artistRatings
            : {},
        chatMessages: Array.isArray(parsed.chatMessages) ? parsed.chatMessages : [],
        moderationJurors: Array.isArray(parsed.moderationJurors) ? parsed.moderationJurors : [],
        moderationCases: Array.isArray(parsed.moderationCases) ? parsed.moderationCases : [],
        moderationVotes:
          parsed.moderationVotes && typeof parsed.moderationVotes === 'object'
            ? parsed.moderationVotes
            : {},
        portfolioItems: Array.isArray(parsed.portfolioItems) ? parsed.portfolioItems : [],
        sponsoredAds: Array.isArray(parsed.sponsoredAds) ? parsed.sponsoredAds : [],
        scheduledReminders: Array.isArray(parsed.scheduledReminders)
          ? parsed.scheduledReminders
          : [],
        auditLedger: Array.isArray(parsed.auditLedger) ? parsed.auditLedger : [],
        processedOutboxIds: Array.isArray(parsed.processedOutboxIds)
          ? parsed.processedOutboxIds.filter((id): id is string => typeof id === 'string')
          : [],
        cryptoDeposits: Array.isArray(parsed.cryptoDeposits) ? parsed.cryptoDeposits : [],
      };
    } catch {
      this.snapshot = emptySnapshot();
    }
    this.loaded = true;
  }

  protected override async mutate(fn: (state: PersistedServerSnapshot) => void): Promise<void> {
    const task = this.writeQueue.then(async () => {
      await this.ensureLoaded();
      fn(this.snapshot);
      const dir = path.dirname(this.filePath);
      await mkdir(dir, { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      await writeFile(tmpPath, JSON.stringify(this.snapshot, null, 2), 'utf8');
      await rename(tmpPath, this.filePath);
    });
    this.writeQueue = task.catch(() => undefined);
    await task;
  }
}
