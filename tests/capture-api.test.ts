import { describe, it, expect, beforeAll } from "vitest";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { businessPublicId } from "@/lib/licensing/ids";
import { issueLicense } from "@/lib/licensing/service";
import { seedDefaultAllowedApps } from "@/lib/capture/apps";
import { claimPairing, pollPairing, startPairing } from "@/lib/capture/pairing";
import { SEED_WALLETS } from "@/lib/parser/seed-templates";
import { POST as registerPhone } from "@/app/api/devices/phone/register/route";
import { GET as phoneConfig } from "@/app/api/devices/phone/config/route";
import { POST as ingest } from "@/app/api/notifications/ingest/route";
import { GET as listNotifications } from "@/app/api/notifications/route";
import { POST as acknowledge } from "@/app/api/notifications/[id]/acknowledge/route";
import { POST as pair } from "@/app/api/devices/display/pair/route";
import { GET as displaySettings, PUT as putDisplaySettings } from "@/app/api/devices/display/settings/route";

const BASE = "http://test.local";
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(BASE + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = (path: string, headers: Record<string, string> = {}) => new Request(BASE + path, { headers });
const j = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, any> });

let businessId: string;
let userId: string;
let phoneToken: string;
let displayToken: string;

const now = () => new Date().toISOString();
const ev = (over: Partial<Record<string, unknown>> = {}) => ({
  eventId: "evt-" + Math.random().toString(36).slice(2),
  packageName: "com.ahd.jaib",
  appName: "جيب",
  title: "جيب",
  text: "تم استلام مبلغ 900 ريال من العميل محمد أحمد. رقم العملية 3567878.",
  postedAt: now(),
  capturedAt: now(),
  attempt: 1,
  isTest: false,
  ...over,
});

beforeAll(async () => {
  await db.notificationDelivery.deleteMany();
  await db.notificationEvent.deleteMany();
  await db.pairingCode.deleteMany();
  await db.allowedApp.deleteMany();
  await db.device.deleteMany();
  await db.license.deleteMany();
  await db.user.deleteMany({ where: { username: { startsWith: "cap_" } } });
  await db.business.deleteMany({ where: { name: { startsWith: "cap-" } } });
  if ((await db.wallet.count()) === 0) {
    for (const w of SEED_WALLETS) await db.wallet.create({ data: { code: w.code, name: w.name, senderIds: JSON.stringify(w.senderIds), templates: { create: w.templates } } });
  }
  const biz = await db.business.create({ data: { publicId: businessPublicId(), name: "cap-shop", status: "ACTIVE" } });
  businessId = biz.id;
  await issueLicense({ businessId, maxPhones: 1, maxDevices: 1 });
  await seedDefaultAllowedApps(businessId);
  const owner = await db.user.create({ data: { businessId, username: "cap_owner", fullName: "Owner", passwordHash: hashPassword("Cap@12345"), role: "OWNER" } });
  userId = owner.id;
  await db.user.create({ data: { businessId, username: "cap_emp", fullName: "Emp", passwordHash: hashPassword("Cap@12345"), role: "EMPLOYEE" } });
});

describe("phone registration", () => {
  it("rejects bad credentials and employees, registers for an owner, enforces maxPhones", async () => {
    expect((await j(await registerPhone(post("/api/devices/phone/register", { username: "cap_owner", password: "wrong", deviceName: "p" })))).status).toBe(401);
    expect((await j(await registerPhone(post("/api/devices/phone/register", { username: "cap_emp", password: "Cap@12345", deviceName: "p" })))).status).toBe(403);

    const r = await j(await registerPhone(post("/api/devices/phone/register", { username: "cap_owner", password: "Cap@12345", deviceName: "هاتف المحل", platform: "Android 14", appVersion: "0.1.0" })));
    expect(r.status).toBe(200);
    expect(r.body.deviceToken).toMatch(/^wsp_/);
    expect(r.body.allowedApps.map((a: any) => a.packageName)).toContain("com.ahd.jaib");
    phoneToken = r.body.deviceToken;

    const again = await j(await registerPhone(post("/api/devices/phone/register", { username: "cap_owner", password: "Cap@12345", deviceName: "second" })));
    expect(again.status).toBe(409);
    expect(again.body.error).toBe("PHONE_LIMIT_REACHED");
  });

  it("serves config with the allow-list", async () => {
    const r = await j(await phoneConfig(get("/api/devices/phone/config", { "x-device-token": phoneToken })));
    expect(r.status).toBe(200);
    expect(r.body.access.ok).toBe(true);
    expect(r.body.allowedApps.length).toBeGreaterThanOrEqual(5);
    expect((await j(await phoneConfig(get("/api/devices/phone/config", { "x-device-token": "wsp_nope" })))).status).toBe(401);
  });
});

describe("notification ingest", () => {
  it("stores allowed-app events verbatim with optional extraction, ignores others, dedupes by eventId", async () => {
    const e1 = ev();
    const r = await j(await ingest(post("/api/notifications/ingest", { events: [e1, ev({ packageName: "com.whatsapp", appName: "WhatsApp", text: "hello" }), ev({ eventId: e1.eventId, text: "retry of same" })] }, { "x-device-token": phoneToken })));
    expect(r.status).toBe(200);
    const statuses = r.body.results.map((x: any) => x.status);
    expect(statuses).toEqual(["STORED", "IGNORED_APP", "DUPLICATE"]);

    const row = await db.notificationEvent.findFirstOrThrow({ where: { eventId: e1.eventId } });
    expect(row.text).toBe(e1.text); // never modified
    expect(row.amount).toBe(900); // optional extraction via the linked wallet's templates
    expect(row.reference).toBe("3567878");
    expect(row.walletCode).toBe("jaib");
    expect(await db.notificationEvent.count({ where: { packageName: "com.whatsapp" } })).toBe(0);

    const notif = await db.notification.findMany({ where: { businessId } });
    expect(notif.length).toBe(2); // owner + employee
  });

  it("accepts the app's own test notification without an allow-list entry and keeps generic text without guessing", async () => {
    const r = await j(await ingest(post("/api/notifications/ingest", { events: [ev({ packageName: "com.wasel.phone", appName: "واصل", text: "إشعار تجريبي", isTest: true }), ev({ text: "لديك إشعار جديد" })] }, { "x-device-token": phoneToken })));
    expect(r.body.results.map((x: any) => x.status)).toEqual(["STORED", "STORED"]);
    const generic = await db.notificationEvent.findFirstOrThrow({ where: { text: "لديك إشعار جديد" } });
    expect(generic.amount).toBeNull();
    const test = await db.notificationEvent.findFirstOrThrow({ where: { packageName: "com.wasel.phone" } });
    expect(test.isTest).toBe(true);
  });

  it("validates size and batch limits", async () => {
    const big = await j(await ingest(post("/api/notifications/ingest", { events: [ev({ text: "x".repeat(4001) })] }, { "x-device-token": phoneToken })));
    expect(big.status).toBe(400);
    const many = await j(await ingest(post("/api/notifications/ingest", { events: Array.from({ length: 51 }, () => ev()) }, { "x-device-token": phoneToken })));
    expect(many.status).toBe(400);
  });
});

describe("display pairing + delivery", () => {
  let code: string;
  let secret: string;

  it("start → pending → claim → token handed over once", async () => {
    const s = await j(await pair(post("/api/devices/display/pair", { action: "start", displayName: "شاشة الكاشير", platform: "web" })));
    expect(s.status).toBe(200);
    expect(s.body.code).toMatch(/^[A-Z2-9]{6}$/);
    code = s.body.code;
    secret = s.body.secret;

    const pending = await j(await pair(post("/api/devices/display/pair", { action: "poll", code, secret })));
    expect(pending.body.status).toBe("PENDING");
    expect((await j(await pair(post("/api/devices/display/pair", { action: "poll", code, secret: "pair_wrong_secret_value" })))).status).toBe(404);

    const claim = await claimPairing({ code: code.toLowerCase(), businessId, userId, name: "شاشة 1" });
    expect("ok" in claim && claim.ok).toBe(true);
    expect((await claimPairing({ code, businessId, userId })).error).toBe("ALREADY_CLAIMED");

    const claimed = await j(await pair(post("/api/devices/display/pair", { action: "poll", code, secret })));
    expect(claimed.body.status).toBe("CLAIMED");
    expect(claimed.body.deviceToken).toMatch(/^wsd_/);
    displayToken = claimed.body.deviceToken;

    // Second pickup gets nothing.
    expect((await j(await pair(post("/api/devices/display/pair", { action: "poll", code, secret })))).status).toBe(404);
  });

  it("enforces the display limit and rejects expired codes", async () => {
    const s = await startPairing({ displayName: "second" });
    const r = await claimPairing({ code: s.code, businessId, userId });
    expect(r.error).toBe("DISPLAY_LIMIT_REACHED");
    await db.pairingCode.update({ where: { code: s.code }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await pollPairing(s.code, s.secret))?.status).toBe("EXPIRED");
  });

  it("display lists pending events, marks delivery, and acknowledges", async () => {
    const r = await j(await listNotifications(get("/api/notifications?limit=10", { "x-device-token": displayToken })));
    expect(r.status).toBe(200);
    expect(r.body.events.length).toBe(3); // jaib + test + generic
    expect(r.body.events.every((e: any) => typeof e.text === "string")).toBe(true);
    const first = r.body.events[0];
    expect(await db.notificationDelivery.count({ where: { eventId: first.id } })).toBe(1);

    const ack = await j(await acknowledge(post(`/api/notifications/${first.id}/acknowledge`, {}, { "x-device-token": displayToken }), { params: Promise.resolve({ id: first.id }) }));
    expect(ack.status).toBe(200);
    const after = await j(await listNotifications(get("/api/notifications?limit=10", { "x-device-token": displayToken })));
    expect(after.body.events.map((e: any) => e.id)).not.toContain(first.id);
    expect((await db.notificationEvent.findUniqueOrThrow({ where: { id: first.id } })).deliveryStatus).toBe("ACKNOWLEDGED");
  });

  it("stores and returns display settings", async () => {
    const put = await j(await putDisplaySettings(new Request(BASE + "/api/devices/display/settings", { method: "PUT", headers: { "content-type": "application/json", "x-device-token": displayToken }, body: JSON.stringify({ mode: "latest", sound: false, volume: 0.3 }) })));
    expect(put.body.settings.mode).toBe("latest");
    const g = await j(await displaySettings(get("/api/devices/display/settings", { "x-device-token": displayToken })));
    expect(g.body.settings).toMatchObject({ mode: "latest", sound: false, volume: 0.3, listSize: 5 });
    expect(g.body.business.name).toBe("cap-shop");
  });

  it("a revoked display is rejected immediately", async () => {
    const dev = await db.device.findFirstOrThrow({ where: { businessId, kind: "DISPLAY" } });
    const { revokeDevice } = await import("@/lib/capture/devices");
    await revokeDevice(dev.id);
    expect((await j(await listNotifications(get("/api/notifications", { "x-device-token": displayToken })))).status).toBe(401);
  });
});
