// Keeps the TikTok refresh token in the repo, encrypted with the app's client secret (AES-256-GCM).
import { scryptSync, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
const FILE = new URL('../tiktok-token.enc', import.meta.url);
const key = (secret, salt) => scryptSync(secret, salt, 32);
export async function saveToken(token, secret) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(secret, salt), iv);
  const enc = Buffer.concat([c.update(token, 'utf8'), c.final()]);
  await writeFile(FILE, Buffer.concat([salt, iv, c.getAuthTag(), enc]).toString('base64') + '\n');
}
export async function loadToken(secret) {
  let raw;
  try { raw = Buffer.from((await readFile(FILE, 'utf8')).trim(), 'base64'); } catch { return null; }
  const d = createDecipheriv('aes-256-gcm', key(secret, raw.subarray(0, 16)), raw.subarray(16, 28));
  d.setAuthTag(raw.subarray(28, 44));
  return Buffer.concat([d.update(raw.subarray(44)), d.final()]).toString('utf8');
}
