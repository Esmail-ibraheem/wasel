import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { json } from "@/lib/capture/http";

export const dynamic = "force-dynamic";

/** Signed-in user: phones and displays of the business. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.businessId) return json(401, { ok: false, error: "LOGIN_REQUIRED" });
  if (!can(user.role, "phones.manage")) return json(403, { ok: false, error: "FORBIDDEN" });
  const devices = await db.device.findMany({
    where: { businessId: user.businessId, kind: { in: ["PHONE", "DISPLAY"] } },
    orderBy: [{ kind: "asc" }, { createdAt: "asc" }],
    select: { publicId: true, kind: true, name: true, platform: true, appVersion: true, status: true, lastSeenAt: true, createdAt: true },
  });
  return json(200, { ok: true, devices: devices.map(({ publicId, ...d }) => ({ id: publicId, ...d })) });
}
