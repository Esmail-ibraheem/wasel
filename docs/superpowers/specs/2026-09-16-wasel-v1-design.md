# نظام واصل (Wasel) — v1 Design

**Date:** 2026-09-16 · **Status:** approved (user chose approach A, asked to build without further questions)

## Goal
A multi-tenant web app that turns e-wallet transfer SMS notifications (Jaib, Floosak, Cash, ONE Cash, Jawali, …) into a central, searchable, role-controlled transfer log for Yemeni businesses, with live in-app notifications.

## Decisions (from brainstorming)
| Question | Decision |
|---|---|
| Scope | Working full-stack app; SMS enters via a secured ingestion API + manual paste form |
| SMS samples | None available → plausible formats, patterns editable in admin UI |
| Tenancy | Self-signup SaaS; hidden super-admin manages tenants + global wallet parsers |
| Language | Arabic only, RTL |
| Phone verification | Reverse-OTP: number stays `PENDING` until a message containing its code arrives through the ingestion channel |
| Stack | Next.js 15 (App Router, TS) · Tailwind v4 · Prisma 6 + SQLite · Zod · Vitest · SSE for realtime |

## Architecture
Single Next.js app at `F:\wasel`:
- `src/app/(auth)` — login / register pages (server actions)
- `src/app/app/**` — tenant dashboard (server components + small client islands)
- `src/app/admin/**` — super-admin panel
- `src/app/api/ingest/sms` — webhook (API key + optional HMAC)
- `src/app/api/events` — SSE stream of notifications for the logged-in user
- `src/app/api/transfers/export` — CSV export
- `src/lib/` — pure domain code: `parser/` (normalize, match, parse), `ingest.ts`, `auth/` (scrypt passwords, DB sessions), `permissions.ts`, `events.ts` (in-process bus), `audit.ts`, `notify.ts`
- `prisma/schema.prisma`, `prisma/seed.ts`

## Data model (SQLite → string "enums")
- **Business**(id, name, createdAt)
- **User**(id, businessId?, username unique, fullName, passwordHash, role ∈ OWNER|MANAGER|ACCOUNTANT|EMPLOYEE, isSuperAdmin, isActive)
- **Session**(id = sha256(token), userId, expiresAt, userAgent)
- **PhoneNumber**(id, businessId, number unique, label, status ∈ PENDING|VERIFIED|DISABLED, verificationCode, apiKeyHash, apiKeyPrefix, hmacSecret?, verifiedAt, lastSeenAt)
- **Wallet**(id, code unique, name, senderIds JSON[], isActive) — global catalog
- **MessageTemplate**(id, walletId, name, pattern, flags, priority, isActive, sampleText) — regex with named groups `amount, currency, senderName, senderPhone, reference, date, time, account, balance`
- **BusinessWallet**(businessId, walletId, isEnabled) — per-tenant enablement
- **RawMessage**(id, businessId, phoneNumberId, sender, text, receivedAt, source ∈ WEBHOOK|MANUAL, textHash, externalId?, status ∈ PARSED|UNMATCHED|VERIFICATION|DUPLICATE_TRANSFER, walletId?, templateId?, createdById?)
- **Transfer**(id, businessId, phoneNumberId, rawMessageId unique, walletId, amount Float, currency, senderName?, senderPhone?, reference?, transferredAt, account?, balanceAfter?, status ∈ NEW|REVIEWED|CONFIRMED|REJECTED, note?) — `@@unique([businessId, walletId, reference])`
- **TransferEvent**(id, transferId, userId?, fromStatus, toStatus, note, createdAt)
- **Notification**(id, businessId, userId, transferId?, title, body, readAt?)
- **AuditLog**(id, businessId?, userId?, action, entityType?, entityId?, details JSON?, ip?, createdAt)

## Ingestion pipeline (`ingestSms`)
1. Authenticate: `X-Api-Key` → phone (hash lookup); if phone has `hmacSecret`, require `X-Signature = hex(HMAC-SHA256(secret, rawBody))`. In-memory rate limit per key.
2. Normalize text (Arabic-Indic → ASCII digits, whitespace, Arabic comma). `textHash = sha256(phoneId|sender|normText)`.
3. Dedupe: same `externalId` for that phone, or same `textHash` within 24h → return `DUPLICATE` (nothing stored).
4. If phone `PENDING`: text contains its verification code → mark `VERIFIED`, store raw as `VERIFICATION`; otherwise `403 PHONE_NOT_VERIFIED`.
5. Sender → wallet (global active ∧ enabled for business, case-insensitive). No match → `202 IGNORED_SENDER`, **text not stored** (privacy).
6. Try wallet templates by priority; no match → store raw `UNMATCHED` (manager can fix template). 
7. Parsed with reference already present for (business, wallet) → store raw `DUPLICATE_TRANSFER`.
8. Else transaction: RawMessage `PARSED` + Transfer `NEW` + Notification per active business user + AuditLog; publish on event bus → SSE.
Manual paste uses the same function with `source=MANUAL` and an explicit wallet (skips step 5).

## Roles & permissions
| Permission | OWNER | MANAGER | ACCOUNTANT | EMPLOYEE |
|---|:-:|:-:|:-:|:-:|
| transfers.view / review | ✓ | ✓ | ✓ | ✓ |
| transfers.confirm / reject / export | ✓ | ✓ | ✓ | |
| messages.view (raw text) / messages.manual | ✓ | ✓ | ✓ | |
| phones.manage, wallets.manage, users.manage, audit.view | ✓ | ✓ | | |
| settings.manage | ✓ | | | |
MANAGER can manage users below MANAGER; OWNER manages all. Super-admin (flag) has `/admin`: businesses, wallets & templates CRUD, parser tester.

## UI (Arabic RTL)
Pages: `/login`, `/register`, `/app` (overview), `/app/transfers` (filters: date range, amount range, wallet, status, reference/sender text; pagination; CSV), `/app/transfers/[id]` (detail, raw text if permitted, status actions + history), `/app/messages` (raw log), `/app/messages/new` (manual paste), `/app/phones`, `/app/wallets` (enable + test parser), `/app/users`, `/app/audit`, `/app/settings`, `/admin/*`.
Live: SSE → bell badge + toast + optional browser Notification.

## Testing
Vitest: parser (normalization, each seeded template, date parsing), permissions, ingestion integration against a temp SQLite DB (dedupe, verification, ignored sender, unmatched, duplicate reference, happy path). UI verified in the browser pane.

## Out of scope (v1)
Android forwarder, official wallet API verification, invoice linking, Excel/PDF export, data-retention job, multi-instance SSE.

---

## Addendum 2026-09-18 — Licensing & activation

**Requirement (owner):** the system must not be usable by anyone who merely has the URL. A new client is created in a *pending activation* state; only the platform owner may review, approve, reject, suspend, and manage the client's devices and licenses. Verification must be central (server-side), never a value stored on the client machine. Every company, installation, device and license has a unique id and a visible status.

**Model additions**
- `Business.status` PENDING → ACTIVE | REJECTED | SUSPENDED; `publicId` `WSL-B-XXXXXX`; `contactPhone`, `contactNote`, `reviewNote`, `reviewedById/At`, `activatedAt`.
- `License` (`WSL-XXXX-XXXX-XXXX`): status ACTIVE | PENDING | SUSPENDED | EXPIRED, plan, `expiresAt`, `maxPhones/maxUsers/maxDevices`, `lastCheckAt`.
- `Installation` (`WSL-I-…`) and `Device` (`WSL-D-…`, kind PHONE|DESKTOP|SERVER|OTHER, `tokenHash`, status ACTIVE | BLOCKED, `lastSeenAt`, `lastIp`).

**Access rule (pure, `src/lib/licensing/access.ts`)**: usable ⇔ business ACTIVE ∧ ∃ license ACTIVE with `expiresAt` null or in the future. Otherwise the status is PENDING / REJECTED / SUSPENDED / EXPIRED / NO_LICENSE. Expired licenses are lazily flipped to EXPIRED when observed.

**Enforcement points**: `requireUser()` (all tenant pages + server actions) → `/activation`; `/api/ingest/sms` → `403 BUSINESS_NOT_ACTIVE`; `/api/events` and `/api/transfers/export` → 403. Phone/user creation respects license limits.

**Central verification API** (`/api/license/*`): `activate` registers installation+device for a license key and returns a device token; `check` is the heartbeat; every response is Ed25519-signed over canonical JSON with `nonce` + `serverTime`, public key at `/api/license/public-key` and in `/admin/licensing`. Private key derived from `LICENSE_SIGNING_SEED` (required in production). Client policy: stop if status ≠ ACTIVE or no valid signed ACTIVE within `graceSec` (3 days); check every `checkIntervalSec` (6 h).

**Admin**: `/admin` pending queue + businesses table; `/admin/businesses/[id]` approve (issues first license), reject/suspend with a note shown to the client, reactivate, issue/extend/suspend licenses, edit limits, block installations/devices. All actions audited.

---

## Addendum 2026-09-20 — Pivot to notification capture (requirements doc v1.0)

The owner's requirements document replaces SMS as the source with **Android notifications posted by the wallet apps themselves**, captured on a phone in the shop and shown on a **remote display** (Android TV box or Windows PC). No SMS permissions, no Sender ID, no wallet login, no financial operations. The original notification text is stored and displayed verbatim; amount/reference extraction is optional and informational.

**Components**
- `apps/phone` (Kotlin): `NotificationListenerService` filtered by `packageName` allow-list synced from the server; Room queue with states captured → pending_upload → uploaded / upload_failed; WorkManager upload with exponential backoff + 15-min periodic sync; boot receiver; setup wizard (disclosure → notification access → app picker (installed apps + manual package) → registration with owner/manager credentials → test); home status screen; local log.
- Server: `AllowedApp`, `PairingCode` (5-min single-use, token handoff sealed with AES-GCM so it works across serverless instances), `NotificationEvent` (+ per-display `NotificationDelivery` for ack/no-replay), `Device` kinds PHONE/DISPLAY. Endpoints per doc §10: phone register/config/allowed-apps, notifications ingest/list/acknowledge, display pair (start/poll/claim/reset), display SSE stream + settings, devices list/revoke. Business retention (`retentionDays`).
- Display: `/display` web page (pairing code + QR, big RTL cards with wallet colour, latest/list modes, pin-until-ack, chime, night mode, offline banner + local cache, auto-reconnect); `apps/display-tv` WebView kiosk with boot autostart; `apps/display-windows` Edge kiosk launcher.
- Panel: `/app/events`, `/app/devices` (claim display by code, revoke), `/app/apps`; overview leads with captured events. SMS path kept as a secondary/legacy source.

**Verified** (emulator API 33 + local server + browser display): capture → upload → display in seconds; unknown package ignored; duplicate eventId rejected; offline capture then automatic resend; app's own test notification flagged `isTest`; revoked display/phone rejected immediately; pairing token handed over exactly once.

**Left for the owner** (needs real hardware): real wallet apps' package names and notification formats, manufacturer battery behaviour, TV box autostart, reboot survival on the actual phone — see `docs/TESTING-CHECKLIST.md`.
