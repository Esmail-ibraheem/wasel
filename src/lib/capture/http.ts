import { authenticateDevice, type AuthedDevice, type DeviceKind } from "./devices";

export function clientIp(req: Request): string | null {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
}

export function json(status: number, data: Record<string, unknown>) {
  return Response.json(data, { status });
}

export const DISPLAY_COOKIE = "wasel_display";

/** Device token from `X-Device-Token`, `Authorization: Bearer`, or (displays only) the pairing cookie. */
export function deviceTokenFrom(req: Request, allowCookie = false): string | null {
  const h = req.headers.get("x-device-token")?.trim();
  if (h) return h;
  const auth = req.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  if (allowCookie) {
    for (const part of (req.headers.get("cookie") ?? "").split(";")) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      if (part.slice(0, eq).trim() === DISPLAY_COOKIE) {
        const value = part.slice(eq + 1).trim();
        return value ? decodeURIComponent(value) : null;
      }
    }
  }
  return null;
}

/**
 * Authenticates a device request. Returns either the device or a ready-made error response.
 * Access (business/license) is enforced here for everything except `allowInactive` callers.
 */
export async function requireDevice(
  req: Request,
  kind: DeviceKind,
  opts: { allowCookie?: boolean; allowInactive?: boolean } = {},
): Promise<{ ok: true; auth: AuthedDevice } | { ok: false; res: Response }> {
  const token = deviceTokenFrom(req, opts.allowCookie);
  if (!token) return { ok: false, res: json(401, { ok: false, error: "MISSING_DEVICE_TOKEN" }) };
  const auth = await authenticateDevice(token, kind, clientIp(req));
  if (!auth) return { ok: false, res: json(401, { ok: false, error: "INVALID_DEVICE_TOKEN" }) };
  if (!auth.access.ok && !opts.allowInactive) {
    return { ok: false, res: json(403, { ok: false, error: "BUSINESS_NOT_ACTIVE", status: auth.access.status }) };
  }
  return { ok: true, auth };
}

export async function readJson(req: Request): Promise<unknown | undefined> {
  try {
    const text = await req.text();
    return text ? JSON.parse(text) : {};
  } catch {
    return undefined;
  }
}
