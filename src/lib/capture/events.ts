import { z } from "zod";
import type { Device, NotificationEvent } from "@prisma/client";
import { db } from "@/lib/db";
import { auditData } from "@/lib/audit";
import { publish } from "@/lib/events";
import { parseWithTemplates } from "@/lib/parser/engine";
import { walletHex } from "@/lib/wallet-colors";
import { formatAmount } from "@/lib/format";

export const MAX_TEXT = 4000;
export const MAX_BATCH = 50;
/** The phone app's own package; its test notifications bypass the allow-list and are flagged. */
export const WASEL_PHONE_PACKAGE = "com.wasel.phone";

export const capturedEventSchema = z.object({
  eventId: z.string().trim().min(8).max(64),
  packageName: z.string().trim().min(3).max(200),
  appName: z.string().trim().max(120).default(""),
  title: z.string().max(500).nullable().optional(),
  text: z.string().min(1).max(MAX_TEXT),
  postedAt: z.string().datetime({ offset: true }),
  capturedAt: z.string().datetime({ offset: true }),
  attempt: z.number().int().min(1).max(1000).default(1),
  isTest: z.boolean().default(false),
  phoneError: z.string().max(500).nullable().optional(),
});
export type CapturedEvent = z.infer<typeof capturedEventSchema>;

export const ingestBodySchema = z.object({ events: z.array(capturedEventSchema).min(1).max(MAX_BATCH) });

export type IngestOutcome =
  | { eventId: string; status: "STORED"; id: string }
  | { eventId: string; status: "DUPLICATE"; id: string }
  | { eventId: string; status: "IGNORED_APP" }
  | { eventId: string; status: "INVALID"; reason: string };

/** Public shape sent to displays and the web panel. Never includes anything the phone did not send, plus optional extraction. */
export function toPublicEvent(e: NotificationEvent) {
  return {
    id: e.id,
    packageName: e.packageName,
    appName: e.appName,
    title: e.title,
    text: e.text,
    postedAt: e.postedAt.toISOString(),
    capturedAt: e.capturedAt.toISOString(),
    receivedAt: e.receivedAt.toISOString(),
    isTest: e.isTest,
    amount: e.amount,
    currency: e.currency,
    reference: e.reference,
    senderName: e.senderName,
    walletCode: e.walletCode,
    color: e.color,
  };
}
export type PublicEvent = ReturnType<typeof toPublicEvent>;

/**
 * Stores captured notifications from a PHONE device.
 *  - only packages on the business allow-list are stored (test events from the Wasel app itself are always accepted)
 *  - duplicates by (device, eventId) are reported, not re-stored
 *  - the original text is never modified; extraction (amount/reference/sender) is best-effort and informational
 */
export async function ingestEvents(device: Device, events: CapturedEvent[], ip?: string | null): Promise<IngestOutcome[]> {
  const allowed = await db.allowedApp.findMany({
    where: { businessId: device.businessId, isEnabled: true },
    include: { wallet: { include: { templates: { where: { isActive: true } } } } },
  });
  const byPackage = new Map(allowed.map((a) => [a.packageName.toLowerCase(), a]));

  const outcomes: IngestOutcome[] = [];
  const stored: NotificationEvent[] = [];

  for (const ev of events) {
    const pkg = ev.packageName.toLowerCase();
    const app = byPackage.get(pkg);
    const isTest = ev.isTest || pkg === WASEL_PHONE_PACKAGE;
    if (!app && !isTest) {
      outcomes.push({ eventId: ev.eventId, status: "IGNORED_APP" });
      continue;
    }

    const existing = await db.notificationEvent.findUnique({ where: { deviceId_eventId: { deviceId: device.id, eventId: ev.eventId } }, select: { id: true } });
    if (existing) {
      outcomes.push({ eventId: ev.eventId, status: "DUPLICATE", id: existing.id });
      continue;
    }

    // Optional extraction — only when the app is linked to a wallet with templates. Never touches `text`.
    let extracted: { amount?: number; currency?: string; reference?: string; senderName?: string } = {};
    if (app?.wallet && app.wallet.templates.length) {
      const r = parseWithTemplates([ev.title, ev.text].filter(Boolean).join("\n"), app.wallet.templates, new Date(ev.postedAt));
      if (r) extracted = { amount: r.data.amount, currency: r.data.currency, reference: r.data.reference, senderName: r.data.senderName };
    }

    try {
      const row = await db.notificationEvent.create({
        data: {
          businessId: device.businessId,
          deviceId: device.id,
          eventId: ev.eventId,
          packageName: ev.packageName,
          appName: ev.appName || app?.label || ev.packageName,
          title: ev.title ?? null,
          text: ev.text,
          postedAt: new Date(ev.postedAt),
          capturedAt: new Date(ev.capturedAt),
          attempt: ev.attempt,
          isTest,
          phoneError: ev.phoneError ?? null,
          amount: extracted.amount ?? null,
          currency: extracted.currency ?? null,
          reference: extracted.reference ?? null,
          senderName: extracted.senderName ?? null,
          walletCode: app?.wallet?.code ?? null,
          color: app?.color ?? (app?.wallet ? walletHex(app.wallet.code) : null),
        },
      });
      stored.push(row);
      outcomes.push({ eventId: ev.eventId, status: "STORED", id: row.id });
    } catch (err) {
      // Lost a race with a retry of the same event → treat as duplicate.
      const dup = await db.notificationEvent.findUnique({ where: { deviceId_eventId: { deviceId: device.id, eventId: ev.eventId } }, select: { id: true } });
      if (dup) outcomes.push({ eventId: ev.eventId, status: "DUPLICATE", id: dup.id });
      else outcomes.push({ eventId: ev.eventId, status: "INVALID", reason: err instanceof Error ? err.message.slice(0, 120) : "store failed" });
    }
  }

  if (stored.length) {
    // In-app notifications for the business's users (bell + toast), plus audit without the text itself.
    const users = await db.user.findMany({ where: { businessId: device.businessId, isActive: true }, select: { id: true } });
    for (const e of stored) {
      const headline = e.amount ? `${formatAmount(e.amount, e.currency ?? "YER")} — ${e.appName}` : `${e.appName}${e.title ? ": " + e.title : ""}`;
      const notifications: Record<string, string> = {};
      for (const u of users) {
        const n = await db.notification.create({
          data: { businessId: device.businessId, userId: u.id, title: `إشعار جديد: ${headline}`, body: e.text.slice(0, 140) },
        });
        notifications[u.id] = n.id;
      }
      await db.auditLog.create({
        data: auditData({
          action: "EVENT_RECEIVED",
          businessId: device.businessId,
          entityType: "NotificationEvent",
          entityId: e.id,
          details: { device: device.publicId, packageName: e.packageName, isTest: e.isTest, chars: e.text.length },
          ip,
        }),
      });
      publish({ type: "capture", businessId: device.businessId, event: toPublicEvent(e), notifications, createdAt: e.receivedAt.toISOString() });
    }
  }
  return outcomes;
}

/** Events a display has not acknowledged yet (or all recent ones), newest last so the screen can replay in order. */
export async function pendingForDisplay(display: Device, opts: { since?: Date | null; limit?: number; includeAcked?: boolean }) {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const rows = await db.notificationEvent.findMany({
    where: {
      businessId: display.businessId,
      ...(opts.since ? { receivedAt: { gt: opts.since } } : {}),
      ...(opts.includeAcked ? {} : { deliveries: { none: { deviceId: display.id, acknowledgedAt: { not: null } } } }),
    },
    orderBy: { receivedAt: "desc" },
    take: limit,
  });
  if (rows.length) {
    await db.$transaction(
      rows.map((r) =>
        db.notificationDelivery.upsert({
          where: { eventId_deviceId: { eventId: r.id, deviceId: display.id } },
          create: { eventId: r.id, deviceId: display.id },
          update: {},
        }),
      ),
    );
    await db.notificationEvent.updateMany({
      where: { id: { in: rows.map((r) => r.id) }, displayedAt: null },
      data: { displayedAt: new Date(), deliveryStatus: "DELIVERED" },
    });
  }
  return rows.reverse().map(toPublicEvent);
}

export async function acknowledge(display: Device, eventId: string): Promise<boolean> {
  const ev = await db.notificationEvent.findFirst({ where: { id: eventId, businessId: display.businessId }, select: { id: true } });
  if (!ev) return false;
  const now = new Date();
  await db.$transaction([
    db.notificationDelivery.upsert({
      where: { eventId_deviceId: { eventId: ev.id, deviceId: display.id } },
      create: { eventId: ev.id, deviceId: display.id, acknowledgedAt: now },
      update: { acknowledgedAt: now },
    }),
    db.notificationEvent.update({ where: { id: ev.id }, data: { acknowledgedAt: now, deliveryStatus: "ACKNOWLEDGED", displayedAt: undefined } }),
  ]);
  return true;
}

/** Deletes events older than the business retention window (0 = keep forever). */
export async function applyRetention(businessId: string): Promise<number> {
  const biz = await db.business.findUnique({ where: { id: businessId }, select: { retentionDays: true } });
  if (!biz || biz.retentionDays <= 0) return 0;
  const cutoff = new Date(Date.now() - biz.retentionDays * 86400e3);
  const r = await db.notificationEvent.deleteMany({ where: { businessId, receivedAt: { lt: cutoff } } });
  return r.count;
}
