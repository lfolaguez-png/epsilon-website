# Epsilon Studio website

Static site (index.html + emblem.png) that reads its numbers and top videos from data.json.
A GitHub Action (.github/workflows/update.yml) runs scripts/update.mjs every hour and commits a fresh data.json.

## Secrets (GitHub repo > Settings > Secrets and variables > Actions)
Each source is optional; missing secrets just keep the old value.
- YouTube: YT_API_KEY (Google Cloud, YouTube Data API v3). Handle @EpsilonStudio-l2h is set in the workflow.
- TikTok: TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_REFRESH_TOKEN (TikTok developer app with Login Kit + Display API, scopes user.info.basic and video.list).
- Instagram Reels: IG_USER_ID, IG_ACCESS_TOKEN (Business/Creator account, Instagram API with Instagram Login; long-lived token lasts 60 days, refresh it).
- Roblox: ROBLOX_UNIVERSE_IDS (comma list), ROBLOX_API_KEY (Open Cloud key with analytics read on the universe).

## Hosting
GitHub Pages from the main branch root. Free Pages needs a public repo; secrets stay private.
