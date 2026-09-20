import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { claimPairing, pollPairing, startPairing, sweepPairingCodes } from "@/lib/capture/pairing";
import { clientIp, json, readJson, DISPLAY_COOKIE } from "@/lib/capture/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const startSchema = z.object({ action: z.literal("start"), displayName: z.string().trim().max(80).optional(), platform: z.string().trim().max(40).optional() });
const pollSchema = z.object({ action: z.literal("poll"), code: z.string().trim().min(4).max(12), secret: z.string().min(10).max(80), wantCookie: z.boolean().optional() });
const claimSchema = z.object({ action: z.literal("claim"), code: z.string().trim().min(4).max(12), name: z.string().trim().max(80).optional() });

/**
 * Display pairing (requirements section 11).
 *  start -> the display gets { code, secret, expiresAt } and shows the code / QR.
 *  poll  -> the display asks whether the code was claimed; on CLAIMED it receives its device token once.
 *  claim -> a signed-in user (web panel or phone app session) binds the code to their business.
 * Codes expire after 5 minutes, are single-use and are never written to logs.
 */
export async function POST(req: Request) {
  const ip = clientIp(req);
  const raw = await readJson(req);
  if (!raw || typeof raw !== "object") return json(400, { ok: false, error: "INVALID_JSON" });
  const action = (raw as { action?: string }).action;

  if (action === "start") {
    const limit = rateLimit(`pair-start:${ip ?? "anon"}`, 10, 10 * 60_000);
    if (!limit.ok) return json(429, { ok: false, error: "RATE_LIMITED" });
    const p = startSchema.safeParse(raw);
    if (!p.success) return json(400, { ok: false, error: "INVALID_BODY" });
    void sweepPairingCodes();
    const r = await startPairing(p.data);
    return json(200, { ok: true, code: r.code, secret: r.secret, expiresAt: r.expiresAt.toISOString() });
  }

  if (action === "poll") {
    const limit = rateLimit(`pair-poll:${ip ?? "anon"}`, 120, 60_000);
    if (!limit.ok) return json(429, { ok: false, error: "RATE_LIMITED" });
    const p = pollSchema.safeParse(raw);
    if (!p.success) return json(400, { ok: false, error: "INVALID_BODY" });
    const r = await pollPairing(p.data.code, p.data.secret);
    if (!r) return json(404, { ok: false, error: "NOT_FOUND" });
    const body: Record<string, unknown> = { ok: true, status: r.status };
    if (r.status === "PENDING") body.expiresAt = r.expiresAt.toISOString();
    if (r.status === "CLAIMED") {
      body.deviceId = r.deviceId;
      body.businessName = r.businessName;
      // Web display keeps the token in an httpOnly cookie; native clients receive it in the body.
      if (!p.data.wantCookie) body.deviceToken = r.deviceToken;
    }
    const res = json(200, body);
    if (r.status === "CLAIMED" && p.data.wantCookie) {
      res.headers.append(
        "Set-Cookie",
        `${DISPLAY_COOKIE}=${encodeURIComponent(r.deviceToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 365}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
      );
    }
    return res;
  }

  if (action === "claim") {
    const user = await getCurrentUser();
    if (!user || !user.businessId) return json(401, { ok: false, error: "LOGIN_REQUIRED" });
    if (!user.access.ok) return json(403, { ok: false, error: "BUSINESS_NOT_ACTIVE", status: user.access.status });
    if (!can(user.role, "phones.manage")) return json(403, { ok: false, error: "FORBIDDEN" });
    const p = claimSchema.safeParse(raw);
    if (!p.success) return json(400, { ok: false, error: "INVALID_BODY" });
    const r = await claimPairing({ code: p.data.code, businessId: user.businessId, userId: user.id, name: p.data.name, ip });
    if ("error" in r) return json(r.error === "NOT_FOUND" ? 404 : r.error === "DISPLAY_LIMIT_REACHED" ? 409 : 400, { ok: false, ...r });
    return json(200, { ok: true, deviceId: r.device.publicId, name: r.device.name });
  }

  if (action === "reset") {
    // Web display: forget the pairing cookie (the device itself is revoked from the panel).
    const res = json(200, { ok: true });
    res.headers.append("Set-Cookie", `${DISPLAY_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    return res;
  }

  return json(400, { ok: false, error: "UNKNOWN_ACTION" });
}
