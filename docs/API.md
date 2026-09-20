# Wasel API

Base URL: the server origin (production: `https://wasel-sandy.vercel.app`). All bodies are JSON (UTF‑8). Notification text is never written to server logs.

Authentication kinds:
- **User session** — browser cookie `wasel_session` (web panel).
- **Phone device token** — header `X-Device-Token: wsp_…` (from phone registration).
- **Display device token** — header `X-Device-Token: wsd_…`, or the httpOnly cookie `wasel_display` set during pairing (web display).
- **Phone-number API key** (legacy SMS path) — header `X-Api-Key: wsl_…`.

Every device call also checks the business is `ACTIVE` with a valid license; otherwise `403 {"error":"BUSINESS_NOT_ACTIVE","status":…}`.

## Phone app

### `POST /api/devices/phone/register`
```json
{ "username": "owner", "password": "…", "deviceName": "هاتف المحل", "platform": "Android 14 · Samsung A15", "appVersion": "0.1.0", "fingerprint": "…" }
```
→ `200 { ok, deviceToken, deviceId: "WSL-D-…", business: {id, name}, allowedApps: [{packageName, label, enabled, color, walletCode}] }`
Errors: `401 INVALID_CREDENTIALS`, `403 FORBIDDEN` (needs owner/manager), `403 BUSINESS_NOT_ACTIVE`, `409 PHONE_LIMIT_REACHED`, `429`.

### `GET /api/devices/phone/config`
→ `{ ok, access: {ok, status}, business, device, displays, allowedApps, limits: {maxTextChars: 4000, maxBatch: 50} }`

### `POST /api/devices/phone/allowed-apps`
`{ "packageName": "com.ahd.jaib", "label": "جيب", "enabled": true }` → `{ ok, allowedApps }` (upsert; the list is shared by all phones of the business).

### `POST /api/notifications/ingest`
```json
{ "events": [ { "eventId": "<uuid from the phone>", "packageName": "com.ahd.jaib", "appName": "جيب", "title": "جيب",
  "text": "<original text, ≤ 4000 chars>", "postedAt": "2026-09-20T08:00:00Z", "capturedAt": "2026-09-20T08:00:01Z", "attempt": 1, "isTest": false } ] }
```
→ `200 { ok, results: [ { eventId, status: "STORED" | "DUPLICATE" | "IGNORED_APP" | "INVALID", id? } ] }`
Rules: packages not on the business allow-list are ignored (not stored); duplicates by `(device, eventId)`; text is stored verbatim; optional extraction (`amount`, `currency`, `reference`, `senderName`) happens only when the allowed app is linked to a wallet's templates and never alters the text. Rate limit 300 req/min per device; batch ≤ 50.

## Display

### `POST /api/devices/display/pair`
- `{ "action": "start", "displayName": "شاشة الكاشير", "platform": "android-tv" }` → `{ ok, code: "AB12CD", secret, expiresAt }` (5 minutes, single use).
- `{ "action": "poll", "code", "secret", "wantCookie": false }` → `{ ok, status: "PENDING" | "EXPIRED" | "CLAIMED", deviceToken?, deviceId?, businessName? }`. On `CLAIMED` the token is returned **once**; with `wantCookie: true` it is set as an httpOnly cookie instead (web display).
- `{ "action": "claim", "code", "name" }` — user session; binds the display to the caller's business. `404 NOT_FOUND`, `400 ALREADY_CLAIMED | EXPIRED`, `409 DISPLAY_LIMIT_REACHED`.
- `{ "action": "reset" }` — clears the web display cookie.

### `GET /api/devices/display/stream` (SSE)
Events: `ready`, `notification` (public event, `replay: true` for the unacknowledged backlog), `revoked`. Reconnect automatically; every delivered event is recorded per display.

### `GET /api/notifications?since=<ISO>&limit=20&wait=25`
Display token: unacknowledged events (long-polls up to `wait` seconds — for native clients without SSE). User session: recent events of the business.

### `POST /api/notifications/{id}/acknowledge`
Display token → `{ ok }`. Prevents the card from being replayed on reconnect.

### `GET | PUT /api/devices/display/settings`
`{ mode: "latest"|"list", listSize, holdSeconds, pinUntilAck, sound, volume, showOriginalText, nightMode }`

## Devices (user session, `phones.manage`)
- `GET /api/devices` → phones and displays with status / last seen.
- `DELETE /api/devices/{id}` → revoke (token dies immediately; history kept).

## Public event shape
```json
{ "id", "packageName", "appName", "title", "text", "postedAt", "capturedAt", "receivedAt", "isTest",
  "amount": null, "currency": null, "reference": null, "senderName": null, "walletCode": null, "color": "#c23b3b" }
```

## Other endpoints
- Licensing for installed software: `POST /api/license/activate`, `POST /api/license/check`, `GET /api/license/public-key` (Ed25519-signed responses) — see `/admin/licensing`.
- Legacy SMS ingestion: `POST /api/ingest/sms` with `X-Api-Key` — see README.
- `GET /api/health` → `{ ok, time }`.
