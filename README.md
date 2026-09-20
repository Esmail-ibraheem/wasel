# نظام واصل (Wasel)

نظام يعرض إشعارات تطبيقات المحافظ الإلكترونية (جيب، جوالي، فلوسك…) على شاشة بعيدة عن الهاتف الذي يستقبلها — وفق وثيقة المتطلبات v1.0.

```
تطبيق المحفظة على هاتف Android
        ↓ إشعار
تطبيق «واصل» على الهاتف (NotificationListenerService، حفظ محلي، طابور إرسال)
        ↓ HTTPS
الخادم المركزي (Next.js + Postgres): حسابات، تفعيل وترخيص، أجهزة، إشعارات، بث
        ↓ SSE / long-poll
«واصل شاشة» على Android TV أو Windows (بملء الشاشة، RTL، صوت، وضع ليلي)
```

**لا يقرأ SMS، لا Sender ID، لا دخول إلى المحافظ، لا عمليات مالية.** يُعرض النص الأصلي كما وصل؛ المبلغ ورقم العملية يُستخرجان اختياريًا فقط إن أمكن بثقة ولا يُعدّان تحققًا ماليًا.

| المكوّن | المسار | التوثيق |
|---|---|---|
| الخادم ولوحة التحكم (Next.js 15) | `src/` | `docs/SERVER-SETUP.md`, `docs/API.md` |
| تطبيق الهاتف (Kotlin, Android 8+) | `apps/phone/` | `docs/PHONE-INSTALL.md` |
| شاشة Android TV (WebView kiosk) | `apps/display-tv/` | `docs/DISPLAY-INSTALL.md` |
| شاشة Windows (Edge kiosk) | `apps/display-windows/` | `docs/DISPLAY-INSTALL.md` |
| صفحة العرض (تستخدمها الشاشتان) | `src/app/display/` | — |
| قائمة الاختبار وحالات الفشل | — | `docs/TESTING-CHECKLIST.md` |
| ملفات APK للاختبار | `dist/` | موقّعة بمفتاح debug |

**Stack:** Next.js 15 (App Router, TypeScript) · Tailwind v4 · Prisma 6 (SQLite محليًا / Postgres إنتاجًا) · Zod · Vitest · SSE · Kotlin + Jetpack Compose + Room + WorkManager.

## التشغيل

```bash
pnpm install          # يولّد Prisma client تلقائيًا
pnpm db:push          # ينشئ قاعدة البيانات dev.db
pnpm db:seed          # المحافظ + منشأة تجريبية + حسابات
pnpm dev              # http://localhost:3000
```

الأوامر الأخرى: `pnpm test` (Vitest) · `pnpm build` / `pnpm start` (إنتاج) · `pnpm db:reset` (يمسح ويعيد البذر — يطلب الموافقة).

## الحسابات التجريبية

| الحساب | كلمة المرور | الدور |
|---|---|---|
| `owner` | `Owner@12345` | مالك المنشأة (كل الصلاحيات) |
| `manager` | `Manager@12345` | مدير |
| `accountant` | `Accountant@12345` | محاسب (تأكيد/رفض/تصدير + الرسائل الأصلية) |
| `employee` | `Employee@12345` | موظف (عرض ومراجعة فقط) |
| `admin` | `Admin@12345` | مشرف المنصة (`/admin`: المنشآت، المحافظ والأنماط) |

مفتاح الرقم التجريبي الموثّق `967777123456`:
`wsl_demo_0123456789abcdef0123456789abcdef01234567`

## المسار الرئيسي: التقاط الإشعارات

1. **الهاتف**: يسجّل بحساب مالك/مدير (`POST /api/devices/phone/register`) ويحصل على رمز جهاز. يلتقط إشعارات التطبيقات المسموحة (حسب `packageName`)، يحفظها محليًا بحالات `captured → pending_upload → uploaded / upload_failed`، ويرسلها دفعات إلى `POST /api/notifications/ingest` مع `eventId` فريد لمنع التكرار. يعيد الإرسال تلقائيًا عند عودة الإنترنت وبعد إعادة التشغيل.
2. **الخادم**: يتحقق من الجهاز والحساب والترخيص، يتجاهل أي تطبيق غير مسموح (لا يُحفظ نصه)، يحفظ النص الأصلي مع الأوقات (نشر/التقاط/وصول/عرض)، ويبث إلى شاشات المنشأة فقط.
3. **الشاشة**: تُقترن برمز مؤقت (5 دقائق، مرة واحدة) وتحصل على رمز جهاز خاص؛ تعرض البطاقات فورًا، تؤكد العرض، وتستقبل ما فاتها عند إعادة الاتصال دون تكرار.
4. **لوحة التحكم** (`/app`): الإشعارات الملتقطة، الأجهزة (هواتف وشاشات + إضافة شاشة بالرمز + إلغاء)، التطبيقات المسموحة، المستخدمون، التدقيق، الاحتفاظ بالبيانات.

## التفعيل والترخيص

النظام ليس مفتوحًا لمن يملك الرابط:

- التسجيل ينشئ المنشأة وحساب المالك بحالة **بانتظار التفعيل** (`WSL-B-XXXXXX`). يظهر الطلب في لوحة مالك النظام `/admin` مع رقم التواصل.
- مالك النظام وحده: **يراجع، يوافق (ويُصدر الترخيص الأول)، يرفض، يوقف لاحقًا، يعيد التفعيل، ويدير التراخيص والتركيبات والأجهزة.**
- كل طلب صفحة أو إجراء أو رسالة واردة (`/api/ingest/sms`) يتحقق من `المنشأة ACTIVE ∧ ترخيص ساري` على الخادم؛ غير ذلك يُحوَّل المستخدم إلى `/activation` وتُرفض الرسائل بـ `403 BUSINESS_NOT_ACTIVE`. لا توجد قيمة محلية يمكن تعديلها لتجاوز ذلك.
- **الترخيص** (`WSL-XXXX-XXXX-XXXX`): حالته `ACTIVE | PENDING | SUSPENDED | EXPIRED`، مع باقة وتاريخ انتهاء وحدود (أرقام، مستخدمون، أجهزة). الانتهاء يُقيَّم عند كل طلب.
- **التركيب** (`WSL-I-…`) و**الجهاز** (`WSL-D-…`): يُسجَّلان من البرنامج المثبَّت لدى العميل عبر الواجهة المركزية، ولكل جهاز رمز سري وحالة `ACTIVE | BLOCKED`.

### واجهة الترخيص المركزية (للبرامج المثبَّتة)

```http
POST /api/license/activate      { licenseKey, installation?: {name} | installationId, device: {kind, name, fingerprint, platform, appVersion} }
  → { ok, status, installationId, deviceId, deviceToken, license, business, checkIntervalSec, graceSec, serverTime, alg: "Ed25519", signature }
POST /api/license/check         X-Device-Token: wsd_…   { nonce, appVersion }
  → { ok, status: ACTIVE|PENDING|SUSPENDED|EXPIRED|REJECTED|NO_LICENSE|BLOCKED, nonce, serverTime, license, business, deviceId, deviceStatus, …, signature }
GET  /api/license/public-key    → { alg, publicKey (SPKI base64), publicKeyRaw (32 bytes base64) }
```

كل رد موقّع بـ **Ed25519** فوق JSON قانوني (مفاتيح مرتبة أبجديًا بلا مسافات). البرنامج يضمّن المفتاح العام، ويتحقق من التوقيع و`nonce` و`serverTime`، ويتوقف إذا كانت الحالة ≠ `ACTIVE` أو مضت `graceSec` (3 أيام) دون فحص ناجح. الشرح الكامل ومثال التحقق في `/admin/licensing`.

المتغير `LICENSE_SIGNING_SEED` (64 خانة hex = 32 بايت) **إلزامي في الإنتاج** ولا يُغيَّر بعد توزيع أي برنامج.

## واجهة الاستقبال (Webhook)

كل رسالة SMS واردة تُرسل إلى الخادم بواسطة الجهة التي تمرر الرسائل (تطبيق أندرويد، GSM gateway، أو webhook من شركة الاتصالات):

```http
POST /api/ingest/sms
Content-Type: application/json
X-Api-Key: wsl_...                      # مفتاح الرقم (يظهر مرة واحدة عند إضافة الرقم)
X-Signature: <hex hmac-sha256(secret, body)>   # فقط إذا فُعّل التوقيع للرقم

{ "sender": "Jaib", "text": "...", "receivedAt": "2026-09-16T14:35:00+03:00", "externalId": "optional-device-id" }
```

| الرد | المعنى |
|---|---|
| `200 PARSED` | تحويل جديد سُجّل وأُشعر المستخدمون |
| `200 DUPLICATE` | نفس الرسالة (أو نفس `externalId`) وصلت خلال 24 ساعة — لم يُحفظ شيء |
| `200 DUPLICATE_TRANSFER` | رقم عملية مسجل مسبقًا لنفس المحفظة — حُفظت الرسالة فقط |
| `200 VERIFIED` | الرسالة احتوت رمز التحقق فوُثّق الرقم |
| `202 UNMATCHED` | مرسل معتمد لكن الصيغة غير معروفة — حُفظت الرسالة للمراجعة |
| `202 IGNORED_SENDER` | مرسل غير معتمد — **لا يُحفظ النص** |
| `403 PHONE_NOT_VERIFIED` | الرقم بانتظار التحقق |
| `401` / `429` | مفتاح غير صحيح / تجاوز 120 طلب في الدقيقة |

**التحقق من ملكية الرقم (Reverse-OTP):** عند إضافة رقم يحصل على رمز مثل `WASEL-P6FPQX` ويبقى `PENDING`؛ أول رسالة تصل عبر القناة وتحتوي الرمز توثّق الرقم تلقائيًا.

## البنية

```
prisma/schema.prisma        نموذج البيانات (SQLite؛ للانتقال إلى Postgres غيّر provider)
prisma/seed.ts              البذر عبر مسار الاستقبال الحقيقي
src/lib/parser/             normalize · amount · datetime · engine · seed-templates (أنماط المحافظ)
src/lib/ingest.ts           خط المعالجة: dedupe → تحقق الرقم → مطابقة المرسل → تحليل → حفظ + إشعار + تدقيق
src/lib/auth/               scrypt passwords · جلسات في قاعدة البيانات · مفاتيح API · HMAC
src/lib/permissions.ts      مصفوفة الأدوار والصلاحيات
src/lib/events.ts           ناقل أحداث داخل العملية → SSE
src/app/(auth)              تسجيل الدخول / تسجيل منشأة
src/app/app/**              لوحة المنشأة (نظرة عامة، التحويلات، الرسائل، الأرقام، المحافظ، المستخدمون، التدقيق…)
src/app/admin/**            لوحة مشرف المنصة (المنشآت، كتالوج المحافظ وأنماط الرسائل، اختبار التحليل)
src/app/api/ingest/sms      الويب هوك · src/app/api/events (SSE) · src/app/api/transfers/export (CSV)
tests/                      Vitest: المحلل، الصلاحيات، وتكامل الاستقبال على قاعدة SQLite مؤقتة
docs/superpowers/specs/     وثيقة التصميم
```

## أنماط الرسائل

لم تتوفر عينات حقيقية من رسائل المحافظ عند البناء؛ الأنماط المضمّنة واقعية لكنها تقديرية.
كل نمط هو تعبير نمطي JavaScript بمجموعات مسماة (`amount` إلزامية؛ `currency`, `senderName`, `senderPhone`, `reference`, `date`, `time`, `account`, `balance` اختيارية)
ويُعدَّل من لوحة المشرف دون نشر جديد. استخدم «اختبار التحليل» للتأكد من أي نص قبل الاعتماد عليه.

## النشر (تجريبي)

الخادم يحتاج بيئة Node.js دائمة التشغيل (لا يعمل على GitHub Pages أو الاستضافة الثابتة):

```bash
git clone https://github.com/Esmail-ibraheem/wasel.git && cd wasel
pnpm install
cp .env.example .env          # DATABASE_URL="file:./dev.db"
pnpm db:push && pnpm db:seed  # قاعدة SQLite + الحسابات التجريبية
pnpm build && pnpm start      # http://localhost:3000
```

- ضع الخادم خلف HTTPS (Caddy أو nginx) قبل استخدامه مع بيانات حقيقية؛ الكوكي الآمن يُفعَّل تلقائيًا في وضع الإنتاج.
- **غيّر كلمات مرور الحسابات التجريبية أو احذف المنشأة التجريبية** بعد أول تشغيل (`admin` خاصة).
- SQLite مناسب لخادم واحد. للانتقال إلى Postgres غيّر `provider` في `prisma/schema.prisma` و`DATABASE_URL` ثم `pnpm db:push`.
- الإشعارات الفورية (SSE) تعمل داخل عملية واحدة؛ عند التوسع لأكثر من نسخة يلزم Redis pub/sub.
- **Vercel + Neon (مجاني، جاهز):** انقر
  [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FEsmail-ibraheem%2Fwasel&project-name=wasel&repository-name=wasel&env=ADMIN_USERNAME,ADMIN_PASSWORD&envDescription=%D8%AD%D8%B3%D8%A7%D8%A8%20%D9%85%D8%B4%D8%B1%D9%81%20%D8%A7%D9%84%D9%85%D9%86%D8%B5%D8%A9%20(%2Fadmin))
  ثم من تبويب **Storage** أضف قاعدة **Neon Postgres** (المجانية) واربطها بالمشروع — تُضاف `DATABASE_URL` و`DATABASE_URL_UNPOOLED` تلقائيًا — وأعد النشر.
  البناء على Vercel يستخدم `vercel-build`: مخطط Postgres (`prisma/schema.postgres.prisma`، مولَّد من `schema.prisma`) → `db push` → البذر → `next build`.
  الإشعارات الفورية تعمل على serverless عبر استقصاء قاعدة البيانات كل 3 ثوانٍ (يعاد الاتصال تلقائيًا كل ~50 ثانية).
- **Railway / أي Docker host:** المستودع يحتوي `Dockerfile` و`railway.json`. أنشئ خدمة من هذا المستودع، أضف Volume على المسار `/data`، واضبط المتغيرات:
  `DATABASE_URL=file:/data/wasel.db` · `ADMIN_USERNAME` · `ADMIN_PASSWORD` · `LICENSE_SIGNING_SEED` (اختياري: `SEED_DEMO=true` لإضافة المنشأة التجريبية).
  عند كل تشغيل يُنفَّذ `prisma db push` ثم البذر (المحافظ + المشرف إن لم يوجدا) ثم `next start`. فحص الصحة: `/api/health`.
- Render / Fly.io: نفس الصورة مع قرص دائم على `/data`. Vercel لا يحفظ SQLite بين الطلبات — استخدم Postgres هناك.

## ما لم يُنفذ بعد (مقصود)

تطبيق أندرويد لتمرير الرسائل، التحقق عبر API رسمي للمحفظة، ربط التحويل بفاتورة، تصدير Excel/PDF، سياسة الاحتفاظ الآلي، وتوزيع SSE على أكثر من خادم (يتطلب Redis).
