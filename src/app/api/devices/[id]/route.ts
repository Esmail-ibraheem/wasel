import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { revokeDevice } from "@/lib/capture/devices";
import { json } from "@/lib/capture/http";

export const dynamic = "force-dynamic";

/** Signed-in user: revoke a phone or display (lost / stolen device). History is kept; the token dies immediately. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !user.businessId) return json(401, { ok: false, error: "LOGIN_REQUIRED" });
  if (!can(user.role, "phones.manage")) return json(403, { ok: false, error: "FORBIDDEN" });
  const { id } = await params;
  const device = await db.device.findFirst({ where: { businessId: user.businessId, OR: [{ publicId: id }, { id }] } });
  if (!device) return json(404, { ok: false, error: "NOT_FOUND" });
  await revokeDevice(device.id);
  await audit({ action: "DEVICE_REVOKED", businessId: user.businessId, userId: user.id, entityType: "Device", entityId: device.id, details: { publicId: device.publicId, kind: device.kind, name: device.name } });
  return json(200, { ok: true });
}
