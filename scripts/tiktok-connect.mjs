// One-time: trade the login code from tiktok-callback.html for a refresh token and store it encrypted.
import { saveToken } from './tiktok-token.mjs';
const { TIKTOK_CLIENT_KEY: ck, TIKTOK_CLIENT_SECRET: cs, CODE: code, REDIRECT_URI: redirect } = process.env;
if (!ck || !cs) throw new Error('Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET as repository secrets first.');
const res = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_key: ck, client_secret: cs, code: decodeURIComponent(code.trim()), grant_type: 'authorization_code', redirect_uri: redirect })
});
const body = await res.json();
if (!body.refresh_token) throw new Error('TikTok refused the code: ' + (body.error_description || body.error || res.status));
await saveToken(body.refresh_token, cs);
console.log('TikTok connected. Scopes:', body.scope);
