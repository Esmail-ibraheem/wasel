import { subscribe } from "@/lib/events";
import { pendingForDisplay } from "@/lib/capture/events";
import { authenticateDevice } from "@/lib/capture/devices";
import { db } from "@/lib/db";
import { deviceTokenFrom, clientIp } from "@/lib/capture/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const STREAM_LIFETIME_MS = SERVERLESS ? 50_000 : 6 * 60 * 60 * 1000;
const POLL_MS = 3_000;

/**
 * Display realtime stream (SSE). Auth via the pairing cookie (web display) or X-Device-Token.
 * On connect it replays everything this display has not acknowledged, then pushes new events
 * (in-process bus for instant delivery + DB polling so it works across serverless instances).
 * Every delivered event is recorded per display; the display acknowledges via POST /api/notifications/{id}/acknowledge.
 */
export async function GET(req: Request) {
  const auth = await authenticateDevice(deviceTokenFrom(req, true), "DISPLAY", clientIp(req));
  if (!auth) return new Response("unauthorized", { status: 401 });
  const { device, business } = auth;

  const encoder = new TextEncoder();
  let closed = false;
  let unsubscribe: (() => void) | undefined;
  let poller: ReturnType<typeof setInterval> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let lifetime: ReturnType<typeof setTimeout> | undefined;
  const sent = new Set<string>();
  let cursor = new Date();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(s));
        } catch {
          closed = true;
        }
      };
      const send = (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      const cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe?.();
        if (poller) clearInterval(poller);
        if (heartbeat) clearInterval(heartbeat);
        if (lifetime) clearTimeout(lifetime);
        try {
          controller.close();
        } catch {
          /* closed */
        }
      };

      write("retry: 2000\n\n");
      send("ready", { device: device.publicId, name: device.name, business: business.name, access: auth.access.status, serverTime: new Date().toISOString() });

      // Replay what this display never acknowledged (it was off / offline).
      try {
        const backlog = await pendingForDisplay(device, { limit: 20 });
        for (const e of backlog) {
          sent.add(e.id);
          send("notification", { ...e, replay: true });
        }
      } catch {
        /* keep the stream open; polling will retry */
      }

      const deliverNew = async () => {
        const rows = await pendingForDisplay(device, { since: new Date(cursor.getTime() - 1000), limit: 50 });
        for (const e of rows) {
          if (sent.has(e.id)) continue;
          sent.add(e.id);
          const at = new Date(e.receivedAt);
          if (at > cursor) cursor = at;
          send("notification", e);
        }
      };

      unsubscribe = subscribe(business.id, (e) => {
        if (e.type === "capture") void deliverNew().catch(() => {});
      });

      let polling = false;
      poller = setInterval(async () => {
        if (polling || closed) return;
        polling = true;
        try {
          await deliverNew();
          // Reflect revocation without waiting for a reconnect.
          const fresh = await db.device.findUnique({ where: { id: device.id }, select: { status: true } });
          if (!fresh || fresh.status !== "ACTIVE") {
            send("revoked", { at: new Date().toISOString() });
            cleanup();
          }
        } catch {
          /* transient */
        } finally {
          polling = false;
        }
      }, POLL_MS);
      heartbeat = setInterval(() => write(": ping\n\n"), 25_000);
      lifetime = setTimeout(cleanup, STREAM_LIFETIME_MS);
      req.signal.addEventListener("abort", cleanup);
    },
    cancel() {
      closed = true;
      unsubscribe?.();
      if (poller) clearInterval(poller);
      if (heartbeat) clearInterval(heartbeat);
      if (lifetime) clearTimeout(lifetime);
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
