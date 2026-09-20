import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { KNOWN_WALLET_APPS } from "@/lib/capture/apps";
import { walletHex } from "@/lib/wallet-colors";
import { Badge, Card, CardHeader, EmptyState, Mono, PageHeader } from "@/components/ui";
import { InlineAction } from "@/components/form";
import { AddAppForm } from "./forms";
import { removeAllowedApp, toggleAllowedApp } from "../devices/actions";

export const metadata: Metadata = { title: "التطبيقات المسموحة" };

export default async function AllowedAppsPage() {
  const user = await requirePermission("wallets.manage");
  const [apps, wallets, counts] = await Promise.all([
    db.allowedApp.findMany({ where: { businessId: user.businessId }, orderBy: { createdAt: "asc" }, include: { wallet: { select: { code: true, name: true } } } }),
    db.wallet.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true } }),
    db.notificationEvent.groupBy({ by: ["packageName"], where: { businessId: user.businessId }, _count: { _all: true } }),
  ]);
  const countBy = new Map(counts.map((c) => [c.packageName.toLowerCase(), c._count._all]));
  const present = new Set(apps.map((a) => a.packageName));
  const suggestions = KNOWN_WALLET_APPS.filter((k) => !present.has(k.packageName));

  return (
    <div className="space-y-6">
      <PageHeader
        title="التطبيقات المسموحة"
        description="يلتقط الهاتف إشعارات هذه التطبيقات فقط، ويتعرف عليها باسم الحزمة (package name) لا بالاسم الظاهر. أي إشعار من تطبيق غير مذكور يُتجاهل على الهاتف ولا يُرسل إلى الخادم."
      />

      <Card>
        <CardHeader title="القائمة الحالية" subtitle="التعديل هنا يصل إلى كل هواتف المنشأة عند المزامنة التالية" />
        {apps.length === 0 ? (
          <EmptyState title="لا تطبيقات بعد" body="أضف تطبيقات المحافظ المثبتة على هاتف المحل." />
        ) : (
          <ul className="divide-y divide-line">
            {apps.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="inline-block size-4 rounded-full" style={{ background: a.color ?? (a.wallet ? walletHex(a.wallet.code) : "#c4ccd4") }} />
                <span className="font-medium">{a.label}</span>
                <Mono className="text-xs text-muted">{a.packageName}</Mono>
                {a.wallet && <Badge tone="info">قراءة المبلغ: {a.wallet.name}</Badge>}
                {a.isEnabled ? <Badge tone="success">مفعّل</Badge> : <Badge tone="neutral">معطّل</Badge>}
                <span className="text-xs text-muted tnum">{countBy.get(a.packageName.toLowerCase()) ?? 0} إشعار</span>
                <span className="ms-auto flex gap-1">
                  <InlineAction action={toggleAllowedApp} hidden={{ id: a.id, enable: a.isEnabled ? "0" : "1" }} variant="ghost">
                    {a.isEnabled ? "تعطيل" : "تفعيل"}
                  </InlineAction>
                  <InlineAction action={removeAllowedApp} hidden={{ id: a.id }} variant="ghost" confirm={`حذف ${a.label} من القائمة؟`}>
                    <span className="text-crimson">حذف</span>
                  </InlineAction>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="إضافة تطبيق" subtitle="اسم الحزمة يظهر في تطبيق واصل على الهاتف (قائمة التطبيقات المثبتة) أو في رابط Google Play بعد id=" />
        <div className="p-5">
          <AddAppForm wallets={wallets} suggestions={suggestions} />
        </div>
      </Card>
    </div>
  );
}
