import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatAmount, formatDateTime } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Field, Input, Pagination, PageHeader, Select } from "@/components/ui";
import { EventRow } from "@/components/event-row";

export const metadata: Metadata = { title: "الإشعارات الملتقطة" };
const PAGE_SIZE = 30;

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ q?: string; app?: string; device?: string; page?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where = {
    businessId: user.businessId,
    ...(sp.app ? { packageName: sp.app } : {}),
    ...(sp.device ? { deviceId: sp.device } : {}),
    ...(sp.q ? { OR: [{ text: { contains: sp.q } }, { title: { contains: sp.q } }, { reference: { contains: sp.q } }, { senderName: { contains: sp.q } }] } : {}),
  };
  const [total, rows, apps, phones] = await Promise.all([
    db.notificationEvent.count({ where }),
    db.notificationEvent.findMany({ where, orderBy: { receivedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { device: { select: { name: true } }, deliveries: { select: { acknowledgedAt: true } } } }),
    db.allowedApp.findMany({ where: { businessId: user.businessId }, select: { packageName: true, label: true } }),
    db.device.findMany({ where: { businessId: user.businessId, kind: "PHONE" }, select: { id: true, name: true } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (p: number) => `/app/events?${new URLSearchParams({ ...(sp.q && { q: sp.q }), ...(sp.app && { app: sp.app }), ...(sp.device && { device: sp.device }), page: String(p) })}`;

  return (
    <div>
      <PageHeader title="الإشعارات الملتقطة" description="كل إشعار التقطه هاتف المحل من تطبيقات المحافظ المسموحة، بنصه الأصلي كما وصل. المبلغ ورقم العملية يظهران فقط إن أمكن استخراجهما بثقة." />
      <Card className="mb-4 p-4">
        <form method="get" className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto]">
          <Field label="بحث في النص">
            <Input name="q" defaultValue={sp.q ?? ""} placeholder="مبلغ، اسم، رقم عملية…" />
          </Field>
          <Field label="التطبيق">
            <Select name="app" defaultValue={sp.app ?? ""}>
              <option value="">الكل</option>
              {apps.map((a) => (
                <option key={a.packageName} value={a.packageName}>
                  {a.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="الهاتف">
            <Select name="device" defaultValue={sp.device ?? ""}>
              <option value="">الكل</option>
              {phones.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end gap-2">
            <Button type="submit" variant="secondary">
              تصفية
            </Button>
            <span className="self-center text-xs text-muted tnum">{total}</span>
          </div>
        </form>
      </Card>
      <Card>
        {rows.length === 0 ? (
          <EmptyState title="لا إشعارات بعد" body="عند التقاط أول إشعار من هاتف المحل سيظهر هنا وعلى الشاشة فورًا." />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((e) => (
              <li key={e.id} className="px-5 py-4">
                <EventRow e={e} />
                <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-faint tnum">
                  <span>الهاتف: {e.device.name}</span>
                  <span>نُشر {formatDateTime(e.postedAt)}</span>
                  <span>وصل للخادم {formatDateTime(e.receivedAt)}</span>
                  {e.displayedAt && <span>عُرض {formatDateTime(e.displayedAt)}</span>}
                  <span>
                    {e.deliveries.some((d) => d.acknowledgedAt) ? <Badge tone="success">أُكِّد على الشاشة</Badge> : e.deliveries.length ? <Badge tone="info">وصل للشاشة</Badge> : <Badge tone="warning">لم يُعرض بعد</Badge>}
                  </span>
                  {e.attempt > 1 && <span>محاولة الإرسال #{e.attempt}</span>}
                  {e.amount !== null && <span>قراءة: {formatAmount(e.amount, e.currency ?? "YER")}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page} pages={pages} hrefFor={qs} />
      </Card>
    </div>
  );
}
