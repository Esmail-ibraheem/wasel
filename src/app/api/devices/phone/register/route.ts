import { z } from "zod";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { auditData } from "@/lib/audit";
import { getBusinessAccess } from "@/lib/licensing/service";
import { createDevice, countActiveDevices } from "@/lib/capture/devices";
import { clientIp, json, readJson } from "@/lib/capture/http";
import { allowedAppsPayload } from "@/lib/capture/apps";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(256),
  deviceName: z.string().trim().min(1).max(80),
  platform: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(40).optional(),
  fingerprint: z.string().trim().max(200).optional(),
});

/**
 * Registers the phone that runs the Wasel capture app in a business account.
 *
 *   POST /api/devices/phone/register
 *   { username, password, deviceName, platform?, appVersion?, fingerprint? }
 *   → { ok, deviceToken, deviceId, business: {id, name}, allowedApps: [...] }
 *
 * The user must belong to an ACTIVE business and be allowed to manage phones.
 * The token is shown once; the phone stores it and uses it for /api/notifications/ingest.
 */
export async function POST(req: Request) {
  const ip = clientIp(req);
  const limit = rateLimit(`phone-register:${ip ?? "anon"}`, 10, 15 * 60_000);
  if (!limit.ok) return json(429, { ok: false, error: "RATE_LIMITED", retryAfterSec: limit.retryAfterSec });

  const raw = await readJson(req);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return json(400, { ok: false, error: "INVALID_BODY", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
  const { username, password, deviceName, platform, appVersion, fingerprint } = parsed.data;

  const user = await db.user.findUnique({ where: { username: username.toLowerCase() } });
  if (!user || !user.isActive || !user.businessId || !verifyPassword(password, user.passwordHash)) {
    await db.auditLog.create({ data: auditData({ action: "LOGIN_FAILED", businessId: user?.businessId, userId: user?.id, ip, details: { username, via: "phone-register" } }) });
    return json(401, { ok: false, error: "INVALID_CREDENTIALS" });
  }
  if (!can(user.role, "phones.manage")) return json(403, { ok: false, error: "FORBIDDEN", hint: "phones.manage" });

  const access = await getBusinessAccess(user.businessId);
  if (!access.ok) return json(403, { ok: false, error: "BUSINESS_NOT_ACTIVE", status: access.status });

  const maxPhones = access.license?.maxPhones ?? 1;
  if ((await countActiveDevices(user.businessId, "PHONE")) >= maxPhones) {
    return json(409, { ok: false, error: "PHONE_LIMIT_REACHED", maxPhones });
  }

  const { device, token } = await createDevice({
    businessId: user.businessId,
    kind: "PHONE",
    name: deviceName,
    platform,
    appVersion,
    fingerprint,
    registeredById: user.id,
    licenseId: access.license?.id ?? null,
    ip,
  });
  const business = await db.business.findUniqueOrThrow({ where: { id: user.businessId }, select: { id: true, publicId: true, name: true } });
  await db.auditLog.create({
    data: auditData({ action: "DEVICE_REGISTERED", businessId: business.id, userId: user.id, entityType: "Device", entityId: device.id, details: { publicId: device.publicId, kind: "PHONE", name: device.name, platform }, ip }),
  });

  return json(200, {
    ok: true,
    deviceToken: token,
    deviceId: device.publicId,
    business: { id: business.publicId, name: business.name },
    allowedApps: await allowedAppsPayload(business.id),
  });
}
