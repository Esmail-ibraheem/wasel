import { ingestBodySchema, ingestEvents } from "@/lib/capture/events";
import { requireDevice, json, readJson, clientIp } from "@/lib/capture/http";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Phone → server. Batch of captured notifications (the phone's local queue).
 *
 *   POST /api/notifications/ingest
 *   X-Device-Token: wsp_…
 *   { "events": [ { eventId, packageName, appName, title, text, postedAt, capturedAt, attempt, isTest } ] }
 *   → { ok, results: [ { eventId, status: STORED|DUPLICATE|IGNORED_APP|INVALID } ] }
 *
 * Notification text is never written to server logs.
 */
export async function POST(req: Request) {
  const r = await requireDevice(req, "PHONE");
  if (!r.ok) return r.res;
  const limit = rateLimit(`ingest-events:${r.auth.device.id}`, 300, 60_000);
  if (!limit.ok) return json(429, { ok: false, error: "RATE_LIMITED", retryAfterSec: limit.retryAfterSec });

  const raw = await readJson(req);
  if (raw === undefined) return json(400, { ok: false, error: "INVALID_JSON" });
  const parsed = ingestBodySchema.safeParse(raw);
  if (!parsed.success) return json(400, { ok: false, error: "INVALID_BODY", issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) });

  const results = await ingestEvents(r.auth.device, parsed.data.events, clientIp(req));
  return json(200, { ok: true, results });
}
