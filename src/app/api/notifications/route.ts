import { pendingForDisplay } from "@/lib/capture/events";
import { requireDevice, json, deviceTokenFrom } from "@/lib/capture/http";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { toPublicEvent } from "@/lib/capture/events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Display (device token / cookie) or signed-in user: recent captured notifications.
 *   GET /api/notifications?since=<ISO>&limit=20&wait=25
 * For displays, `wait` long-polls up to N seconds for something new (native clients without SSE),
 * and every returned event is recorded as delivered to that display.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const since = url.searchParams.get("since");
  const sinceDate = since && !Number.isNaN(Date.parse(since)) ? new Date(since) : null;
  const limit = Number(url.searchParams.get("limit")) || 20;
  const wait = Math.min(Math.max(Number(url.searchParams.get("wait")) || 0, 0), 25);

  const hasDeviceToken = Boolean(deviceTokenFrom(req, true));
  const dev = await requireDevice(req, "DISPLAY", { allowCookie: true, allowInactive: true });
  if (!dev.ok && hasDeviceToken) return dev.res;
  if (dev.ok) {
    const { device, access, business } = dev.auth;
    const deadline = Date.now() + wait * 1000;
    let events = await pendingForDisplay(device, { since: sinceDate, limit });
    while (events.length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      events = await pendingForDisplay(device, { since: sinceDate, limit });
    }
    return json(200, { ok: true, access: { ok: access.ok, status: access.status }, business: { name: business.name }, serverTime: new Date().toISOString(), events });
  }

  const user = await getCurrentUser();
  if (!user || !user.businessId) return dev.res;
  if (!user.access.ok) return json(403, { ok: false, error: "BUSINESS_NOT_ACTIVE" });
  const rows = await db.notificationEvent.findMany({
    where: { businessId: user.businessId, ...(sinceDate ? { receivedAt: { gt: sinceDate } } : {}) },
    orderBy: { receivedAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  });
  return json(200, { ok: true, serverTime: new Date().toISOString(), events: rows.map(toPublicEvent) });
}
