# راه‌اندازی Cloudflare Worker برای APK MASTER

این Worker جایگزین Backend روی Render است؛ ساخت APK همچنان با GitHub Actions انجام می‌شود.

## ۱) ساخت Worker
1. وارد داشبورد Cloudflare شوید.
2. از بخش **Workers & Pages** یک Worker جدید بسازید.
3. نامی مثل `apk-master-api` انتخاب کنید.
4. فایل `cloudflare/worker.js` را در ویرایشگر Worker کپی و Deploy کنید.

## ۲) ثبت متغیرها و Secrets
در Worker → Settings → Variables and Secrets این موارد را اضافه کنید:

**Secrets**
- `APP_KEY`: یک کلید تصادفی حداقل ۳۲ کاراکتری بسازید.
- `GITHUB_TOKEN`: یک Fine-grained Personal Access Token فقط برای مخزن همین پروژه.

**Variables**
- `FRONTEND_ORIGIN`: `https://amic256.github.io`

برای GitHub Token فقط همین مخزن را انتخاب کنید و مجوزهای زیر را بدهید:
- Contents: Read and write
- Actions: Read and write
- Metadata: Read-only

توکن را داخل کد، GitHub یا چت قرار ندهید. فقط در بخش Secrets داشبورد Cloudflare وارد کنید.

## ۳) تنظیم APK MASTER
بعد از Deploy، آدرس Worker شبیه `https://apk-master-api.<account>.workers.dev` خواهد بود.
در APK MASTER → Settings:
- Backend URL = آدرس Worker
- APP_KEY = همان مقدار Secret با نام APP_KEY

## ۴) بررسی اتصال
آدرس `https://YOUR-WORKER.workers.dev/health` را در مرورگر باز کنید. باید خروجی JSON با `ok: true` ببینید.

## نکته
نسخهٔ فعلی APK خروجی Debug-signed است و برای نصب و آزمایش مناسب است؛ امضای انتشار اختصاصی جداگانه لازم دارد. فایل ZIP ورودی باید شامل `index.html` باشد و حجم پیشنهادی حداکثر ۱۸ مگابایت است.
