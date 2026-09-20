# إعداد الخادم، البناء، النسخ الاحتياطي

## البيئة والمتغيرات (بلا أسرار — انظر `.env.example`)
| المتغير | الاستخدام |
|---|---|
| `DATABASE_URL` | SQLite محليًا (`file:./dev.db`) أو Postgres (Neon) في الإنتاج |
| `DATABASE_URL_UNPOOLED` | اتصال Postgres المباشر لـ `prisma db push` |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | إنشاء مشرف المنصة عند أول بذر (إنتاج) |
| `LICENSE_SIGNING_SEED` | 32 بايت hex — توقيع ردود الترخيص وتشفير تسليم رموز الشاشات. **إلزامي في الإنتاج، لا يُغيَّر** |
| `SEED_DEMO` | `true` لإضافة المنشأة التجريبية (تطوير فقط) |

## تشغيل محلي
```bash
pnpm install && pnpm db:push && pnpm db:seed && pnpm dev     # http://localhost:3000
pnpm test                                                     # 85 اختبار
```

## الإنتاج الحالي: Vercel + Neon
- المشروع `wasel` على Vercel مرتبط بمستودع GitHub؛ كل دفعة إلى `main` تنشر تلقائيًا.
- البناء: `pnpm vercel-build` = توليد عميل Postgres → `scripts/migrate-postgres.sql` (ترحيلات بيانات idempotent) → `prisma db push` → البذر → `next build`.
- الأسرار في Vercel → Project → Settings → Environment Variables.

## بدائل: Docker (Railway / VPS)
`Dockerfile` + `scripts/start.sh` (`prisma db push` → البذر → `next start`). اربط قرصًا دائمًا على `/data` واضبط `DATABASE_URL=file:/data/wasel.db`. ضع الخادم خلف HTTPS (Caddy/nginx).

## بناء إصدارات التطبيقات
المتطلبات: Android Studio (أو SDK + JDK 17). في `apps/phone` و`apps/display-tv`:
```bash
./gradlew assembleDebug      # APK للاختبار (موقّع بمفتاح debug)
./gradlew assembleRelease    # يُوقّع بمفتاح debug أيضًا في هذا الإعداد؛ للإنتاج أنشئ keystore:
```
```bash
keytool -genkeypair -v -keystore wasel-release.jks -alias wasel -keyalg RSA -keysize 2048 -validity 10000
```
ثم في `app/build.gradle.kts` أضف `signingConfigs { create("release") { storeFile = file("../wasel-release.jks"); storePassword = …; keyAlias = "wasel"; keyPassword = … } }` واستخدمه في `buildTypes.release`. لا تضع كلمات المرور في المستودع (استخدم `~/.gradle/gradle.properties`).
- عنوان الخادم الافتراضي: `DEFAULT_BASE_URL` في `apps/phone/app/build.gradle.kts` و`DISPLAY_URL` في `apps/display-tv/app/build.gradle.kts`.
- رقم الإصدار: `versionCode` / `versionName` في نفس الملفين (ارفع `versionCode` مع كل إصدار).
- الناتج: `app/build/outputs/apk/<debug|release>/app-<variant>.apk`.

## النسخ الاحتياطي والاستعادة
- **Neon:** نسخ لحظية تلقائية (point-in-time) من لوحة Neon. تصدير يدوي: `pg_dump "$DATABASE_URL_UNPOOLED" > wasel-$(date +%F).sql`؛ الاستعادة: `psql "$DATABASE_URL_UNPOOLED" < wasel-….sql`.
- **SQLite (Docker):** انسخ `/data/wasel.db` أثناء توقف الخدمة أو عبر `sqlite3 /data/wasel.db ".backup /backup/wasel-$(date +%F).db"`.
- الأسرار (`LICENSE_SIGNING_SEED`, كلمات المرور) ليست في قاعدة البيانات؛ احفظها في مدير كلمات مرور.
- الإشعارات تُحذف تلقائيًا بعد مدة الاحتفاظ المضبوطة لكل منشأة (الإعدادات ← الاحتفاظ؛ 0 = بلا حذف). حذف بيانات منشأة كاملة: من لوحة المشرف (حذف المنشأة يحذف كل ما يتبعها).

## سجلات الخادم
تُسجَّل الأخطاء ومعرّفات الأحداث فقط. نصوص الإشعارات لا تظهر في سجلات Vercel/الخادم؛ رموز الاقتران والأجهزة لا تُطبع.

## مخطط قاعدة البيانات
`prisma/schema.prisma` (SQLite) و`prisma/schema.postgres.prisma` (مولَّد). الجداول الرئيسية: Business, User, Session, License, Installation, Device, AllowedApp, PairingCode, NotificationEvent, NotificationDelivery, Notification, AuditLog، إضافة إلى جداول مسار SMS (PhoneNumber, Wallet, MessageTemplate, RawMessage, Transfer).
