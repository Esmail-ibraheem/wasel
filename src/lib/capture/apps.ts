import { db } from "@/lib/db";
import { walletHex } from "@/lib/wallet-colors";

/** Known Yemeni wallet apps — suggestions only; §7 of the requirements says to verify package names on the actual phone. */
export const KNOWN_WALLET_APPS: Array<{ packageName: string; label: string; walletCode: string }> = [
  { packageName: "com.ahd.jaib", label: "جيب", walletCode: "jaib" },
  { packageName: "com.ama.wecashmobileapp", label: "جوالي", walletCode: "jawali" },
  { packageName: "co.ysys.floosak", label: "فلوسك", walletCode: "floosak" },
  { packageName: "com.one.onecustomer", label: "ون كاش", walletCode: "onecash" },
  { packageName: "com.tamkeen.sms", label: "كاش", walletCode: "cash" },
];

export async function allowedAppsPayload(businessId: string) {
  const apps = await db.allowedApp.findMany({
    where: { businessId },
    orderBy: { createdAt: "asc" },
    include: { wallet: { select: { code: true, name: true } } },
  });
  return apps.map((a) => ({
    packageName: a.packageName,
    label: a.label,
    enabled: a.isEnabled,
    color: a.color ?? (a.wallet ? walletHex(a.wallet.code) : null),
    walletCode: a.wallet?.code ?? null,
  }));
}

/** Seeds the default allow-list for a newly activated business (idempotent). */
export async function seedDefaultAllowedApps(businessId: string): Promise<void> {
  const wallets = await db.wallet.findMany({ select: { id: true, code: true } });
  const byCode = new Map(wallets.map((w) => [w.code, w.id]));
  for (const app of KNOWN_WALLET_APPS) {
    await db.allowedApp.upsert({
      where: { businessId_packageName: { businessId, packageName: app.packageName } },
      create: { businessId, packageName: app.packageName, label: app.label, walletId: byCode.get(app.walletCode) ?? null, color: walletHex(app.walletCode) },
      update: {},
    });
  }
}
