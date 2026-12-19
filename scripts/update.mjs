// Hourly job: finds the most-viewed TikTok, YouTube Short and Instagram Reel,
// plus Roblox player stats, and writes them to data.json for the website.
// Each source is optional: if its secrets are missing or it fails, the old value is kept.
import { readFile, writeFile } from 'node:fs/promises';
import { loadToken, saveToken } from './tiktok-token.mjs';

const env = process.env;
const FILE = new URL('../data.json', import.meta.url);
const data = JSON.parse(await readFile(FILE, 'utf8'));

async function getJSON(url, opts = {}) {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${url.split('?')[0]}: ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}
const short = t => { const s = String(t || '').split(/(?<=[.!?])\s|\n/)[0].trim(); return s.length > 90 ? s.slice(0, 87).trimEnd() + '...' : s; };
const analytics = { updated: null, youtube: [], tiktok: [], reels: [] };
const top = list => list.reduce((a, b) => (b && (!a || b.views > a.views) ? b : a), null);

// YouTube Shorts: the "UUSH" playlist holds a channel's Shorts.
async function youtube() {
  const { YT_API_KEY: key, YT_HANDLE: handle } = env;
  let ch = env.YT_CHANNEL_ID;
  if (!key || (!ch && !handle)) return;
  if (!ch) {
    const c = await getJSON(`https://www.googleapis.com/youtube/v3/channels?part=id&forHandle=${encodeURIComponent(handle)}&key=${key}`);
    ch = c.items?.[0]?.id;
    if (!ch) throw new Error('YouTube channel not found for ' + handle);
  }
  const ids = [];
  let page = '';
  do {
    let r;
    try {
      r = await getJSON(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=UUSH${ch.slice(2)}&key=${key}${page && '&pageToken=' + page}`);
    } catch (e) {
      if (e.message.startsWith('404')) { console.log('YouTube: channel found, no Shorts posted yet'); return; }
      throw e;
    }
    ids.push(...r.items.map(i => i.contentDetails.videoId));
    page = r.nextPageToken || '';
  } while (page && ids.length < 500);
  const vids = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await getJSON(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${ids.slice(i, i + 50).join(',')}&key=${key}`);
    vids.push(...r.items.map(v => ({
      title: v.snippet.title,
      posted: v.snippet.publishedAt,
      likes: Number(v.statistics.likeCount || 0),
      comments: Number(v.statistics.commentCount || 0),
      views: Number(v.statistics.viewCount || 0),
      url: `https://www.youtube.com/shorts/${v.id}`,
      thumb: v.snippet.thumbnails?.high?.url || ''
    })));
  }
  analytics.youtube = vids;
  // YouTube card = most-liked Short (ties go to more views).
  if (vids.length) { const t = vids.reduce((a, b) => (b.likes > a.likes || (b.likes === a.likes && b.views > a.views) ? b : a)); data.videos.youtube = { title: t.title, views: t.views, likes: t.likes, url: t.url, thumb: t.thumb }; }
}

// TikTok Display API (needs an approved app and a refresh token from a one-time login).
async function tiktok() {
  const { TIKTOK_CLIENT_KEY: ck, TIKTOK_CLIENT_SECRET: cs } = env;
  if (!ck || !cs) return;
  const rt = env.TIKTOK_REFRESH_TOKEN || await loadToken(cs);
  if (!rt) { console.log('TikTok: not connected yet'); return; }
  const tok = await getJSON('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: ck, client_secret: cs, grant_type: 'refresh_token', refresh_token: rt })
  });
  if (!tok.access_token) throw new Error('TikTok token refresh failed: ' + (tok.error_description || tok.error));
  if (tok.refresh_token && tok.refresh_token !== rt && !env.TIKTOK_REFRESH_TOKEN) await saveToken(tok.refresh_token, cs);
  const vids = [];
  let cursor, more = true;
  while (more && vids.length < 500) {
    const r = await getJSON('https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,view_count,like_count,comment_count,share_count,create_time,share_url,cover_image_url', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cursor ? { max_count: 20, cursor } : { max_count: 20 })
    });
    const d = r.data || {};
    vids.push(...(d.videos || []).map(v => ({
      title: short(v.title || v.video_description) || 'TikTok',
      views: v.view_count || 0,
      likes: v.like_count || 0,
      comments: v.comment_count || 0,
      shares: v.share_count || 0,
      posted: v.create_time ? new Date(v.create_time * 1000).toISOString() : null,
      url: v.share_url,
      thumb: v.cover_image_url || ''
    })));
    more = d.has_more; cursor = d.cursor;
  }
  analytics.tiktok = vids.map(({ thumb, ...v }) => ({ ...v, url: (v.url || '').split('?')[0] }));
  if (vids.length) { const t = top(vids); data.videos.tiktok = { title: t.title, views: t.views, url: t.url, thumb: t.thumb }; }
}

// Instagram Reels (Business or Creator account, Instagram API with Instagram Login).
async function reels() {
  const t = env.IG_ACCESS_TOKEN;
  if (!t) return;
  // Works with both Instagram-login tokens (graph.instagram.com) and
  // Meta "Unified login" system-user tokens (graph.facebook.com).
  const bases = ['https://graph.instagram.com/v21.0', 'https://graph.facebook.com/v21.0'];
  let id = env.IG_USER_ID, base, media, lastErr;
  for (const b of bases) {
    try {
      let uid = id;
      if (!uid && b.includes('instagram')) uid = (await getJSON(`${b}/me?fields=user_id&access_token=${t}`)).user_id;
      if (!uid && b.includes('facebook')) {
        const pages = await getJSON(`${b}/me/accounts?fields=instagram_business_account&access_token=${t}`);
        uid = (pages.data || []).map(p => p.instagram_business_account?.id).find(Boolean);
      }
      if (!uid) throw new Error('no Instagram account id');
      media = await getJSON(`${b}/${uid}/media?fields=id,caption,media_product_type,permalink,thumbnail_url&limit=100&access_token=${t}`);
      base = b; id = uid; break;
    } catch (e) { lastErr = e; console.warn(`Instagram via ${b}:`, e.message); }
  }
  if (!media) {
    for (const q of ['me?fields=id,name', 'me?fields=id,username,user_id,account_type', 'me/accounts?fields=id,name,instagram_business_account', 'me/businesses?fields=id,name']) {
      for (const b of bases) { try { console.log('IG debug', b, q, JSON.stringify(await getJSON(`${b}/${q}&access_token=${t}`)).slice(0, 400)); } catch (e) { console.log('IG debug', b, q, e.message); } }
    }
    throw lastErr;
  }
  console.log(`Instagram: account ${id} via ${base}`);
  const list = (media.data || []).filter(m => m.media_product_type === 'REELS');
  const vids = [];
  let insightsOk = false;
  for (const m of list) {
    let views = null;
    for (const metric of ['views', 'plays']) {
      try {
        const ins = await getJSON(`${base}/${m.id}/insights?metric=${metric}&access_token=${t}`);
        views = ins.data?.[0]?.values?.[0]?.value ?? ins.data?.[0]?.total_value?.value ?? 0;
        insightsOk = true;
        break;
      } catch (e) { console.warn(`Reel insights (${metric}):`, e.message); }
    }
    vids.push({ title: short(m.caption) || 'Reel', views, url: m.permalink, thumb: m.thumbnail_url || '' });
  }
  if (list.length && !insightsOk) {
    try { console.log('IG token permissions:', JSON.stringify((await getJSON(`${base}/me/permissions?access_token=${t}`)).data)); } catch (e) { console.log('IG permissions check:', e.message); }
  }
  analytics.reels = vids.map(({ thumb, ...v }) => v);
  // With view counts show the most-viewed Reel; without them (Meta needs business
  // verification for insights) show the newest Reel with views null ("Watch on Instagram").
  if (vids.length) data.videos.reels = insightsOk ? top(vids.map(v => ({ ...v, views: v.views ?? 0 }))) : { ...vids[0], views: null };
}

// Roblox: live players from the public games API, all-time hours from Open Cloud analytics.
async function roblox() {
  const ids = (env.ROBLOX_UNIVERSE_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!ids.length) return;
  const g = await getJSON(`https://games.roblox.com/v1/games?universeIds=${ids.join(',')}`);
  data.stats.currentPlayers = (g.data || []).reduce((n, x) => n + (x.playing || 0), 0);
  if (!env.ROBLOX_API_KEY) return;
  let hours = 0;
  for (const u of ids) {
    const r = await getJSON(`https://apis.roblox.com/analytics-query-api/v1/universes/${u}/metrics`, {
      method: 'POST',
      headers: { 'x-api-key': env.ROBLOX_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ metric: 'TotalPlayTimeHours', granularity: 'None', startTime: '2026-12-01T00:00:00Z', endTime: new Date().toISOString() })
    });
    const sum = o => (o && typeof o === 'object') ? Object.entries(o).reduce((n, [k, v]) => n + (k === 'value' && typeof v === 'number' ? v : sum(v)), 0) : 0;
    hours += sum(r);
  }
  data.stats.hoursPlayed = Math.round(hours);
}

// Discord: public invite lookup gives member and online counts (no token needed).
async function discord() {
  const code = env.DISCORD_INVITE || 'VK5V2TDzB';
  const r = await getJSON(`https://discord.com/api/v10/invites/${code}?with_counts=true`);
  if (r.approximate_member_count) data.discord = { members: r.approximate_member_count, online: r.approximate_presence_count || 0 };
}

for (const [name, fn] of Object.entries({ youtube, tiktok, reels, roblox, discord })) {
  try { await fn(); } catch (e) { console.error(`${name} failed:`, e.message); }
}
data.updated = new Date().toISOString();
await writeFile(FILE, JSON.stringify(data, null, 2) + '\n');
analytics.updated = data.updated;
for (const k of ['youtube', 'tiktok', 'reels']) analytics[k].sort((a, b) => b.views - a.views);
await writeFile(new URL('../analytics.json', import.meta.url), JSON.stringify(analytics, null, 2) + '\n');
console.log(JSON.stringify(data, null, 2));
