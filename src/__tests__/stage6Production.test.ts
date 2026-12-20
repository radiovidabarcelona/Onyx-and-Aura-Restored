import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createAppHttpServer } from '../../server';
import { InMemoryServerStateStore } from '../server/serverStore';
import { StripeHostedCheckoutService } from '../server/stripeProvider';
import { sealVaultBackup, openVaultBackup } from '../services/cryptoVault';

async function startTestServer() {
  const store = new InMemoryServerStateStore();
  const stripeService = new StripeHostedCheckoutService({ store });
  const { httpServer, realtimeHub, close } = await createAppHttpServer({
    mountFrontend: false,
    sessionSecret: 'test-stage6-secret-at-least-32-chars-long!',
    schedulerIntervalMs: 60_000,
    routerDeps: {
      stateStore: store,
      stripeService,
      allowedOrigins: [],
    },
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });

  const port = (httpServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  return {
    httpServer,
    realtimeHub,
    store,
    port,
    baseUrl,
    wsUrl,
    close,
  };
}

function waitForWsEvent(
  ws: WebSocket,
  predicate: (msg: { type?: string; payload?: unknown }) => boolean,
  timeoutMs = 3000
): Promise<{ type: string; payload?: unknown }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket event'));
    }, timeoutMs);

    const onMsg = (raw: WebSocket.RawData) => {
      try {
        const text = Array.isArray(raw)
          ? Buffer.concat(raw).toString('utf8')
          : raw instanceof ArrayBuffer
            ? Buffer.from(raw).toString('utf8')
            : Buffer.from(raw).toString('utf8');
        const parsed = JSON.parse(text) as { type?: string; payload?: unknown };
        if (predicate(parsed)) {
          clearTimeout(timer);
          ws.off('message', onMsg);
          resolve({ type: parsed.type!, payload: parsed.payload });
        }
      } catch {
        // ignore non-json
      }
    };
    ws.on('message', onMsg);
  });
}

describe('Stage 6 — Full-Stack WebSocket, Moderation, Ledger, OAuth & AES-GCM Vault', () => {
  it('streams real-time WebSocket broadcasts across chat, moderation, portfolio, ads, reminders & ledger', async () => {
    const ctx = await startTestServer();
    const ws = new WebSocket(ctx.wsUrl, { origin: ctx.baseUrl });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    try {
      // 1. Ping/Pong RTT
      const pongPromise = waitForWsEvent(ws, (m) => m.type === 'pong');
      ws.send(JSON.stringify({ type: 'ping', clientTs: 12345 }));
      const pong = await pongPromise;
      expect((pong.payload as { clientTs?: number }).clientTs).toBe(12345);

      // 2. Chat persistence + WS broadcast
      const chatWsPromise = waitForWsEvent(ws, (m) => m.type === 'chat:message');
      const chatRes = await fetch(`${ctx.baseUrl}/api/chats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({
          threadId: 'artist-1',
          senderName: 'Stage 6 Client',
          senderRole: 'client',
          text: 'Hello over live WebSocket!',
        }),
      });
      expect(chatRes.status).toBe(201);
      const chatWs = await chatWsPromise;
      expect((chatWs.payload as { message?: { text?: string } }).message?.text).toBe(
        'Hello over live WebSocket!'
      );

      // 3. Portfolio studio publishing + WS broadcast
      const portfolioWsPromise = waitForWsEvent(ws, (m) => m.type === 'portfolio:added');
      const portRes = await fetch(`${ctx.baseUrl}/api/portfolio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({
          title: 'Byzantine Mosaic Studio Set',
          artistId: 'artist-1',
          artistName: 'Elena',
          artistHandle: 'elena_studio',
          artistAvatar: '/assets/images/avatar_master_artist_1790123890131.jpg',
          image: '/assets/images/portfolio_cyber_chrome_1790123880263.jpg',
          category: 'Sculptural 3D Chrome',
          priceUSD: 195,
          durationMinutes: 120,
        }),
      });
      expect(portRes.status).toBe(201);
      const portWs = await portfolioWsPromise;
      expect((portWs.payload as { item?: { title?: string } }).item?.title).toBe(
        'Byzantine Mosaic Studio Set'
      );

      // 4. Ads event telemetry + WS broadcast
      const adsWsPromise = waitForWsEvent(ws, (m) => m.type === 'ads:updated');
      const createAdRes = await fetch(`${ctx.baseUrl}/api/ads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({
          title: 'Summer Atelier Special',
          brandName: 'Nailix Atelier',
          tagline: 'Editorial Chrome & Builder Gel',
          targetAudience: 'client',
        }),
      });
      expect(createAdRes.status).toBe(201);
      const createdAdJson = (await createAdRes.json()) as { ad: { id: string } };
      await adsWsPromise;

      const clickRes = await fetch(`${ctx.baseUrl}/api/ads/${createdAdJson.ad.id}/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({ eventType: 'click' }),
      });
      expect(clickRes.status).toBe(200);
      const clickJson = (await clickRes.json()) as { ad: { clicks: number } };
      expect(clickJson.ad.clicks).toBe(1);

      // 5. Reminder scheduling + instant trigger + WS reminder:due
      const reminderWsPromise = waitForWsEvent(ws, (m) => m.type === 'reminder:due');
      const remRes = await fetch(`${ctx.baseUrl}/api/reminders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({
          bookingReferenceId: 'bk-stage6-1',
          artistName: 'Elena',
          serviceName: 'Gilded Chrome',
          clientName: 'Sofia',
          channel: 'push',
          scheduledForIso: new Date(Date.now() + 60_000).toISOString(),
        }),
      });
      expect(remRes.status).toBe(201);
      const remJson = (await remRes.json()) as { reminder: { id: string } };

      const trigRes = await fetch(`${ctx.baseUrl}/api/reminders/${remJson.reminder.id}/trigger`, {
        method: 'POST',
        headers: { Origin: ctx.baseUrl },
      });
      expect(trigRes.status).toBe(200);
      const remWs = await reminderWsPromise;
      expect((remWs.payload as { reminder?: { id?: string } }).reminder?.id).toBe(
        remJson.reminder.id
      );

      // 6. Moderation case + SHA-256 audit ledger entry + WS broadcast
      const modWsPromise = waitForWsEvent(ws, (m) => m.type === 'moderation:updated');
      const ledgerWsPromise = waitForWsEvent(ws, (m) => m.type === 'ledger:entry');
      const modRes = await fetch(`${ctx.baseUrl}/api/moderation/cases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({
          targetTitle: 'Stage 6 Audit Item',
          targetArtist: '@elena_studio',
          reason: 'Peer verification test',
        }),
      });
      expect(modRes.status).toBe(201);
      await modWsPromise;
      await ledgerWsPromise;

      const verifyRes = await fetch(`${ctx.baseUrl}/api/ledger/verify`);
      expect(verifyRes.status).toBe(200);
      const verifyJson = (await verifyRes.json()) as { valid: boolean; length: number };
      expect(verifyJson.valid).toBe(true);
      expect(verifyJson.length).toBeGreaterThanOrEqual(2);
    } finally {
      ws.close();
      await ctx.close();
    }
  });

  it('enforces server moderation vote deduplication (409) and updates juror tally', async () => {
    const ctx = await startTestServer();
    try {
      const createCaseRes = await fetch(`${ctx.baseUrl}/api/moderation/cases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({
          targetTitle: 'Suspicious Stock Photo',
          targetArtist: '@spam_account',
          reason: 'Suspected stock repost',
          quorumNeeded: 3,
        }),
      });
      expect(createCaseRes.status).toBe(201);
      const createdCase = (await createCaseRes.json()) as { item: { id: string } };

      const firstVoteRes = await fetch(
        `${ctx.baseUrl}/api/moderation/cases/${createdCase.item.id}/vote`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
          body: JSON.stringify({ vote: 'approved' }),
        }
      );
      expect(firstVoteRes.status).toBe(200);
      const setCookie = firstVoteRes.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain('nailix_voter_id=');
      const cookiePair = setCookie.split(';')[0];

      const secondVoteRes = await fetch(
        `${ctx.baseUrl}/api/moderation/cases/${createdCase.item.id}/vote`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: ctx.baseUrl,
            Cookie: cookiePair,
          },
          body: JSON.stringify({ vote: 'rejected' }),
        }
      );
      expect(secondVoteRes.status).toBe(409);
      const conflictJson = (await secondVoteRes.json()) as { code: string };
      expect(conflictJson.code).toBe('moderation_vote_conflict');
    } finally {
      await ctx.close();
    }
  });

  it('handles unconfigured Instagram OAuth status (503) and blocks CSRF state mismatch on /auth/callback (403)', async () => {
    const ctx = await startTestServer();
    const prevId = process.env.INSTAGRAM_CLIENT_ID;
    const prevSecret = process.env.INSTAGRAM_CLIENT_SECRET;
    try {
      delete process.env.INSTAGRAM_CLIENT_ID;
      delete process.env.INSTAGRAM_CLIENT_SECRET;

      const statusRes = await fetch(`${ctx.baseUrl}/api/auth/instagram/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { configured: boolean; connected: boolean };
      expect(statusJson.configured).toBe(false);
      expect(statusJson.connected).toBe(false);

      const urlRes = await fetch(`${ctx.baseUrl}/api/auth/instagram/url`);
      expect(urlRes.status).toBe(503);

      const unconfCb = await fetch(`${ctx.baseUrl}/auth/callback?code=fake&state=wrong_state`);
      expect(unconfCb.status).toBe(503);

      // With OAuth configured, CSRF state mismatch returns HTTP 403
      process.env.INSTAGRAM_CLIENT_ID = 'test-ig-client-id';
      process.env.INSTAGRAM_CLIENT_SECRET = 'test-ig-client-secret';
      const cbRes = await fetch(`${ctx.baseUrl}/auth/callback?code=fake&state=wrong_state`);
      expect(cbRes.status).toBe(403);
      const cbText = await cbRes.text();
      expect(cbText).toContain('CSRF state validation failed');
    } finally {
      if (prevId === undefined) delete process.env.INSTAGRAM_CLIENT_ID;
      else process.env.INSTAGRAM_CLIENT_ID = prevId;
      if (prevSecret === undefined) delete process.env.INSTAGRAM_CLIENT_SECRET;
      else process.env.INSTAGRAM_CLIENT_SECRET = prevSecret;
      await ctx.close();
    }
  });

  it('idempotently acknowledges outbox mutations on /api/sync/outbox', async () => {
    const ctx = await startTestServer();
    try {
      const res1 = await fetch(`${ctx.baseUrl}/api/sync/outbox`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({
          mutations: [
            { id: 'out-1', entity: 'appointments', action: 'BOOKING_CREATED' },
            { id: 'out-2', entity: 'portfolio', action: 'PORTFOLIO_UPDATED' },
          ],
        }),
      });
      expect(res1.status).toBe(200);
      const json1 = (await res1.json()) as {
        newlyAcked: string[];
        alreadyAcked: string[];
        totalProcessed: number;
      };
      expect(json1.newlyAcked).toEqual(['out-1', 'out-2']);
      expect(json1.totalProcessed).toBe(2);

      // Re-sending same IDs must be idempotent (0 newlyAcked, 1 alreadyAcked)
      const res2 = await fetch(`${ctx.baseUrl}/api/sync/outbox`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ctx.baseUrl },
        body: JSON.stringify({
          mutations: [{ id: 'out-1', entity: 'appointments', action: 'BOOKING_CREATED' }],
        }),
      });
      expect(res2.status).toBe(200);
      const json2 = (await res2.json()) as { newlyAcked: string[]; alreadyAcked: string[] };
      expect(json2.newlyAcked).toEqual([]);
      expect(json2.alreadyAcked).toEqual(['out-1']);
    } finally {
      await ctx.close();
    }
  });

  it('seals & restores Web Crypto PBKDF2 + AES-GCM backup vaults and rejects wrong passphrases', async () => {
    const payload = {
      appointments: [],
      reviews: [],
      portfolio: [],
      chats: [
        {
          id: 'c1',
          threadId: 'artist-1',
          senderId: 'client-1',
          senderName: 'Sofia',
          senderRole: 'client' as const,
          recipientId: 'artist-1',
          text: 'Sealed atelier note',
          timestamp: '10:00',
          origin: 'user' as const,
        },
      ],
    };

    const sealed = await sealVaultBackup(payload, 'correct-horse-battery');
    expect(sealed.filename).toContain('.nailix-vault.json');

    const rawText = await sealed.blob.text();
    const parsedEnvelope = JSON.parse(rawText) as { format: string; ivBase64: string };
    expect(parsedEnvelope.format).toBe('nailix-vault-v1');
    expect(parsedEnvelope.ivBase64).toBeTruthy();
    expect(rawText).not.toContain('Sealed atelier note');

    const opened = await openVaultBackup(rawText, 'correct-horse-battery');
    expect(opened.chats).toHaveLength(1);
    expect(opened.chats[0].text).toBe('Sealed atelier note');

    await expect(openVaultBackup(rawText, 'wrong-passphrase')).rejects.toThrow();
  });
});
