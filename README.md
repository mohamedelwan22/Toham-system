# رحلة المندوب — تُهام

نظام تسجيل زيارات المندوبين ومتابعة العروض، مبني على هوية **تُهام** البصرية.

## الاستاك

- **الفرونت:** React 18 + TypeScript + Vite + TanStack Query + react-hook-form + Zod + React Router
- **الباك:** Node + Express + TypeScript + Prisma + PostgreSQL + JWT + Zod
- **الاختبارات:** Vitest

## التشغيل

```bash
# 1) المتطلبات
node -v      # 20 أو أحدث
psql --version

# 2) التثبيت
npm install

# 3) الإعداد
cp .env.example .env
# عدّل DATABASE_URL لو كلمة سر postgres مختلفة
# وحط JWT_SECRET (٣٢ حرف على الأقل، مثلاً openssl rand -base64 48)
# و SEED_ADMIN_PASSWORD (كلمة سر الأدمن في البذرة)
# السيرفر بيرفض يقلع لو JWT_SECRET ناقص أو قصير.

# 4) الداتابيز
npm run db:push
npm run db:seed

# 5) التشغيل
npm run dev:api     # http://localhost:3000
npm run dev:web     # http://localhost:5173
```

### حسابات البذرة

| الدور | اسم الدخول | كلمة المرور |
|---|---|---|
| أدمن | `admin` | من `SEED_ADMIN_PASSWORD` في `.env` |
| مندوب | `mostafa` | من `SEED_REP_PASSWORD` في `.env` |

كلمتا السر (الأدمن والمندوب) مالهمش قيمة افتراضية في الكود؛ `npm run db:seed`
بيقف برسالة واضحة لو `SEED_ADMIN_PASSWORD` أو `SEED_REP_PASSWORD` مش مضبوطين.

## الاختبارات

```bash
npm test
```

اختبارات قاعدة الـ72 ساعة لا تحتاج داتابيز.

## الهوية

الألوان والخطوط مأخوذة من `BRAND_IDENTITY_TOHAM.md`:

- `#C60000` الأحمر الأساسي
- `#C7002A` الأحمر الثانوي
- خط `Almarai` للواجهة
- RTL بالكامل

كل القيم معرّفة كـ tokens في `frontend/src/styles/tokens.css`.
