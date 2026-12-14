// ── Connected Platform auth (L4.1) — one flow for every provider ────────────
// OAuth and API-key connections, config-driven. NO provider-specific flow: the
// provider registry + this endpoint map is all that differs. App credentials are
// edge-function env secrets (CONNECTED_<KEY>_CLIENT_ID / _SECRET), registered by
// the owner per provider, or for Google the studio's Google app (credsSource);
// until they exist a connection is honestly "not available on this environment
// yet" — never a fake success.
import { fetchT } from '../../_shared/fetch_t.ts';   // builder item 726: Google's token exchange and revoke have a time limit
import type { TokenBundle } from './store.ts';
import { providerByKey } from './providers.ts';
import { seal, open, encryptionConfigured } from './crypto.ts';

// The app's own address, not SITE_URL. The marketing domain moved to Squarespace,
// and its redirect to the app DROPS the query string, so a Google sign-in that
// returned there lost its ?code= and every connection ended in "That connection
// didn't finish". Checked live on 2026-11-05 with curl.
export const APP_URL = (Deno.env.get('APP_URL') || 'https://app.davisdigitalstudio.com').replace(/\/$/, '');
export const REDIRECT_URI = `${APP_URL}/connections-callback.html`;

interface OAuthEndpoints { authorize: string; token: string; revoke?: string; extraAuth?: Record<string, string>; }
// One entry per OAuth provider; API-key providers are absent (they connect by key).
const OAUTH: Record<string, OAuthEndpoints> = {
  // Google family — one set of endpoints, many products
  google_search_console: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', extraAuth: { access_type: 'offline', prompt: 'consent' } },
  google_business_profile: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', extraAuth: { access_type: 'offline', prompt: 'consent' } },
  google_analytics: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', extraAuth: { access_type: 'offline', prompt: 'consent' } },
  google_tag_manager: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', extraAuth: { access_type: 'offline', prompt: 'consent' } },
  google_calendar: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', extraAuth: { access_type: 'offline', prompt: 'consent' } },
  youtube: { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', extraAuth: { access_type: 'offline', prompt: 'consent' } },
  // Meta family
  meta_business: { authorize: 'https://www.facebook.com/v19.0/dialog/oauth', token: 'https://graph.facebook.com/v19.0/oauth/access_token' },
  facebook_page: { authorize: 'https://www.facebook.com/v19.0/dialog/oauth', token: 'https://graph.facebook.com/v19.0/oauth/access_token' },
  instagram: { authorize: 'https://www.facebook.com/v19.0/dialog/oauth', token: 'https://graph.facebook.com/v19.0/oauth/access_token' },
  // Others
  linkedin: { authorize: 'https://www.linkedin.com/oauth/v2/authorization', token: 'https://www.linkedin.com/oauth/v2/accessToken' },
  apple_business_connect: { authorize: 'https://businessconnect.apple.com/oauth/authorize', token: 'https://businessconnect.apple.com/oauth/token' },
  hubspot: { authorize: 'https://app.hubspot.com/oauth/authorize', token: 'https://api.hubapi.com/oauth/v1/token' },
  salesforce: { authorize: 'https://login.salesforce.com/services/oauth2/authorize', token: 'https://login.salesforce.com/services/oauth2/token', revoke: 'https://login.salesforce.com/services/oauth2/revoke' },
  mailchimp: { authorize: 'https://login.mailchimp.com/oauth2/authorize', token: 'https://login.mailchimp.com/oauth2/token' },
  calendly: { authorize: 'https://auth.calendly.com/oauth/authorize', token: 'https://auth.calendly.com/oauth/token' },
  stripe_connect: { authorize: 'https://connect.stripe.com/oauth/authorize', token: 'https://connect.stripe.com/oauth/token', revoke: 'https://connect.stripe.com/oauth/deauthorize' },
  square: { authorize: 'https://connect.squareup.com/oauth2/authorize', token: 'https://connect.squareup.com/oauth2/token', revoke: 'https://connect.squareup.com/oauth2/revoke' },
};

const ENVKEY = (k: string) => k.toUpperCase();
export const isGoogle = (providerKey: string) => !!OAUTH[providerKey] && OAUTH[providerKey].authorize.startsWith('https://accounts.google.com/');
/** Where a provider's app credentials come from: its own CONNECTED_<KEY> pair,
 *  else, for a Google product, the studio's Google app (GOOGLE_CLIENT_ID and
 *  _SECRET, first set up for the older back office). Eric's call on Nov 8 2026:
 *  one Google app serves both, so switching a Google connection on means adding
 *  the callback address and the product's permissions to that app, not making a
 *  second one. Always a whole pair from one place, never half of each. */
export function credsSource(providerKey: string): 'own' | 'studio_google' | 'none' {
  const own = (n: string) => Deno.env.get(`CONNECTED_${ENVKEY(providerKey)}_CLIENT_${n}`) || '';
  if (own('ID') && own('SECRET')) return 'own';
  if (isGoogle(providerKey) && Deno.env.get('GOOGLE_CLIENT_ID') && Deno.env.get('GOOGLE_CLIENT_SECRET')) return 'studio_google';
  return 'none';
}
function creds(providerKey: string): { id: string; secret: string } {
  const from = credsSource(providerKey);
  if (from === 'own') return { id: Deno.env.get(`CONNECTED_${ENVKEY(providerKey)}_CLIENT_ID`) || '', secret: Deno.env.get(`CONNECTED_${ENVKEY(providerKey)}_CLIENT_SECRET`) || '' };
  if (from === 'studio_google') return { id: Deno.env.get('GOOGLE_CLIENT_ID') || '', secret: Deno.env.get('GOOGLE_CLIENT_SECRET') || '' };
  return { id: '', secret: '' };
}

export function isOAuth(providerKey: string): boolean { return !!OAUTH[providerKey]; }
export function oauthConfigured(providerKey: string): boolean {
  const c = creds(providerKey); return !!(OAUTH[providerKey] && c.id && c.secret);
}
// API-key providers are "configured" as soon as the customer supplies a key.
export function apiKeyConfigured(providerKey: string): boolean {
  const p = providerByKey(providerKey); return !!p && p.auth === 'api_key';
}

// ── L4.4 hardening: signed, site-bound, short-lived OAuth state ──────────────
// The state parameter defends the callback against replay/CSRF/mismatched-code:
// it is a sealed (AES-GCM, unforgeable) token binding the exact site + provider +
// a timestamp, verified server-side before any code is exchanged. A replayed or
// cross-site callback fails to verify and is refused — nothing is connected.
const STATE_TTL_MS = 10 * 60 * 1000; // a consent flow that takes >10 min is stale, not an attack we honor
const urlsafe = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unurlsafe = (s: string) => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return t + '='.repeat((4 - (t.length % 4)) % 4); };

/** A signed state for the consent redirect. Falls back to an opaque nonce only
 *  when encryption isn't configured (dev) — never a fake sense of security. */
export async function signState(siteId: string, providerKey: string): Promise<string> {
  const sealed = await seal(JSON.stringify({ s: siteId, k: providerKey, t: Date.now() }));
  if (!sealed) return `${providerKey}:${crypto.randomUUID()}`;
  return `${urlsafe(sealed.ciphertext)}.${urlsafe(sealed.iv)}`;
}

/** Verify a returned state binds THIS site + provider and is fresh. When
 *  encryption isn't configured we cannot verify — accept (dev-only path). */
export async function verifyState(state: string, siteId: string, providerKey: string): Promise<boolean> {
  if (!encryptionConfigured()) return true;
  if (!state || !state.includes('.')) return false;
  const [ct, iv] = state.split('.');
  const plain = await open({ ciphertext: unurlsafe(ct), iv: unurlsafe(iv) });
  if (!plain) return false;
  try {
    const p = JSON.parse(plain);
    return p.s === siteId && p.k === providerKey && typeof p.t === 'number' && (Date.now() - p.t) < STATE_TTL_MS;
  } catch { return false; }
}

// ── Studio audit change 9: "ask the client to connect" — the same sealed-token
// pattern as the OAuth state, with a week to act. The link in the email binds
// the client's site + the moment of the ask; a re-ask moves that moment, so an
// older link stops verifying. The client still signs into their own portal:
// the token opens the door, their own session does the connecting.
const ASK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export async function signAsk(siteId: string, askedAt: number): Promise<string> {
  const sealed = await seal(JSON.stringify({ s: siteId, kind: 'ask', t: askedAt }));
  if (!sealed) return `ask:${siteId}:${askedAt}`;   // dev-only (no CONNECTION_ENC_KEY) — mirrors signState's fallback
  return `${urlsafe(sealed.ciphertext)}.${urlsafe(sealed.iv)}`;
}
/** The ask's timestamp when the token binds THIS site and is still fresh; null otherwise. */
export async function verifyAsk(token: string, siteId: string): Promise<number | null> {
  if (!encryptionConfigured()) {
    const m = /^ask:([^:]+):(\d+)$/.exec(String(token || ''));
    return m && m[1] === siteId ? Number(m[2]) : null;
  }
  if (!token || !token.includes('.')) return null;
  const [ct, iv] = token.split('.');
  const plain = await open({ ciphertext: unurlsafe(ct), iv: unurlsafe(iv) });
  if (!plain) return null;
  try {
    const p = JSON.parse(plain);
    const fresh = p.kind === 'ask' && p.s === siteId && typeof p.t === 'number' && (Date.now() - p.t) < ASK_TTL_MS;
    return fresh ? p.t : null;
  } catch { return null; }
}

// Build the provider's own consent URL. `state` ties the callback back to the
// site + provider (signed by signState(), verified by verifyState()).
export function authorizeUrl(providerKey: string, state: string): string | null {
  const ep = OAUTH[providerKey]; const p = providerByKey(providerKey); const c = creds(providerKey);
  if (!ep || !p || !c.id) return null;
  const params = new URLSearchParams({
    client_id: c.id, redirect_uri: REDIRECT_URI, response_type: 'code',
    scope: p.scopes.join(' '), state, ...(ep.extraAuth || {}),
  });
  return `${ep.authorize}?${params.toString()}`;
}

async function tokenPost(url: string, body: Record<string, string>): Promise<any> {
  const r = await fetchT(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(body).toString() });
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    // round nine (PR 702 review M1): the answer's status and code ride on the error, so a caller can tell a
    // grant that is gone (reconnect) from Google being slow or busy (try again later: connected/store.ts grantGone)
    const e = new Error((j && (j.error_description || j.error)) || `token ${r.status}`) as Error & { status?: number; code?: string };
    e.status = r.status; e.code = String((j && j.error) || '');
    throw e;
  }
  return j;
}
function toBundle(j: any): TokenBundle {
  const expires = Number(j.expires_in);
  return {
    access_token: String(j.access_token || ''),
    refresh_token: j.refresh_token ? String(j.refresh_token) : undefined,
    expires_at: isFinite(expires) && expires > 0 ? new Date(Date.now() + expires * 1000).toISOString() : null,
    token_type: j.token_type, scope: j.scope,
  };
}

export async function exchangeCode(providerKey: string, code: string): Promise<TokenBundle> {
  const ep = OAUTH[providerKey]; const c = creds(providerKey);
  if (!ep) throw new Error('not_oauth');
  return toBundle(await tokenPost(ep.token, { grant_type: 'authorization_code', code, client_id: c.id, client_secret: c.secret, redirect_uri: REDIRECT_URI }));
}

export async function refreshTokens(providerKey: string, refreshToken: string): Promise<TokenBundle> {
  const ep = OAUTH[providerKey]; const c = creds(providerKey);
  if (!ep) throw new Error('not_oauth');
  const b = await tokenPost(ep.token, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: c.id, client_secret: c.secret });
  const bundle = toBundle(b);
  if (!bundle.refresh_token) bundle.refresh_token = refreshToken; // most providers keep the same refresh token
  return bundle;
}

// Best-effort revoke at the provider (never throws — disconnect proceeds regardless).
export async function revokeToken(providerKey: string, token: string): Promise<void> {
  const ep = OAUTH[providerKey];
  if (!ep?.revoke) return;
  try { await fetchT(ep.revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }).toString() }); } catch { /* best-effort */ }
}
