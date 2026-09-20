import { db } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/auth/tokens";
import { auditData } from "@/lib/audit";
import { createDevice, countActiveDevices } from "./devices";
import { getBusinessAccess } from "@/lib/licensing/service";
import { openSecret, sealSecret } from "./crypto";

export const PAIRING_TTL_MS = 5 * 60 * 1000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCode(): string {
  const bytes = Buffer.from(randomToken(8), "hex");
  let out = "";
  for (let i = 0; i < 6; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/** Called by the display: returns a short code to show on screen and a secret it keeps to poll with. */
export async function startPairing(input: { displayName?: string; platform?: string }): Promise<{ code: string; secret: string; expiresAt: Date }> {
  const secret = "pair_" + randomToken(24);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    try {
      const row = await db.pairingCode.create({
        data: {
          code,
          secretHash: sha256Hex(secret),
          displayName: input.displayName?.trim().slice(0, 80) || null,
          platform: input.platform?.trim().slice(0, 40) || null,
          expiresAt: new Date(Date.now() + PAIRING_TTL_MS),
        },
      });
      return { code: row.code, secret, expiresAt: row.expiresAt };
    } catch {
      /* code collision — try again */
    }
  }
  throw new Error("could not allocate a pairing code");
}

export type PairingStatus =
  | { status: "PENDING"; expiresAt: Date }
  | { status: "EXPIRED" }
  | { status: "CLAIMED"; deviceToken: string; deviceId: string; businessName: string };

/**
 * Called by the display while it waits. When a user has claimed the code, the
 * device token is handed over exactly once and the code row is deleted.
 */
export async function pollPairing(code: string, secret: string): Promise<PairingStatus | null> {
  const row = await db.pairingCode.findUnique({
    where: { code: code.trim().toUpperCase() },
    include: { device: { select: { publicId: true } }, business: { select: { name: true } } },
  });
  if (!row || row.secretHash !== sha256Hex(secret)) return null;
  if (!row.claimedAt) {
    if (row.expiresAt < new Date()) return { status: "EXPIRED" };
    return { status: "PENDING", expiresAt: row.expiresAt };
  }
  const token = row.handoff ? openSecret(row.handoff) : null;
  if (!row.device || !row.business || !token) return { status: "EXPIRED" };
  // Consume atomically: only the first poller that deletes the row gets the token.
  const consumed = await db.pairingCode.deleteMany({ where: { id: row.id, handoff: row.handoff } });
  if (consumed.count === 0) return { status: "EXPIRED" };
  return { status: "CLAIMED", deviceToken: token, deviceId: row.device.publicId, businessName: row.business.name };
}

/** Called by a signed-in user (web panel or phone app) to bind the display showing `code` to their business. */
export async function claimPairing(input: { code: string; businessId: string; userId: string; name?: string; ip?: string | null }) {
  const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const row = await db.pairingCode.findUnique({ where: { code } });
  if (!row) return { error: "NOT_FOUND" as const };
  if (row.claimedAt) return { error: "ALREADY_CLAIMED" as const };
  if (row.expiresAt < new Date()) return { error: "EXPIRED" as const };

  const access = await getBusinessAccess(input.businessId);
  if (!access.ok) return { error: "BUSINESS_NOT_ACTIVE" as const, status: access.status };
  const maxDisplays = access.license?.maxDevices ?? 0;
  if ((await countActiveDevices(input.businessId, "DISPLAY")) >= maxDisplays) return { error: "DISPLAY_LIMIT_REACHED" as const, max: maxDisplays };

  const { device, token } = await createDevice({
    businessId: input.businessId,
    kind: "DISPLAY",
    name: input.name?.trim() || row.displayName || "شاشة",
    platform: row.platform,
    registeredById: input.userId,
    licenseId: access.license?.id ?? null,
    ip: input.ip ?? null,
  });
  // The token is sealed for the display's next poll (Device stores only its hash) and is released exactly once.
  await db.$transaction([
    db.pairingCode.update({ where: { id: row.id }, data: { claimedAt: new Date(), businessId: input.businessId, deviceId: device.id, handoff: sealSecret(token) } }),
    db.auditLog.create({
      data: auditData({ action: "DEVICE_REGISTERED", businessId: input.businessId, userId: input.userId, entityType: "Device", entityId: device.id, details: { publicId: device.publicId, kind: "DISPLAY", name: device.name, via: "pairing" }, ip: input.ip }),
    }),
  ]);
  return { ok: true as const, device };
}

/** Removes stale codes so the table never grows; called opportunistically. */
export async function sweepPairingCodes(): Promise<void> {
  await db.pairingCode.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 60 * 60 * 1000) } } }).catch(() => {});
}
