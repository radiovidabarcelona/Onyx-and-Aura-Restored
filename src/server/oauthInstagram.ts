// =============================================================================
// Stage 6 — Real Third-Party Instagram OAuth 2.0 Service & Routes
// - Registers BOTH `/auth/callback` and `/auth/callback/` on root Express app
//   BEFORE SPA static fallback.
// - Stores Meta/Instagram access tokens strictly server-side keyed by HttpOnly
//   session cookie (`nailix_ig_sid`) with SameSite=None; Secure on HTTPS.
// - Never issues fake mock tokens when `INSTAGRAM_CLIENT_ID` /
//   `INSTAGRAM_CLIENT_SECRET` are unset; surfaces honest configuration status.
// =============================================================================

import { randomBytes } from 'node:crypto';
import type { Express, Request, Response, Router } from 'express';
import { ServerErrorCode } from '../i18n/messages';
import { InstagramMediaItem } from '../types';
import { deriveRequestOrigin, validateMutationOriginHeader } from './originPolicy';

export const IG_STATE_COOKIE_NAME = 'oauth_state_nonce';
export const IG_SESSION_COOKIE_NAME = 'nailix_ig_sid';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_PENDING_STATES = 500;
const MAX_IG_SESSIONS = 500;

interface PendingOAuthState {
  expiresAt: number;
}

interface InstagramServerSession {
  id: string;
  accessToken: string;
  userId: string;
  username: string;
  expiresAt: number;
}

type GlobalOAuthStore = {
  __nailixIgPendingStates?: Map<string, PendingOAuthState>;
  __nailixIgSessions?: Map<string, InstagramServerSession>;
};

const globalStore = globalThis as unknown as GlobalOAuthStore;
const pendingStates: Map<string, PendingOAuthState> = (globalStore.__nailixIgPendingStates ??=
  new Map<string, PendingOAuthState>());
const igSessions: Map<string, InstagramServerSession> = (globalStore.__nailixIgSessions ??= new Map<
  string,
  InstagramServerSession
>());

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return req.secure || forwardedProto === 'https' || process.env.NODE_ENV === 'production';
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.header('cookie');
  if (!raw) return {};
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      out[key] = decodeURIComponent(val);
    }
  }
  return out;
}

function formatCookie(
  name: string,
  value: string,
  options: { maxAgeSeconds: number; secure: boolean }
): string {
  const sameSite = options.secure ? 'None' : 'Lax';
  const secureFlag = options.secure ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Max-Age=${options.maxAgeSeconds}; Path=/; HttpOnly; SameSite=${sameSite}${secureFlag}`;
}

function appendSetCookie(res: Response, cookieHeader: string): void {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) {
    res.setHeader('Set-Cookie', [cookieHeader]);
    return;
  }
  if (Array.isArray(prev)) {
    res.setHeader('Set-Cookie', [...prev, cookieHeader]);
    return;
  }
  res.setHeader('Set-Cookie', [String(prev), cookieHeader]);
}

function getInstagramCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.INSTAGRAM_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.INSTAGRAM_CLIENT_SECRET?.trim() || '';
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function resolveInstagramRedirectUri(req: Request): string {
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl) && appUrl !== 'MY_APP_URL') {
    return `${appUrl.replace(/\/+$/, '')}/auth/callback`;
  }
  const derived = deriveRequestOrigin(req) ?? 'http://localhost:3000';
  return `${derived}/auth/callback`;
}

function pruneExpiredStates(): void {
  const now = Date.now();
  for (const [k, v] of pendingStates.entries()) {
    if (v.expiresAt <= now) {
      pendingStates.delete(k);
    }
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const firstKey = pendingStates.keys().next().value;
    if (!firstKey) break;
    pendingStates.delete(firstKey);
  }
}

function getActiveIgSession(req: Request): InstagramServerSession | null {
  const cookies = parseCookies(req);
  const sid = cookies[IG_SESSION_COOKIE_NAME];
  if (!sid) return null;
  const session = igSessions.get(sid);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    igSessions.delete(sid);
    return null;
  }
  return session;
}

export function registerInstagramApiRoutes(
  router: Router,
  options: { isProduction?: boolean; explicitOrigins?: string[] } = {}
): void {
  const isProduction = options.isProduction ?? process.env.NODE_ENV === 'production';

  router.get('/auth/instagram/status', (req, res) => {
    const creds = getInstagramCredentials();
    const session = getActiveIgSession(req);
    res.status(200).json({
      configured: Boolean(creds),
      connected: Boolean(session),
      username: session?.username ?? null,
      callbackUrl: resolveInstagramRedirectUri(req),
    });
  });

  router.get('/auth/instagram/url', (req, res) => {
    const creds = getInstagramCredentials();
    const callbackUrl = resolveInstagramRedirectUri(req);
    if (!creds) {
      res.status(503).json({
        configured: false,
        code: 'oauth_unavailable' satisfies ServerErrorCode,
        callbackUrl,
        error: 'INSTAGRAM_CLIENT_ID and INSTAGRAM_CLIENT_SECRET are not configured on the server.',
      });
      return;
    }

    pruneExpiredStates();
    const state = randomBytes(32).toString('hex');
    pendingStates.set(state, { expiresAt: Date.now() + OAUTH_STATE_TTL_MS });

    const secure = isHttpsRequest(req);
    appendSetCookie(
      res,
      formatCookie(IG_STATE_COOKIE_NAME, state, {
        maxAgeSeconds: Math.floor(OAUTH_STATE_TTL_MS / 1000),
        secure,
      })
    );

    const authParams = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_manage_comments',
      state,
    });

    res.status(200).json({
      configured: true,
      authUrl: `https://www.instagram.com/oauth/authorize?${authParams.toString()}`,
      callbackUrl,
    });
  });

  router.get('/auth/instagram/media', async (req, res) => {
    const session = getActiveIgSession(req);
    if (!session) {
      res.status(401).json({
        code: 'session_required' satisfies ServerErrorCode,
        error: 'Instagram account is not connected in this session.',
      });
      return;
    }

    try {
      const apiUrl = new URL('https://graph.instagram.com/me/media');
      apiUrl.searchParams.set('fields', 'id,caption,media_type,media_url,permalink,timestamp');
      apiUrl.searchParams.set('limit', '12');
      apiUrl.searchParams.set('access_token', session.accessToken);

      const upstream = await fetch(apiUrl.toString());
      if (!upstream.ok) {
        res.status(502).json({
          error: `Instagram Graph API returned status ${upstream.status}.`,
        });
        return;
      }

      const payload = (await upstream.json()) as {
        data?: Array<{
          id?: string;
          caption?: string;
          media_type?: 'IMAGE' | 'CAROUSEL_ALBUM' | 'VIDEO';
          media_url?: string;
          permalink?: string;
          timestamp?: string;
        }>;
      };

      const items: InstagramMediaItem[] = (payload.data ?? [])
        .filter((item) => typeof item.id === 'string' && typeof item.media_url === 'string')
        .map((item) => ({
          id: item.id as string,
          caption: typeof item.caption === 'string' ? item.caption : '',
          media_type: item.media_type ?? 'IMAGE',
          media_url: item.media_url as string,
          permalink: item.permalink,
          timestamp: item.timestamp,
          username: session.username,
        }));

      res.status(200).json({ ok: true, username: session.username, items });
    } catch {
      res.status(502).json({
        error: 'Unable to fetch media from Instagram Graph API.',
      });
    }
  });

  router.post('/auth/instagram/logout', (req, res) => {
    const originCheck = validateMutationOriginHeader({
      req,
      explicitOrigins: options.explicitOrigins,
      isProduction,
    });
    if (!originCheck.ok) {
      res.status(403).json({
        code: 'origin_untrusted' satisfies ServerErrorCode,
        error: originCheck.error,
      });
      return;
    }

    const cookies = parseCookies(req);
    const sid = cookies[IG_SESSION_COOKIE_NAME];
    if (sid) igSessions.delete(sid);

    const secure = isHttpsRequest(req);
    appendSetCookie(res, formatCookie(IG_SESSION_COOKIE_NAME, '', { maxAgeSeconds: 0, secure }));
    res.status(200).json({ disconnected: true });
  });
}

function buildPopupCallbackHtml(messagePayload: Record<string, unknown>): string {
  const safeJson = JSON.stringify(messagePayload).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Nailix OAuth Complete</title></head>
<body style="background:#07080d;color:#e5e7eb;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
  <div style="text-align:center;padding:24px">
    <p>Authentication complete. Closing window...</p>
  </div>
  <script>
    (function () {
      var payload = ${safeJson};
      if (window.opener && typeof window.opener.postMessage === 'function') {
        window.opener.postMessage(payload, window.location.origin);
      }
      window.close();
    })();
  </script>
</body>
</html>`;
}

export function registerInstagramCallbackRoutes(app: Express): void {
  const handleCallback = async (req: Request, res: Response): Promise<void> => {
    const creds = getInstagramCredentials();
    if (!creds) {
      res.status(503).send(
        buildPopupCallbackHtml({
          type: 'NAILIX_IG_OAUTH_ERROR',
          error: 'Instagram OAuth credentials are not configured on the server.',
        })
      );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const cookies = parseCookies(req);
    const cookieNonce = cookies[IG_STATE_COOKIE_NAME];

    const stateRecord = state ? pendingStates.get(state) : undefined;
    if (state) pendingStates.delete(state);

    const secure = isHttpsRequest(req);
    appendSetCookie(res, formatCookie(IG_STATE_COOKIE_NAME, '', { maxAgeSeconds: 0, secure }));

    if (
      !code ||
      !state ||
      !cookieNonce ||
      state !== cookieNonce ||
      !stateRecord ||
      stateRecord.expiresAt <= Date.now()
    ) {
      res.status(403).send(
        buildPopupCallbackHtml({
          type: 'NAILIX_IG_OAUTH_ERROR',
          error: 'OAuth CSRF state validation failed or expired.',
        })
      );
      return;
    }

    try {
      const callbackUrl = resolveInstagramRedirectUri(req);
      const tokenBody = new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        grant_type: 'authorization_code',
        redirect_uri: callbackUrl,
        code,
      });

      const tokenRes = await fetch('https://api.instagram.com/oauth/access_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
      });

      if (!tokenRes.ok) {
        res.status(502).send(
          buildPopupCallbackHtml({
            type: 'NAILIX_IG_OAUTH_ERROR',
            error: `Instagram token exchange failed (${tokenRes.status}).`,
          })
        );
        return;
      }

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        user_id?: string | number;
      };
      if (!tokenJson.access_token) {
        res.status(502).send(
          buildPopupCallbackHtml({
            type: 'NAILIX_IG_OAUTH_ERROR',
            error: 'Instagram token response missing access_token.',
          })
        );
        return;
      }

      let username = 'instagram_studio';
      try {
        const profileRes = await fetch(
          `https://graph.instagram.com/me?fields=id,username&access_token=${encodeURIComponent(tokenJson.access_token)}`
        );
        if (profileRes.ok) {
          const profile = (await profileRes.json()) as { username?: string };
          if (typeof profile.username === 'string' && profile.username) {
            username = profile.username;
          }
        }
      } catch {
        // Fallback username if /me lookup fails
      }

      const sid = randomBytes(24).toString('hex');
      if (igSessions.size >= MAX_IG_SESSIONS) {
        const oldest = igSessions.keys().next().value;
        if (oldest) igSessions.delete(oldest);
      }
      igSessions.set(sid, {
        id: sid,
        accessToken: tokenJson.access_token,
        userId: String(tokenJson.user_id ?? ''),
        username,
        expiresAt: Date.now() + OAUTH_SESSION_TTL_MS,
      });

      appendSetCookie(
        res,
        formatCookie(IG_SESSION_COOKIE_NAME, sid, {
          maxAgeSeconds: Math.floor(OAUTH_SESSION_TTL_MS / 1000),
          secure,
        })
      );

      res.status(200).send(
        buildPopupCallbackHtml({
          type: 'NAILIX_IG_OAUTH_SUCCESS',
          username,
        })
      );
    } catch {
      res.status(502).send(
        buildPopupCallbackHtml({
          type: 'NAILIX_IG_OAUTH_ERROR',
          error: 'Network failure exchanging Instagram OAuth authorization code.',
        })
      );
    }
  };

  app.get('/auth/callback', (req, res) => {
    void handleCallback(req, res);
  });
  app.get('/auth/callback/', (req, res) => {
    void handleCallback(req, res);
  });
}
