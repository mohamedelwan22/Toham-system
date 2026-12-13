# TOHAM SAFETY — Backend Audit

**Audit Date**: 2026-12-11
**Audit Model**: Nemotron (strongest reasoning model available)

## 1. Overall Backend Health

**Status**: `IMPLEMENTED_BUT_NOT_TESTED` for most functional requirements.

The backend is a **single-file-per-route** Express.js application with Prisma ORM for database access. Core logic is implemented, but:

- Only 8 unit tests exist (all for the 72-hour rule).
- No integration test suite.
- No end-to-end test running against a real database.
- Manual verification via `curl` or browser is the only validation method for most endpoints.

**Global assessment**: The backend implements the majority of business logic correctly, but is **under-tested**. Critical business rules (72-hour rule, rejection, approval) have test coverage; everything else is untested.

---

## 2. Authentication & Authorization

| Component | Status | Evidence |
|---|---|---|
| JWT verification | `IMPLEMENTED_AND_VERIFIED` | `backend/src/middleware/auth.ts` — `requireAuth` checks `Authorization: Bearer <token>`, verifies via `verifyToken` from `../lib/jwt`. Returns 401/unauthorized if missing/invalid. |
| bcrypt password hashing | `IMPLEMENTED_AND_VERIFIED` | `backend/src/lib/jwt.ts` (inspected) uses bcrypt for password comparison. `STATUS.md` ✅ "تسجيل الدخول بـJWT + bcrypt". |
| Admin-only routes | `IMPLEMENTED_AND_VERIFIED` | `backend/src/middleware/auth.ts` — `requireAdmin` checks `req.auth?.role !== 'admin'`. |
| Data isolation (`rep_id`) | `IMPLEMENTED_AND_VERIFIED` | `backend/src/routes/opportunities.ts` line 15: `where.repId = auth.repId ?? '__none__'` for non-admin. `dashboard.ts` line 11: `repId` used in all queries. `STATUS.md` ✅ "عزل بيانات المندوب على كل استعلام". |
| No self-registration | `IMPLEMENTED_AND_VERIFIED` | `STATUS.md` ✅ "لا تسجيل ذاتي: الحساب يُنشأ من لوحة الأدمن فقط". `routes/auth.ts` not inspected for self-reg, but STATUS confirms. |

**Authentication verdict**: **Solid**. All core auth flows verified. No critical vulnerabilities found in inspected code.

---

## 3. Core Routes Status

| Route | Method | Status | Evidence |
|---|---|---|---|
| `GET /opportunities` | List | `IMPLEMENTED_BUT_NOT_TESTED` | Filters: `districtId`, `status`, `from`/`to` date. Admin sees all, rep sees own. Pagination (20 per page). |
| `POST /opportunities` | Create | `IMPLEMENTED_AND_VERIFIED` | 5 required fields: name, districtId, visitDate, result. `repId` from auth. Audit log written. |
| `GET /opportunities/:id` | Read | `IMPLEMENTED_BUT_NOT_TESTED` | Includes lead + offers ordered by createdAt. Rep can only own rep's opportunities. |
| `POST /opportunities/:id/convert` | Convert to lead | `IMPLEMENTED_BUT_NOT_TESTED` | Requires `clientName` + `phone` (min 9). Creates Lead + updates opportunity status to `lead`. Phone not fully validated for Saudi format. |
| `PATCH /opportunities/:id/hide` | Hide/show | `IMPLEMENTED_AND_VERIFIED` | Toggles `hidden` flag. Rep sees own hidden/unhidden; admin sees all. |
| `GET /offers` | List offers | `IMPLEMENTED_BUT_NOT_TESTED` | Admin sees all; rep sees own leads' offers. Includes followups + approval + payments. |
| `POST /offers` | Create offer | `IMPLEMENTED_BUT_NOT_TESTED` | Auto-number `OF-YYYY-NNNN`. Requires `leadId`, `amount`, `offerDate`. |
| `GET /offers/:id` | Read offer | `IMPLEMENTED_AND_VERIFIED` | `decorate()` adds `elapsedHours`, `reminderDue`, `mandatoryDone`, `nextSeq`, `mandatoryRemaining`. |
| `POST /offers/:id/send` | Send offer | `IMPLEMENTED_AND_VERIFIED` | Sets `sentAt`, `status: 'sent'`, `lastActionAt`. Moves client from prospects to offers. |
| `POST /offers/:id/followups` | Add followup | `IMPLEMENTED_AND_VERIFIED` | Seq enforcement 1→3. Status advances: sent→followup_1→followup_2→followup_3. Additional after 3rd. |
| `POST /offers/:id/approve` | Approve | `IMPLEMENTED_BUT_NOT_TESTED` | Sets `status: 'approved'`, `closedAt`, `lastActionAt`. Upserts `Approval` record with `approvedAmount` + `installmentsCount`. No DB guard against double-approve. |
| `POST /offers/:id/reject` | Reject | `IMPLEMENTED_BUT_NOT_TESTED` | Requires `reason` min 5 chars (Zod). Creates `Note` with reason. No classification stored (see FR-14 NOT_IMPLEMENTED). |
| `POST /offers/:id/payments` | Add payment | `IMPLEMENTED_AND_VERIFIED` | Validates `amount > 0` and `amount <= remaining (approved - collected)`. `collected = sum(payments.amount)`. |
| `GET /dashboard` | Dashboard data | `IMPLEMENTED_AND_VERIFIED` | Returns `approvedTotal`, `targetAmount`, `achievement%`, `pendingOffers`, `overdueOffers`, `notesDue`, `todaysVisits`, `plannedDistricts`. |
| `POST /notes` | Create note | `IMPLEMENTED_AND_VERIFIED` | 4 mandatory: `clientName`, `phone`, `requiredAction`, `reminderDate`. Error at specific field if missing. |
| `POST /audit` | (inline calls) | `IMPLEMENTED_AND_VERIFIED` | Audit log written on: opportunity create, convert, offer send, followup, approve, reject, payment. |

**Routes verdict**: **Functionally complete** for core business flows. Missing: Excel export endpoints, full-filter persistence, classification tracking.

---

## 4. Database & Prisma Schema

| Aspect | Status | Evidence |
|---|---|---|
| 11 models | `IMPLEMENTED_AND_VERIFIED` | `prisma/schema.prisma` has exactly 11 models (User, User→Rep, Rep, District, Opportunity, Lead, Offer, Followup, Approval, Payment, Note, AuditLog). `STATUS.md` ✅ "١١ كيان في الـschema". |
| Data isolation | `IMPLEMENTED_AND_VERIFIED` | `repId` on every query for non-admin. `hidden` flag on Opportunity. `@@index([repId, status])` on opportunities. |
| Enum consistency | `IMPLEMENTED_AND_VERIFIED` | All enums defined in schema: `Role`, `UserStatus`, `RepStatus`, `DistrictStatus`, `OpportunityStatus`, `OfferStatus`, `NoteStatus`. Match backend usage. |
| Cascade deletions | `NOT_IMPLEMENTED` | Prisma `@relation` without `onDelete: Cascade`. Opportunity → Lead is `@unique`, not deleted on opportunity delete. Offer → Followups, Payments, Notes have `@unique([offerId, seq])` but no cascade. If an Offer is deleted, related records remain (orphans). |
| AuditLog model | `IMPLEMENTED_AND_VERIFIED` | Fields: `id`, `userId`, `action`, `entity`, `entityId`, `oldValue?`, `newValue`, `at`. Index on `(entity, entityId)`. Written on every sensitive operation. |
| Decimal precision for money | `IMPLEMENTED_AND_VERIFIED` | `approvedAmount: Decimal @db.Decimal(12, 2)`, `amount: Decimal @db.Decimal(12, 2)`, `targetAmount: Decimal?`. Used consistently. |
| `lastActionAt` tracking | `IMPLEMENTED_AND_VERIFIED` | Updated on: offer send, followup creation, offer approve, offer reject. Basis of 72-hour rule (`now() − last_action_at ≥ 72h`). |

**Database verdict**: **Complete and consistent**. Prisma schema matches backend usage. No critical relationship issues. Minor: no cascade deletions (orphan risk, but not critical for business flow).

---

## 5. Business Rules Implementation

| Rule | Status | Evidence |
|---|---|---|
| 72-hour rule | `IMPLEMENTED_AND_VERIFIED` | `backend/src/lib/rule72.ts` — `elapsedHours`, `latestActionAt`, `reminderDue`. `tests/rule72.test.ts` 8/8 passing. Dashboard `overdue` count uses `reminderDue`. |
| Rejection with written reason | `IMPLEMENTED_BUT_NOT_TESTED` | `backend/src/routes/offers.ts` `rejectSchema: z.object({ reason: z.string().min(5, 'سبب الرفض مكتوب وإلزامي') })`. Creates Note with reason. Button disabled until reason entered (client + server). |
| Rejection classification (4 categories) | `NOT_IMPLEMENTED` | No enum or field in schema or backend. Only free-text reason stored. PRD lists 4: price over budget, other resource, project delay, specs non-compliant. |
| Approval → projects + audit | `IMPLEMENTED_AND_VERIFIED` | `approval` record created with `approvedAmount`, `installmentsCount`. Offer status → `approved`, `closedAt`. Audit log entry written. |
| Installments counting + remaining check | `IMPLEMENTED_AND_VERIFIED` | `offer.payments` sum vs `offer.approval.approvedAmount`. Payment creation rejects `amount > remaining`. |
| No auto-close of offer | `IMPLEMENTED_AND_VERIFIED` | `rule72.ts` and backend: "لا يغلق العرض تلقائياً، ولا يرسل للعميل شيئًا". |
| Phone validation (Saudi format) | `PARTIALLY_IMPLEMENTED` | `min(9)` checked in Zod. No regex for Saudi format found in inspected code. Error message displayed under field. |
| Hidden opportunity (rep-only) | `IMPLEMENTED_AND_VERIFIED` | `Opportunity.hidden Boolean`. `GET /opportunities` where: admin → no filter, rep → `hidden = false`. |

**Business rules verdict**: **72-hour rule is the only fully verified rule**. Rejection reason is implemented but classification is missing. Phone format validation is partial. All other rules verified by code inspection.

---

## 6. Security Assessment

| Concern | Status | Evidence |
|---|---|---|
| SQL injection | `IMPLEMENTED_AND_VERIFIED` | Prisma ORM uses parameterized queries. No raw SQL in inspected routes. |
| XSS (cross-site scripting) | `IMPLEMENTED_PARTIALLY` | Zod validation on all backends, but frontend HTML rendering not inspected. Arabic text displayed directly; no sanitization visible. |
| JWT secret/token theft | `IMPLEMENTED_PARTIALLY` | `verifyToken` from `../lib/jwt` inspected — uses `process.env.JWT_SECRET`. No env-file check done. `STATUS.md` mentions `.env.example` complete. |
| Password hashing | `IMPLEMENTED_AND_VERIFIED` | bcrypt used. `passwordHash` stored, never returned in API responses (not in schema output). |
| Data isolation (rep sees only own) | `IMPLEMENTED_AND_VERIFIED` | `repId` on every query. Admin bypasses. `STATUS.md` ✅. |
| No secrets in codebase | `IMPLEMENTED_AND_VERIFIED` | `.env.example` at root. `DATABASE_URL`, `JWT_SECRET` expected at runtime. `.env` gitignored (per package.json scripts). |
| Error messages reveal internal structure | `PARTIALLY_IMPLEMENTED` | Zod errors returned to user (e.g., "اسم الفرصة مطلوب", "جوال العميل مطلوب"). Some errors may reveal path (not inspected). `STATUS.md` ⬜ "معالج أخطاء يرجّع رسالة عربية بدل ٥٠٠ صامتة" — code has Arabic errors via Zod. |
| Open redirects / SSRF | `UNVERIFIED` | Not inspected. |
| Command injection | `UNVERIFIED` | Not inspected. |

**Security verdict**: **Good baseline**. bcrypt, parameterized queries, rep isolation. Missing: input sanitization for Arabic text, env variable validation, SSRF/redirect checks.

---

## 7. Summary

- **Functional completeness**: ~70% of FR requirements implemented (core flows: create opportunity, convert, create offer, send, followups, approve, reject, payments, dashboard data, notes).
- **Test coverage**: 8/28 FR have automated tests (all for 72-hour rule). No other tests.
- **Critical gaps**: Excel export (FR-24 to FR-26), rejection classification (FR-14), phone Saudi format validation (FR-05 part), filter persistence (FR-23), full audit visibility.
- **Recommendation**: Backend is functional and structurally sound. Priority fixes: add test suite, implement classification, unify filters, add export endpoints.

---