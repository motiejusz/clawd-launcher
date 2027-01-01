'use strict';
// The Microsoft -> Xbox Live -> XSTS -> Minecraft Services sign-in chain. No UI and no storage in here.
// Every failure is an AuthError with a stable `code` and a sentence a player can act on.
const EP = require('./endpoints');
const { fetchRaw, sleep } = require('./util');

// Minecraft's own legacy Live client. It only accepts the MBI_SSL scope, on login.live.com.
const DEFAULT_CLIENT = '00000000402b5328';
const LIVE_SCOPE = 'service::user.auth.xboxlive.com::MBI_SSL';
const ENTRA_SCOPE = 'XboxLive.signin offline_access';
const isGuid = (s) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s || '');
const redirectUri = () => `${EP.LIVE}/oauth20_desktop.srf`;

class AuthError extends Error {
  constructor(code, message, extra = {}) { super(message); this.name = 'AuthError'; this.code = code; Object.assign(this, extra); }
}

/** A GUID is someone's own Azure app and uses the Entra v2 endpoints; anything else is a legacy Live client. */
function flavour(clientId) {
  const id = clientId || DEFAULT_CLIENT;
  return isGuid(id)
    ? { id, entra: true, scope: ENTRA_SCOPE, device: `${EP.ENTRA}/devicecode`, token: `${EP.ENTRA}/token`, deviceExtra: {} }
    : { id, entra: false, scope: LIVE_SCOPE, device: `${EP.LIVE}/oauth20_connect.srf`, token: `${EP.LIVE}/oauth20_token.srf`, deviceExtra: { response_type: 'device_code' } };
}

async function request(url, opts) {
  try { return await fetchRaw(url, opts, { retries: 2, timeout: 25000 }); } catch (e) {
    throw new AuthError('OFFLINE', 'Could not reach the sign-in service. Check your internet connection, VPN or firewall and try again.', { offline: true, detail: e.message });
  }
}
async function body(res) { const text = await res.text(); try { return JSON.parse(text); } catch { return { raw: text.slice(0, 200) }; } }
const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
const json = (o, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(o) });

function oauthError(j, status) {
  const d = String(j.error_description || '').split(/\r?\n/)[0];
  if (j.error === 'invalid_grant') return new AuthError('SESSION_EXPIRED', 'Microsoft ended this sign-in (password change, sign-out elsewhere, or long inactivity). Sign in again.', { detail: d });
  if (j.error === 'authorization_declined' || j.error === 'access_denied') return new AuthError('DECLINED', 'The sign-in was declined on the Microsoft page.');
  if (j.error === 'expired_token' || j.error === 'code_expired') return new AuthError('CODE_EXPIRED', 'The code expired. Start again to get a new one.');
  if (/AADSTS700016|unauthorized_client|invalid_client/.test(`${d} ${j.error}`)) return new AuthError('BAD_CLIENT', 'Microsoft does not accept this application ID. Check the custom application ID in Accounts, or clear it.', { detail: d });
  return new AuthError('MICROSOFT', `Microsoft refused the sign-in: ${d || j.error || `HTTP ${status}`}`);
}

/* ------------------------------ getting a Microsoft token ------------------------------ */

async function startDeviceCode(clientId) {
  const f = flavour(clientId);
  const res = await request(f.device, form({ client_id: f.id, scope: f.scope, ...f.deviceExtra }));
  const j = await body(res);
  if (!res.ok || !j.device_code || !j.user_code) throw oauthError(j, res.status);
  const base = /^https:\/\//.test(j.verification_uri || '') ? j.verification_uri : 'https://www.microsoft.com/link';
  return {
    flavour: f, deviceCode: j.device_code, userCode: j.user_code, verificationUri: base,
    openUri: /microsoft\.com\/link/.test(base) ? `${base}?otc=${encodeURIComponent(j.user_code)}` : base,
    interval: Math.max(0.05, Number(j.interval) || 5), expiresAt: Date.now() + (Number(j.expires_in) || 900) * 1000,
    cookie: (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; '),
  };
}

/** Poll until the player approves. "authorization_pending" arrives as HTTP 400 and is not an error. */
async function pollDeviceCode(dc, isCancelled = () => false) {
  let wait = dc.interval, netFails = 0;
  while (Date.now() < dc.expiresAt) {
    await sleep(wait * 1000);
    if (isCancelled()) throw new AuthError('CANCELLED', 'Sign-in cancelled.');
    const o = form({ client_id: dc.flavour.id, device_code: dc.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
    if (dc.cookie) o.headers.Cookie = dc.cookie;
    let j, res;
    try { res = await request(dc.flavour.token, o); j = await body(res); netFails = 0; } catch (e) { if (++netFails >= 4) throw e; continue; }
    if (isCancelled()) throw new AuthError('CANCELLED', 'Sign-in cancelled.');
    if (res.ok && j.access_token) return j;
    if (j.error === 'authorization_pending') continue;
    if (j.error === 'slow_down') { wait += 5; continue; }
    throw oauthError(j, res.status);
  }
  throw new AuthError('CODE_EXPIRED', 'The code expired. Start again to get a new one.');
}

function authorizeUrl(state) {
  return `${EP.LIVE}/oauth20_authorize.srf?${new URLSearchParams({ client_id: DEFAULT_CLIENT, response_type: 'code', redirect_uri: redirectUri(), scope: LIVE_SCOPE, prompt: 'select_account', state })}`;
}
/** null while the page is still somewhere else; otherwise the code, or a thrown AuthError. */
function readRedirect(url, state) {
  if (!url.startsWith(redirectUri())) return null;
  const u = new URL(url); const q = new URLSearchParams(u.search.slice(1) || u.hash.slice(1));
  if (q.get('error')) throw oauthError({ error: q.get('error'), error_description: q.get('error_description') });
  if (!q.get('code')) return null;
  if (q.get('state') && q.get('state') !== state) throw new AuthError('MICROSOFT', 'The sign-in response did not match this request. Try again.');
  return q.get('code');
}
async function exchangeCode(code) {
  const f = flavour();
  const res = await request(f.token, form({ client_id: f.id, code, grant_type: 'authorization_code', redirect_uri: redirectUri(), scope: f.scope }));
  const j = await body(res);
  if (!res.ok || !j.access_token) throw oauthError(j, res.status);
  return j;
}
async function refreshMicrosoft(refreshToken, clientId) {
  const f = flavour(clientId);
  const res = await request(f.token, form({ client_id: f.id, refresh_token: refreshToken, grant_type: 'refresh_token', scope: f.scope }));
  const j = await body(res);
  if (!res.ok || !j.access_token) {
    if (res.status >= 500 || res.status === 429) throw new AuthError('OFFLINE', 'Microsoft sign-in is temporarily unavailable. Try again in a minute.', { offline: true });
    throw oauthError(j, res.status);
  }
  return j;
}

/* ------------------------------ Xbox and Minecraft ------------------------------ */

const XERR = {
  2148916227: ['XBOX_BANNED', 'This account is banned from Xbox services, so Minecraft sign-in is blocked.'],
  2148916229: ['XBOX_CHILD', 'A parent needs to allow online play for this account at account.microsoft.com/family.'],
  2148916233: ['NO_XBOX', 'This Microsoft account has no Xbox profile yet. Create one (free) at xbox.com, then sign in again.'],
  2148916234: ['XBOX_TERMS', 'Accept the Xbox terms at xbox.com with this account, then sign in again.'],
  2148916235: ['XBOX_REGION', 'Xbox services are not available in this account\'s region.'],
  2148916236: ['XBOX_AGE', 'This account needs age verification at xbox.com before it can sign in.'],
  2148916237: ['XBOX_AGE', 'This account needs age verification at xbox.com before it can sign in.'],
  2148916238: ['XBOX_CHILD', 'This is a child account. An adult has to add it to a Microsoft family group at account.microsoft.com/family first.'],
};

async function xboxUserToken(msToken, entra) {
  let last;
  // Live (MBI_SSL) tickets use "t=", Entra tickets use "d=". The other form is a harmless fallback.
  for (const prefix of entra ? ['d='] : ['t=', 'd=']) {
    const res = await request(EP.XBL_USER, json({ Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: prefix + msToken }, RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT' }, { 'x-xbl-contract-version': '1' }));
    if (res.ok) { const j = await body(res); if (j.Token) return j.Token; }
    last = res.status;
    if (![400, 401].includes(last)) break;
  }
  throw new AuthError('XBOX', `Xbox Live did not accept the sign-in (HTTP ${last}). Try again in a minute.`);
}
async function xsts(userToken) {
  const res = await request(EP.XSTS, json({ Properties: { SandboxId: 'RETAIL', UserTokens: [userToken] }, RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT' }, { 'x-xbl-contract-version': '1' }));
  const j = await body(res);
  if (!res.ok || !j.Token) {
    const known = XERR[j.XErr];
    throw new AuthError(known ? known[0] : 'XBOX', known ? known[1] : `Xbox Live refused this account (${j.XErr || `HTTP ${res.status}`}).`);
  }
  return { token: j.Token, uhs: j.DisplayClaims.xui[0].uhs };
}
async function minecraftToken(x) {
  const res = await request(`${EP.MC_SERVICES}/authentication/login_with_xbox`, json({ identityToken: `XBL3.0 x=${x.uhs};${x.token}` }));
  const j = await body(res);
  if (res.ok && j.access_token) return { token: j.access_token, expiresAt: Date.now() + (Number(j.expires_in) || 86400) * 1000 };
  if (res.status === 429) throw new AuthError('RATE_LIMIT', 'Too many sign-ins in a short time. Wait a few minutes, then try again.');
  if (res.status === 403 && /app registration/i.test(JSON.stringify(j))) throw new AuthError('APP_NOT_APPROVED', 'Your custom application ID is not approved for Minecraft yet. Apply at aka.ms/mce-reviewappid, or clear the custom ID in Accounts.');
  throw new AuthError('MINECRAFT', `Minecraft services refused the sign-in (HTTP ${res.status}). They may be down; try again shortly.`);
}
async function profile(mcToken) {
  const headers = { Authorization: `Bearer ${mcToken}` };
  const res = await request(`${EP.MC_SERVICES}/minecraft/profile`, { headers });
  const j = await body(res);
  if (res.ok && j.id) return j;
  if (res.status === 401) throw new AuthError('TOKEN', 'The Minecraft session is no longer valid.');
  if (res.status === 429) throw new AuthError('RATE_LIMIT', 'Too many requests to Minecraft services. Wait a few minutes, then try again.');
  if (res.status !== 404) throw new AuthError('MINECRAFT', `Minecraft services did not return a profile (HTTP ${res.status}). Try again shortly.`);
  const er = await request(`${EP.MC_SERVICES}/entitlements/mcstore`, { headers });
  const owned = er.ok && ((await body(er)).items || []).some((i) => /^(game|product)_minecraft$/.test(i.name));
  if (owned) throw new AuthError('NO_PROFILE', 'You own Minecraft but have not picked a player name yet. Choose one at minecraft.net/profile, then sign in again.');
  throw new AuthError('NOT_OWNED', 'This Microsoft account does not own Minecraft: Java Edition. If you bought it on another account, sign in with that one.');
}
function xuidOf(token) { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).xuid || ''; } catch { return ''; } }

/** Microsoft token -> Minecraft session. `onStep` gets short progress labels. */
async function minecraftSession(ms, clientId, onStep = () => {}) {
  onStep('xbox');
  const user = await xboxUserToken(ms.access_token, flavour(clientId).entra);
  const x = await xsts(user);
  onStep('minecraft');
  const mc = await minecraftToken(x);
  onStep('profile');
  return { mcToken: mc.token, mcExpiresAt: mc.expiresAt, xuid: xuidOf(mc.token), profile: await profile(mc.token) };
}

module.exports = { AuthError, DEFAULT_CLIENT, isGuid, startDeviceCode, pollDeviceCode, authorizeUrl, readRedirect, exchangeCode, refreshMicrosoft, minecraftSession, profile };
