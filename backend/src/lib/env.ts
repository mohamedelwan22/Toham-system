import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';

/**
 * تحميل متغيّرات البيئة بمسار صريح.
 *
 * `dotenv/config` بيقرا `.env` من مكان تشغيل العملية، والـAPI بيتشغّل من
 * الـworkspace (`backend`)، فملف `.env` في روت الريبو كان بيتجاهَل والسيرفر
 * يقف بـ«JWT_SECRET غير مضبوط» رغم إن الملف موجود.
 *
 * الترتيب: `.env` في الروت الأول، وبعده `backend/.env` لو موجود كـoverride
 * للتشغيل المحلي.
 */
const rootEnv = resolve(__dirname, '../../../.env');
const backendEnv = resolve(__dirname, '../../.env');

if (existsSync(rootEnv)) {
  config({ path: rootEnv });
}

// في الاختبار، ملفات .env.test/.env اللي التيست نفسه حمّلها بتفضل هي
// المصدر: مفيش override هنا، وإلا الاختبار كان ممكن يروح على داتابيز التطوير.
if (process.env.NODE_ENV !== 'test' && existsSync(backendEnv)) {
  config({ path: backendEnv, override: true });
}
