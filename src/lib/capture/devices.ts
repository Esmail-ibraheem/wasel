import type { Business, Device, License } from "@prisma/client";
import { db } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/auth/tokens";
import { evaluateAccess, type AccessResult } from "@/lib/licensing/access";
import { devicePublicId } from "@/lib/licensing/ids";

export type DeviceKind = "PHONE" | "DISPLAY";

export interface AuthedDevice {
  device: Device;
  business: Business & { licenses: License[] };
  access: AccessResult<License>;
}

export function newDeviceToken(kind: DeviceKind): { token: string; hash: string } {
  const token = (kind === "PHONE" ? "wsp_" : "wsd_") + randomToken(24);
  return { token, hash: sha256Hex(token) };
}

/** Resolves a device token. Returns null for unknown/blocked tokens; access reflects the business + license state. */
export async function authenticateDevice(token: string | null | undefined, kind?: DeviceKind, ip?: string | null): Promise<AuthedDevice | null> {
  if (!token) return null;
  const device = await db.device.findUnique({
    where: { tokenHash: sha256Hex(token) },
    include: { business: { include: { licenses: true } } },
  });
  if (!device || device.status === "BLOCKED") return null;
  if (kind && device.kind !== kind) return null;
  const access = evaluateAccess(device.business, device.business.licenses);
  // Fire-and-forget presence update; never block the request on it.
  void db.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date(), ...(ip && { lastIp: ip }) } }).catch(() => {});
  return { device, business: device.business, access };
}

export interface CreateDeviceInput {
  businessId: string;
  kind: DeviceKind;
  name: string;
  platform?: string | null;
  appVersion?: string | null;
  fingerprint?: string | null;
  registeredById?: string | null;
  licenseId?: string | null;
  ip?: string | null;
}

export async function createDevice(input: CreateDeviceInput): Promise<{ device: Device; token: string }> {
  const { token, hash } = newDeviceToken(input.kind);
  const device = await db.device.create({
    data: {
      publicId: devicePublicId(),
      businessId: input.businessId,
      kind: input.kind,
      name: input.name.trim().slice(0, 80) || (input.kind === "PHONE" ? "هاتف" : "شاشة"),
      platform: input.platform ?? null,
      appVersion: input.appVersion ?? null,
      fingerprint: input.fingerprint ?? null,
      tokenHash: hash,
      registeredById: input.registeredById ?? null,
      licenseId: input.licenseId ?? null,
      lastSeenAt: new Date(),
      lastIp: input.ip ?? null,
    },
  });
  return { device, token };
}

/** Revoke = block + burn the token. History (events, deliveries) is kept. */
export async function revokeDevice(id: string): Promise<Device> {
  return db.device.update({ where: { id }, data: { status: "BLOCKED", tokenHash: "revoked:" + randomToken(16) } });
}

export async function countActiveDevices(businessId: string, kind: DeviceKind): Promise<number> {
  return db.device.count({ where: { businessId, kind, status: "ACTIVE" } });
}

/** Display options persisted per DISPLAY device (JSON in Device.settings). */
export interface DisplaySettings {
  mode: "latest" | "list";
  listSize: number;
  holdSeconds: number;
  pinUntilAck: boolean;
  sound: boolean;
  volume: number;
  showOriginalText: boolean;
  nightMode: boolean;
}

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  mode: "list",
  listSize: 5,
  holdSeconds: 0,
  pinUntilAck: false,
  sound: true,
  volume: 0.7,
  showOriginalText: true,
  nightMode: false,
};

export function parseDisplaySettings(json: string | null | undefined): DisplaySettings {
  if (!json) return DEFAULT_DISPLAY_SETTINGS;
  try {
    const v = JSON.parse(json) as Partial<DisplaySettings>;
    return { ...DEFAULT_DISPLAY_SETTINGS, ...v };
  } catch {
    return DEFAULT_DISPLAY_SETTINGS;
  }
}
