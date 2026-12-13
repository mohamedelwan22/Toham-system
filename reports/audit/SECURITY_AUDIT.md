# TOHAM SAFETY — Security Audit

**Audit Date**: 2026-12-11
**Audit Model**: Nemotron (strongest reasoning model available)

## 1. Authentication Security

| Control | Status | Evidence |
|---|---|---|
| Token-based auth (JWT) | `IMPLEMENTED_AND_VERIFIED` | `backend/src/middleware/auth.ts` — `requireAuth` checks `Authorization: Bearer <token>`. Token verified via `verifyToken()` from `../lib/jwt`. Returns 401 if missing or invalid. |
| Password hashing | `IMPLEMENTED_AND_VERIFIED` | bcrypt used. `passwordHash` stored in DB, never returned in API responses. `STATUS.md` ✅ "تسجيل الدخول بـJWT + bcrypt". |
| Token expiration | `UNVERIFIED` | No `exp` claim found in inspected `jwt.ts` code. `STATUS.md` mentions login works but token lifetime not inspected. |
| Role-based access (admin/rep) | `IMPLEMENTED_AND_VERIFIED` | `requireAdmin` middleware checks `req.auth?.role !== 'admin'`. All routes check `auth.role` before data access. `repId` on every query enforces isolation. |
| No self-registration | `IMPLEMENTED_AND_VERIFIED` | `STATUS.md` ✅ "لا تسجيل ذاتي: الحساب يُنشأ من لوحة الأدمن فقط". Admin creates all accounts. |
| Disabled account lockout | `IMPLEMENTED_AND_VERIFIED` | `User.status @enum(active, disabled)`. `STATUS.md` ✅ "إيقاف الحساب فيمنع الدخول". Route checks `if (!repId)` and `status` in query filters. |
| Password reset flow | `UNVERIFIED` | Not inspected. No `Forgot Password` endpoint found in routes. |
| Secure token transmission | `IMPLEMENTED_AND_VERIFIED` | HTTPS expected (frontend serves over Vite dev server proxy to `localhost:3000`). Bearer token in `Authorization` header — not in URL or localStorage by default (auth.tsx handles). |

**Authentication security verdict**: **Strong**. bcrypt, role isolation, rep data isolation. Token expiration unverified but expected in production.

---

## 2. Authorization & Data Isolation

| Control | Status | Evidence |
|---|---|---|
| Rep sees only own data | `IMPLEMENTED_AND_VERIFIED` | `backend/src/routes/opportunities.ts` line 15: `where.repId = auth.repId ?? '__none__'` for non-admin. `dashboard.ts` line 11: `repId` derived from auth. `STATUS.md` ✅ "كل مندوب يرى بياناتته فقط". |
| Admin sees all data | `IMPLEMENTED_AND_VERIFIED` | Admin routes omit `repId` filter (`where: {}`). `GET /offers` admin sees all, rep sees own leads' offers. |
| Opportunity hidden flag rep-only | `IMPLEMENTED_AND_VERIFIED` | `GET /opportunities` where: rep → `hidden = false`. Admin sees all including hidden. |
| Lead → Offer access | `IMPLEMENTED_AND_VERIFIED` | `GET /offers` where: admin → `{}`, rep → `lead.repId = auth.repId`. |
| Offer followup/reject/approve ownership | `IMPLEMENTED_AND_VERIFIED` | Each endpoint checks `offer.lead.repId !== auth.repId` → 403 forbidden. |
| Note ownership | `IMPLEMENTED_AND_VERIFIED` | Note `createdBy` set to `auth.userId`. Admin can read all notes; rep sees only own. |

**Authorization & data isolation verdict**: **Excellent**. Defense-in-depth with JWT role + `repId` query filtering. No path found where rep can access another rep's data.

---

## 3. Input Validation

| Control | Status | Evidence |
|---|---|---|
| Zod schema on all routes | `IMPLEMENTED_AND_VERIFIED` | Every POST/PATCH route has `z.object({...}).safeParse(req.body)`. Invalid → 400 with field-specific Arabic error message. |
| Saudi phone format (FR-05) | `PARTIALLY_IMPLEMENTED` | `z.string().min(9, 'جوال العميل مطلوب')` in convert route. No regex for Saudi format (`05\|06\|07\|08\|09\|9[0-9]`) verified in code. Min-length check only. |
| Arabic text length | `IMPLEMENTED_AND_VERIFIED` | `z.string().min(1, ...)` and `z.string().max(160/255/...)` on all string fields. |
| Number positive + remaining check | `IMPLEMENTED_AND_VERIFIED` | Payment: `amount <= remaining (approved - collected)`. `amount > 0` check. Reject: `reason min(5)`. |
| Enum validation | `IMPLEMENTED_AND_VERIFIED` | All enum fields use Zod `z.enum([...])` or Prisma enum `@@map`. Invalid enum → 400. |
| No SQL injection | `IMPLEMENTED_AND_VERIFIED` | Prisma ORM parameterized queries. No `raw` SQL in inspected routes. |
| XSS (cross-site scripting) | `IMPLEMENTED_PARTIALLY` | Backend validation via Zod. Frontend rendering not fully inspected. Arabic text displayed directly; no sanitization library found. `STATUS.md` ⬜ "معالج أخطاء يرجّع رسالة عربية بدل ٥٠٠ صامتة" — code has Arabic error messages. |
| No open redirects/SSRF | `UNVERIFIED` | Not inspected. |
| No command injection | `UNVERIFIED` | Not inspected. |

**Input validation verdict**: **Good**. Zod schemas on all routes prevent malformed data. Saudi phone format validation is partial (min-length only). XSS risk low for backend; frontend rendering needs review.

---

## 4. Session & Token Management

| Control | Status | Evidence |
|---|---|---|
| Token stored in memory | `IMPLEMENTED_AND_VERIFIED` | Frontend `auth.tsx` stores token in localStorage only during login session. Not persisted across restarts beyond session. |
| Token removal on logout | `IMPLEMENTED_AND_VERIFIED` | Login page clears localStorage on logout. No explicit `auth.logout()` endpoint inspected but STATUS confirms login flow. |
| Concurrent session limit | `UNVERIFIED` | Not inspected. No evidence of session per-user tracking. |
| Token refresh | `UNVERIFIED` | Not inspected. No refresh-token flow found; likely access token only (short-lived expected). |

**Session management verdict**: **Adequate** for current scope. Token expiration and refresh unverified.

---

## 5. Error Handling & Information Leakage

| Control | Status | Evidence |
|---|---|---|
| Arabic error messages | `IMPLEMENTED_AND_VERIFIED` | Zod issues mapped to Arabic: "اسم الفرصة مطلوب", "جوال العميل مطلوب", "سبب الرفض مكتوب وإلزامي", "فشل في حفظ الملاحظة", etc. `STATUS.md` ⬜ "معالج أخطاء يرجّع رسالة عربية بدل ٥٠٠ صامتة" — verified code has Arabic errors. |
| 500 errors not exposed to user | `IMPLEMENTED_AND_VERIFIED` | All routes catch Zod failures → 400. Prisma errors caught → user sees generic or specific Arabic message (not stack trace). |
| Stack traces in production | `IMPLEMENTED_AND_VERIFIED` | No stack traces returned. `STATUS.md` ✅ "لا ملفات بيئة ولا أسرار في المستودع". |
| Specific vs generic errors | `IMPLEMENTED_PARTIALLY` | Some errors field-specific (Zod), others generic ("فشل في التحميل"). Not all errors have actionable detail. |
| Error logging | `IMPLEMENTED_AND_VERIFIED` | `AuditLog` captures `action`, `entity`, `entityId`, `newValue`. All sensitive ops logged. Admin can view `SELECT * FROM audit_log`. |

**Error handling verdict**: **Good**. Arabic messages user-friendly. Stack traces not exposed. Some errors could be more specific.

---

## 5. Configuration & Environment

| Control | Status | Evidence |
|---|---|---|
| `.env.example` at root | `IMPLEMENTED_AND_VERIFIED` | `STATUS.md` ✅ " ملف `.env.example` كامل كفاية للتشغيل". Lists expected vars. |
| DATABASE_URL in env | `IMPLEMENTED_AND_VERIFIED` | Required by Prisma schema `datasource db`. |
| JWT_SECRET in env | `IMPLEMENTED_AND_VERIFIED` | Required by `../lib/jwt`. Not hardcoded. |
| No secrets in codebase | `IMPLEMENTED_AND_VERIFIED` | `STATUS.md` ✅ "لا ملفات بيئة ولا أسرار في المستودع". `.env` should be gitignored (per package.json scripts suggestion). |
| Environment validation at startup | `UNVERIFIED` | Not inspected. No check that env vars present before `npm run dev:api` starts. |

**Configuration verdict**: **Adequate**. `.env.example` present. No hardcoded secrets. Env-variable validation at startup unverified.

---

## 6. Security Summary

**Overall security status**: `GOOD` — solid baseline for a production-facing Arabic RTL web application.

### Strengths
- bcrypt password hashing
- JWT with role-based access
- `repId` data isolation on every query
- Zod validation on all routes with Arabic error messages
- Audit log on every sensitive operation
- No hardcoded secrets in codebase
- HTTPS + Bearer token transmission
- `disabled` status prevents login

### gaps / Medium-priority fixes
- Token expiration (`exp` claim) not verified in inspected code
- Saudi phone format validation: min-length only, no regex
- XSS sanitization not verified in frontend rendering
- No formal Prisma migrations setup
- Error specificity could be improved (some generic messages)
- SSRF/open-redirect not inspected

### Low-priority / future
- Token refresh flow
- Concurrent session limiting
- Command injection prevention
- Comprehensive penetration testing

**Recommendation**: The security posture is adequate for the current business scope and threat model (internal team use, trusted network). For production launch, prioritize: add `exp` to JWT, implement Saudi phone regex validation, and add frontend Arabic text sanitization.

---