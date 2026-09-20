import { z } from "zod";
import { db } from "@/lib/db";
import { requireDevice, json, readJson, clientIp } from "@/lib/capture/http";
import { allowedAppsPayload } from "@/lib/capture/apps";
import { auditData } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  packageName: z.string().trim().min(3).max(200).regex(/^[a-zA-Z0-9_.]+$/, "package name"),
  label: z.string().trim().min(1).max(80).optional(),
  enabled: z.boolean().optional(),
});

/** Phone app: add or toggle an allowed app (the allow-list lives on the server and syncs to every phone of the business). */
export async function POST(req: Request) {
  const r = await requireDevice(req, "PHONE");
  if (!r.ok) return r.res;
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return json(400, { ok: false, error: "INVALID_BODY" });
  const { packageName, label, enabled } = parsed.data;
  const businessId = r.auth.business.id;
  const existing = await db.allowedApp.findUnique({ where: { businessId_packageName: { businessId, packageName } } });
  if (existing) {
    await db.allowedApp.update({ where: { id: existing.id }, data: { ...(label && { label }), ...(enabled !== undefined && { isEnabled: enabled }) } });
    await db.auditLog.create({ data: auditData({ action: "APP_UPDATED", businessId, entityType: "AllowedApp", entityId: existing.id, details: { packageName, enabled, via: "phone" }, ip: clientIp(req) }) });
  } else {
    const created = await db.allowedApp.create({ data: { businessId, packageName, label: label ?? packageName, isEnabled: enabled ?? true } });
    await db.auditLog.create({ data: auditData({ action: "APP_ALLOWED", businessId, entityType: "AllowedApp", entityId: created.id, details: { packageName, via: "phone" }, ip: clientIp(req) }) });
  }
  return json(200, { ok: true, allowedApps: await allowedAppsPayload(businessId) });
}
