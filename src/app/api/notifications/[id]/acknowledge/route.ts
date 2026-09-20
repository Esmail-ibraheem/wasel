import { acknowledge } from "@/lib/capture/events";
import { requireDevice, json } from "@/lib/capture/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Display → server: the card was shown (and, if pinned, dismissed). Prevents replays on reconnect. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const r = await requireDevice(req, "DISPLAY", { allowCookie: true, allowInactive: true });
  if (!r.ok) return r.res;
  const { id } = await params;
  const ok = await acknowledge(r.auth.device, id);
  return json(ok ? 200 : 404, { ok });
}
