# Qazvuwork-backend
## Mobile app API (`src/app-api/`)

The Flutter app uses root paths (`/orders`, `/profile`, `/ws` …) as described in the
app's `API.md`. The existing `/api/...` routes and Socket.IO are kept.

Setup: copy `.env.example` to `.env`, then
`npm ci && npx prisma migrate deploy && npx prisma generate && npm run build && npm start`.
Build the app with `--dart-define=API_BASE_URL=https://your-host` (no `/api`, no CA pin).

Limits: calls, live location and app rate limits are held in memory (run one
instance). Terms in `content.js` are drafts. No email service is connected.
