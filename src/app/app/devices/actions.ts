"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { claimPairing } from "@/lib/capture/pairing";
import { revokeDevice } from "@/lib/capture/devices";
import { walletHex } from "@/lib/wallet-colors";
import type { ActionState } from "@/components/form";

async function ip() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

/** "إضافة شاشة": the user types the code shown on the display. */
export async function claimDisplay(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("phones.manage");
  const code = String(formData.get("code") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  if (code.replace(/[^A-Za-z0-9]/g, "").length < 4) return { ok: false, errors: { code: "أدخل الرمز الظاهر على الشاشة." } };
  const r = await claimPairing({ code, businessId: user.businessId, userId: user.id, name: name || undefined, ip: await ip() });
  if ("error" in r) {
    const msg: Record<string, string> = {
      NOT_FOUND: "الرمز غير صحيح. تأكد من الأحرف كما تظهر على الشاشة.",
      ALREADY_CLAIMED: "هذا الرمز استُخدم مسبقًا. اطلب رمزًا جديدًا من الشاشة.",
      EXPIRED: "انتهت صلاحية الرمز (5 دقائق). أعد فتح شاشة الإضافة للحصول على رمز جديد.",
      BUSINESS_NOT_ACTIVE: "حساب المنشأة غير فعّال.",
      DISPLAY_LIMIT_REACHED: `ترخيصك يسمح بـ ${"max" in r ? r.max : 0} شاشة. ألغِ شاشة قديمة أو تواصل مع مالك النظام.`,
    };
    return { ok: false, message: msg[String(r.error)] ?? "تعذّر ربط الشاشة." };
  }
  revalidatePath("/app/devices");
  return { ok: true, message: `تم ربط الشاشة «${r.device.name}». ستظهر عليها الإشعارات خلال ثوانٍ.` };
}

export async function renameDevice(formData: FormData): Promise<void> {
  const user = await requirePermission("phones.manage");
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  if (!name) return;
  const d = await db.device.findFirst({ where: { id, businessId: user.businessId } });
  if (!d) return;
  await db.device.update({ where: { id }, data: { name } });
  revalidatePath("/app/devices");
}

export async function revokeDeviceAction(formData: FormData): Promise<void> {
  const user = await requirePermission("phones.manage");
  const id = String(formData.get("id") ?? "");
  const d = await db.device.findFirst({ where: { id, businessId: user.businessId } });
  if (!d) return;
  await revokeDevice(d.id);
  await audit({ action: "DEVICE_REVOKED", businessId: user.businessId, userId: user.id, entityType: "Device", entityId: d.id, details: { publicId: d.publicId, kind: d.kind, name: d.name } });
  revalidatePath("/app/devices");
}

/* ---------- allowed apps ---------- */

const appSchema = z.object({
  packageName: z.string().trim().min(3, "اسم الحزمة قصير").max(200).regex(/^[a-zA-Z0-9_.]+$/, "اسم الحزمة يحتوي أحرفًا غير مسموحة"),
  label: z.string().trim().min(1, "أدخل اسم التطبيق").max(80),
  walletId: z.string().optional().or(z.literal("")),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "لون غير صالح").optional().or(z.literal("")),
});

export async function addAllowedApp(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("wallets.manage");
  const parsed = appSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, errors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const wallet = parsed.data.walletId ? await db.wallet.findUnique({ where: { id: parsed.data.walletId } }) : null;
  const existing = await db.allowedApp.findUnique({ where: { businessId_packageName: { businessId: user.businessId, packageName: parsed.data.packageName } } });
  if (existing) return { ok: false, errors: { packageName: "هذا التطبيق مضاف مسبقًا." } };
  const app = await db.allowedApp.create({
    data: {
      businessId: user.businessId,
      packageName: parsed.data.packageName,
      label: parsed.data.label,
      walletId: wallet?.id ?? null,
      color: parsed.data.color || (wallet ? walletHex(wallet.code) : null),
    },
  });
  await audit({ action: "APP_ALLOWED", businessId: user.businessId, userId: user.id, entityType: "AllowedApp", entityId: app.id, details: { packageName: app.packageName, label: app.label } });
  revalidatePath("/app/apps");
  return { ok: true, message: `تمت إضافة ${app.label}. ستبدأ الهواتف بالتقاط إشعاراته خلال دقيقة.` };
}

export async function toggleAllowedApp(formData: FormData): Promise<void> {
  const user = await requirePermission("wallets.manage");
  const id = String(formData.get("id") ?? "");
  const enable = formData.get("enable") === "1";
  const app = await db.allowedApp.findFirst({ where: { id, businessId: user.businessId } });
  if (!app) return;
  await db.allowedApp.update({ where: { id }, data: { isEnabled: enable } });
  await audit({ action: "APP_UPDATED", businessId: user.businessId, userId: user.id, entityType: "AllowedApp", entityId: id, details: { packageName: app.packageName, enabled: enable } });
  revalidatePath("/app/apps");
}

export async function removeAllowedApp(formData: FormData): Promise<void> {
  const user = await requirePermission("wallets.manage");
  const id = String(formData.get("id") ?? "");
  const app = await db.allowedApp.findFirst({ where: { id, businessId: user.businessId } });
  if (!app) return;
  await db.allowedApp.delete({ where: { id } });
  await audit({ action: "APP_REMOVED", businessId: user.businessId, userId: user.id, entityType: "AllowedApp", entityId: id, details: { packageName: app.packageName } });
  revalidatePath("/app/apps");
}

export async function updateRetention(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("settings.manage");
  const days = z.coerce.number().int().min(0).max(3650).safeParse(formData.get("retentionDays"));
  if (!days.success) return { ok: false, errors: { retentionDays: "أدخل عددًا بين 0 و3650" } };
  await db.business.update({ where: { id: user.businessId }, data: { retentionDays: days.data } });
  await audit({ action: "SETTINGS_UPDATED", businessId: user.businessId, userId: user.id, details: { retentionDays: days.data } });
  revalidatePath("/app/settings");
  return { ok: true, message: days.data === 0 ? "سيُحتفظ بالإشعارات بلا حد زمني." : `ستُحذف الإشعارات الأقدم من ${days.data} يومًا تلقائيًا.` };
}
