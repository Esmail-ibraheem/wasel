import type { Metadata } from "next";
import { headers } from "next/headers";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { getBusinessAccess } from "@/lib/licensing/service";
import { Badge, Card, CardHeader, EmptyState, Mono, PageHeader, Table, Td, Th } from "@/components/ui";
import { InlineAction } from "@/components/form";
import { ClaimDisplayForm, RenameForm } from "./forms";
import { revokeDeviceAction } from "./actions";

export const metadata: Metadata = { title: "الأجهزة" };

export default async function DevicesPage({ searchParams }: { searchParams: Promise<{ pair?: string }> }) {
  const user = await requirePermission("phones.manage");
  const sp = await searchParams;
  const [devices, access, events] = await Promise.all([
    db.device.findMany({ where: { businessId: user.businessId, kind: { in: ["PHONE", "DISPLAY"] } }, orderBy: [{ kind: "desc" }, { createdAt: "asc" }] }),
    getBusinessAccess(user.businessId),
    db.notificationEvent.groupBy({ by: ["deviceId"], where: { businessId: user.businessId }, _count: { _all: true } }),
  ]);
  const counts = new Map(events.map((e) => [e.deviceId, e._count._all]));
  const phones = devices.filter((d) => d.kind === "PHONE");
  const displays = devices.filter((d) => d.kind === "DISPLAY");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const base = `${proto}://${host}`;
  const online = (d: { lastSeenAt: Date | null }) => d.lastSeenAt && Date.now() - d.lastSeenAt.getTime() < 3 * 60 * 1000;

  return (
    <div className="space-y-6">
      <PageHeader
        title="الأجهزة"
        description={`الهواتف التي تلتقط الإشعارات والشاشات التي تعرضها. الترخيص يسمح بـ ${access.license?.maxPhones ?? 0} هاتف و${access.license?.maxDevices ?? 0} شاشة.`}
      />

      <Card>
        <CardHeader title="إضافة شاشة" subtitle={`افتح ${base}/display على الشاشة (أو تطبيق واصل شاشة)، ثم أدخل الرمز الظاهر هنا. الرمز صالح 5 دقائق ولمرة واحدة.`} />
        <div className="p-5">
          <ClaimDisplayForm initialCode={sp.pair} />
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={`الهواتف (${phones.filter((p) => p.status === "ACTIVE").length})`} subtitle="تُسجَّل من تطبيق واصل على الهاتف بحساب مدير أو مالك" />
          {phones.length === 0 ? (
            <EmptyState title="لا هواتف بعد" body="ثبّت تطبيق واصل على هاتف المحل وسجّل الدخول بحسابك من داخل التطبيق." />
          ) : (
            <DeviceRows devices={phones} counts={counts} online={online} />
          )}
        </Card>
        <Card>
          <CardHeader title={`الشاشات (${displays.filter((p) => p.status === "ACTIVE").length})`} subtitle="Android TV أو كمبيوتر Windows متصل بشاشة" />
          {displays.length === 0 ? <EmptyState title="لا شاشات بعد" body="اربط أول شاشة بالرمز أعلاه." /> : <DeviceRows devices={displays} counts={counts} online={online} />}
        </Card>
      </div>

      <Card>
        <CardHeader title="تثبيت واصل على الأجهزة" />
        <div className="grid gap-4 p-5 text-sm leading-relaxed md:grid-cols-3">
          <div>
            <div className="mb-1 font-semibold">هاتف Android (يلتقط الإشعارات)</div>
            <ol className="list-decimal space-y-1 ps-5 text-muted">
              <li>ثبّت تطبيق «واصل» (APK من مالك النظام).</li>
              <li>امنحه صلاحية الوصول إلى الإشعارات من الإعدادات كما يرشدك التطبيق.</li>
              <li>اختر تطبيقات المحافظ ثم سجّل الدخول بحساب مدير أو مالك. عنوان الخادم: <Mono>{base}</Mono></li>
              <li>اضغط «إرسال إشعار تجريبي» وتأكد من ظهوره على الشاشة.</li>
            </ol>
          </div>
          <div>
            <div className="mb-1 font-semibold">Android TV Box</div>
            <ol className="list-decimal space-y-1 ps-5 text-muted">
              <li>ثبّت تطبيق «واصل شاشة» (APK) أو افتح المتصفح على <Mono>{base}/display</Mono>.</li>
              <li>أدخل رمز الاقتران هنا.</li>
              <li>يبدأ التطبيق تلقائيًا عند تشغيل الجهاز ويعيد الاتصال بنفسه.</li>
            </ol>
          </div>
          <div>
            <div className="mb-1 font-semibold">كمبيوتر Windows</div>
            <ol className="list-decimal space-y-1 ps-5 text-muted">
              <li>شغّل <Mono>wasel-display.bat</Mono> (يفتح Edge بملء الشاشة على صفحة العرض) أو افتح <Mono>{base}/display</Mono>.</li>
              <li>أدخل رمز الاقتران هنا.</li>
              <li>أضف الاختصار إلى مجلد بدء التشغيل ليعمل تلقائيًا.</li>
            </ol>
          </div>
        </div>
      </Card>
    </div>
  );
}

function DeviceRows({ devices, counts, online }: { devices: { id: string; publicId: string; name: string; kind: string; platform: string | null; appVersion: string | null; status: string; lastSeenAt: Date | null; createdAt: Date }[]; counts: Map<string, number>; online: (d: { lastSeenAt: Date | null }) => boolean | null }) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>الاسم</Th>
          <Th>الحالة</Th>
          <Th>آخر اتصال</Th>
          <Th />
        </tr>
      </thead>
      <tbody>
        {devices.map((d) => (
          <tr key={d.id} className={d.status === "ACTIVE" ? "" : "opacity-60"}>
            <Td>
              {d.status === "ACTIVE" ? <RenameForm id={d.id} name={d.name} /> : <span className="font-medium">{d.name}</span>}
              <div className="mt-1 text-xs text-muted">
                <Mono>{d.publicId}</Mono>
                {d.platform && <span className="ms-2">{d.platform}</span>}
                {d.appVersion && <span className="ms-2">v{d.appVersion}</span>}
                {d.kind === "PHONE" && <span className="ms-2 tnum">{counts.get(d.id) ?? 0} إشعار</span>}
              </div>
            </Td>
            <Td>
              {d.status !== "ACTIVE" ? <Badge tone="neutral">ملغى</Badge> : online(d) ? <Badge tone="success">متصل</Badge> : <Badge tone="warning">غير متصل</Badge>}
            </Td>
            <Td className="tnum text-xs text-muted">{d.lastSeenAt ? formatDateTime(d.lastSeenAt) : "—"}</Td>
            <Td>
              {d.status === "ACTIVE" && (
                <InlineAction action={revokeDeviceAction} hidden={{ id: d.id }} variant="ghost" confirm={`إلغاء «${d.name}»؟ سيتوقف فورًا ولن يستطيع الاتصال مجددًا (مناسب للجهاز المفقود).`}>
                  <span className="text-crimson">إلغاء</span>
                </InlineAction>
              )}
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
