import { requireDevice, json } from "@/lib/capture/http";
import { allowedAppsPayload } from "@/lib/capture/apps";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Phone app sync: allow-list + business + access state. Called on startup and periodically. */
export async function GET(req: Request) {
  const r = await requireDevice(req, "PHONE", { allowInactive: true });
  if (!r.ok) return r.res;
  const { device, business, access } = r.auth;
  const pendingDisplays = await db.device.count({ where: { businessId: business.id, kind: "DISPLAY", status: "ACTIVE" } });
  return json(200, {
    ok: true,
    access: { ok: access.ok, status: access.status },
    business: { id: business.publicId, name: business.name },
    device: { id: device.publicId, name: device.name },
    displays: pendingDisplays,
    allowedApps: await allowedAppsPayload(business.id),
    limits: { maxTextChars: 4000, maxBatch: 50 },
  });
}
