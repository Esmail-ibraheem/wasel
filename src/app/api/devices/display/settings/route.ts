import { z } from "zod";
import { db } from "@/lib/db";
import { requireDevice, json, readJson } from "@/lib/capture/http";
import { DEFAULT_DISPLAY_SETTINGS, parseDisplaySettings } from "@/lib/capture/devices";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  mode: z.enum(["latest", "list"]).optional(),
  listSize: z.number().int().min(1).max(20).optional(),
  holdSeconds: z.number().int().min(0).max(3600).optional(),
  pinUntilAck: z.boolean().optional(),
  sound: z.boolean().optional(),
  volume: z.number().min(0).max(1).optional(),
  showOriginalText: z.boolean().optional(),
  nightMode: z.boolean().optional(),
});

/** Display: who am I, and my persisted display options. */
export async function GET(req: Request) {
  const r = await requireDevice(req, "DISPLAY", { allowCookie: true, allowInactive: true });
  if (!r.ok) return r.res;
  return json(200, {
    ok: true,
    access: { ok: r.auth.access.ok, status: r.auth.access.status },
    device: { id: r.auth.device.publicId, name: r.auth.device.name },
    business: { id: r.auth.business.publicId, name: r.auth.business.name },
    settings: parseDisplaySettings(r.auth.device.settings),
  });
}

export async function PUT(req: Request) {
  const r = await requireDevice(req, "DISPLAY", { allowCookie: true, allowInactive: true });
  if (!r.ok) return r.res;
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return json(400, { ok: false, error: "INVALID_BODY" });
  const merged = { ...DEFAULT_DISPLAY_SETTINGS, ...parseDisplaySettings(r.auth.device.settings), ...parsed.data };
  await db.device.update({ where: { id: r.auth.device.id }, data: { settings: JSON.stringify(merged) } });
  return json(200, { ok: true, settings: merged });
}
