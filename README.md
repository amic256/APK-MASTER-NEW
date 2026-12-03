# APK MASTER

نسخهٔ وب APK MASTER به همراه API ساخت APK اندروید.

## قابلیت‌های وب
- HTML و پوشهٔ پروژه → ZIP
- بازکردن و فهرست‌کردن فایل‌های ZIP
- استخراج فایل‌های وب از APK (در حد فایل‌هایی که داخل APK موجودند)
- ویرایشگر ساده HTML/CSS/JS
- فهرست خروجی‌ها و تنظیمات

## ساخت APK واقعی
بخش HTML → APK فایل پروژه را به API می‌فرستد. API یک Build اختصاصی در GitHub Actions ایجاد می‌کند؛ GitHub Actions پروژه را داخل یک برنامهٔ Android WebView قرار می‌دهد، آن را با Gradle می‌سازد و APK را برای دانلود آماده می‌کند.

APK فعلی از نوع **Debug-signed** است؛ برای نصب و آزمایش مناسب است، اما کلید انتشار اختصاصی و آمادهٔ انتشار در Google Play نیست.

## راه‌اندازی Backend روی Render

سرویس Node در پوشهٔ `backend` قرار دارد. این متغیرها باید در Render → Environment ثبت شوند:

- `APP_KEY`: یک رشتهٔ تصادفی محرمانه با حداقل ۳۲ کاراکتر. همین مقدار را در تنظیمات APK MASTER وارد کنید.
- `GITHUB_TOKEN`: توکن Fine-grained فقط برای همین مخزن.
- `GITHUB_OWNER`: `amic256`
- `GITHUB_REPO`: `APK-MASTER-NEW`
- `GITHUB_WORKFLOW`: `build-apk.yml`
- `FRONTEND_ORIGIN`: `https://amic256.github.io`

برای توکن GitHub فقط این دسترسی‌ها را روی همین مخزن بدهید:
- Contents: Read and write
- Actions: Read and write
- Metadata: Read-only

توکن را در چت، فایل‌های مخزن یا کد HTML قرار ندهید؛ فقط در Environment سرویس Render ثبت کنید. اگر GitHub Actions برای مخزن فعال نیست، از Settings → Actions آن را فعال کنید.

## API
- `GET /health`
- `POST /api/build`
- `GET /api/status/:id`
- `GET /api/download/:id`

درخواست‌های ساخت باید هدر `x-key` داشته باشند. فایل ورودی باید ZIP معتبر و شامل `index.html` باشد. حداکثر حجم ورودی ۱۸ مگابایت است.

## اجرای محلی Backend
```bash
cd backend
npm install
APP_KEY="replace-with-a-long-random-secret" GITHUB_TOKEN="your-token" npm start
```

هرگز کلیدها یا توکن واقعی را Commit نکنید.


## راه‌اندازی رایگان با Cloudflare Workers

اگر از Cloudflare استفاده می‌کنید، فایل آمادهٔ Worker در مسیر `cloudflare/worker.js` و راهنمای مرحله‌به‌مرحله در `cloudflare/README.md` است. در این روش نیازی به سرویس Render نیست. بعد از Deploy کردن Worker، آدرس آن و مقدار Secret با نام `APP_KEY` را در تنظیمات APK MASTER وارد کنید. ساخت APK همچنان از GitHub Actions همین مخزن استفاده می‌کند.
