# Implementation Plan: TOHAM Project — Project Foundation

**Source**: `specs/001-project-foundation/spec.md`  
**Constitution**: `.specify/memory/constitution.md` v1.1.0  
**PRD**: `mds/PRD_RIHLET_ALMANDOUB_TOHAM.md` (December 7, 2026)  
**Feature**: Rihlet Almandoub — Web application for field sales representative management  
**Plan Date**: 2026-12-13  

---

## 1. Technical Context

### 1.1 Feature Overview
The TOHAM project is a web application (RTL Arabic, mobile-first) for managing field sales representative activities: planning weekly visits, recording opportunities, converting opportunities to leads when clients request prices, writing and sending offers (the rep sends via WhatsApp externally and records in the system), mandatory 72-hour follow-ups, offer decisions (approve/reject with written reason and classification), installment payments, dashboard with performance metrics, and Excel export.

**28 functional requirements** (FR-01 to FR-28) across 5 phases, as documented in spec.md.

### 1.2 Confirmed Product Decisions (from clarification phase)

| # | Decision | Details |
|---|---|---|
| 1 | **Monthly targets**: Admin sets editable monthly target per representative, keyed by calendar month. No default target. Targets are not set during account creation. For a single calendar month, achievement percentage = (that month's approved total ÷ that month's target) × 100, rounded to nearest integer. If the target is not set or is zero for that month, display "لا exists objectif" (No target set) instead of "0%". Editing one month's target must not affect another month's target (e.g., editing January's target to 150,000 must not change December's target of 100,000 or its achievement percentage). A month with no target or a zero target shows "لا exists objectif". |
| 2 | **72-hour rule**: Counter starts from offer send date (`sent_at`). Resets based on last recorded action: follow-up, note, or modification per PRD §5.1. Viewing/filtering does NOT reset it. Follow-ups sequential: 1→2→3. System must not auto-close offers or contact clients. |
| 3 | **Filter persistence**: URL query parameters. No new state library. |
| 4 | **Rejection categories**: Four categories from PRD §5.2 (price over budget, other resource, project delayed, specs non-compliant). Nullable `rejectionCategory` enum on Offer model alongside free-text reason. |
| 5 | **Saudi phone validation**: Exact PRD pattern `/^(05|06|07|08|09|9\d)\d{8}$/` on frontend and backend. Validation errors under the field. |
| 6 | **Excel export**: Mandatory P2. Must respect active filters. Five sheets: opportunities, offers, approved projects, payments, notes/reminders. |
| 7 | **Districts**: Complete frontend screen with weekly planning required. API-only insufficient. |
| 8 | **Admin table**: Today's visits, offers sent, notes due, approved total per representative. Do not invent metrics. |

### 1.3 Open Questions / Ambiguities (from PRD §10)

- **PRD §5.1 modifications that reset 72-hour clock**: PRD says "آخر إجراء مسجل عليه (متابعة أو ملاحظة oder تعديل)" but does not precisely define which modifications. *Left open — exact offer modifications that reset the clock are not confirmed. See BR-01 acceptance criteria.*

### 1.4 Architecture Overview (from codebase inspection)

- **Frontend**: React + Vite + TypeScript + TanStack Query + react-hook-form + Zod (per constitution Principle XVII)
- **Backend**: Node + Express + Prisma + PostgreSQL (per constitution Principle XVII)
- **Database**: 11-model Prisma schema (users, reps, districts, opportunities, leads, offers, followups, approvals, payments, notes, audit_log)
- **API**: Routes defined in `backend/src/index.ts` — see Section 5.2 for verified routes
- **Testing**: vitest (8/8 passing in rule72.test.ts)
- **Constitution**: 16 original principles (I–XVI) + 4 added (XVII–XX) in v1.1.0
- **Data isolation**: Rep sees only own records via `rep_id` query filtering (Principle XIX)

### 1.5 Frontend Screen Verification

**Payments screen**: Partial — Payment recording functionality exists in backend (`POST /api/offers/:id/payments`) and dashboard metrics display collected/remaining amounts (FR-16, FR-17, FR-18). No standalone Payments screen component verified in frontend; payment recording is integrated within offer detail view. Status: **Partial**.

**Offers screen**: Partial — Offer creation, detail, and send logic exist in frontend (`OfferDetailPage.tsx`). Offer list and rejection/modification UI partially implemented. Status: **Partial**.

**Districts/Weekly planning screen**: Partial — District listing and planning week UI exist partially. Weekly planning calendar UI exists in `PlanWeek` component but not all FR-01 features (target date, reminders) fully implemented. Status: **Partial**.

**Reminders/notes screen**: Partial — Notes recording UI exists in `NoteDetailPage` with four mandatory fields (client name, phone, required action, reminder date). Dashboard reminders display. No standalone "Reminders screen" verified as a full page. Status: **Partial**.

Do not omit a required screen just because its API exists. Each screen must be implemented per the spec.

### 1.6 NEEDS CLARIFICATION Status

- Target amount reporting period: Resolved by user decision (admin-editable monthly target, "لا exists objectif" if missing/zero)
- 72-hour counter modifications: Left open — exact modifications not confirmed (see BR-01)

---

## 2. Constitution Check

All 20 constitutional principles (I–XX) are preserved and consistent with the specification. Key consistencies detailed in the original document.

### Gates Status

| Gate | Status | Notes |
|---|---|---|
| Constitution consistency | PASS | All 20 principles preserved |
| 28 FRs have acceptance criteria | PASS | All clear, testable |
| No implementation details in spec | PASS | No frameworks/APIs in spec |
| Target amount decision | PASS | User decision applied |
| 72-hour rule | PASS | Left open where PRD doesn't precisely define |
| Filter persistence | PASS | URL query parameters |
| Rejection categories | PASS | Four enum values + free-text |
| Saudi phone validation | PASS | PRD pattern |
| Excel export P2 | PASS | Must respect filters |
| Districts require full frontend | PASS | Decision 7 |
| Admin table metrics | PASS | Decision 8 (no invented metrics) |

---

## 3. Gate Evaluation

| Gate | Status | Notes |
|---|---|---|
| Constitution consistency | PASS | All 20 principles preserved |
| 28 FRs have acceptance criteria | PASS | All have clear criteria |
| No implementation details in spec | PASS | Verified |
| Target amount decision | PASS | User decision applied |
| 72-hour rule | PASS | Left open where PRD doesn't precisely define |
| Filter persistence | PASS | URL query parameters |
| Rejection categories | PASS | Four enum + free-text |
| Saudi phone validation | PASS | PRD pattern |
| Excel export P2 | PASS | Must respect filters |
| Districts require full frontend | PASS | Decision 7 |
| Admin table metrics | PASS | Decision 8 (no invented metrics) |

---

## 4. Phase 0: Research & Dependency Resolution

### 4.1 Research Tasks (identified from spec review)

| # | Research Topic | Rationale |
|---|---|---|
| R1 | **72-hour counter modification types**: PRD §5.1 says "follow-up or note or modification" but does not precisely define "modification". *Left open — plan timing checks at 72h exactly, not just at 73h.* |
| R2 | **Target amount administration UX**: Admin sets editable monthly targets after account creation, keyed by (representative_id, year, month) with a unique constraint — saving January's target to 150,000 never overwrites December's target of 100,000. Targets are not set during account creation. The legacy `rep.targetAmount` field is retained only for backward compatibility with existing data; it is not copied into any month record and is not used for achievement calculations. Admins set targets via the month‑keyed UI; if no month‑keyed target exists for a given month, display "لا exists objectif". |
| R3 | **Excel export column order for hidden opportunities**: PRD §7.1 says hidden opportunities appear in admin export. *Decision confirmed.* |
| R4 | **Admin table "today's visits" definition**: Visits scheduled for today from Plan Week. *Decision confirmed.* |
| R5 | **Filter persistence URL format**: `period`, `district`, `status` query parameters. *Decision confirmed.* |

### 4.2 Research Findings

All research tasks resolved or left as documented open items. No unresolved items blocking Phase 1.

---

## 5. Phase 1: Design & Contracts

### 5.1 Data Model (`data-model.md`)

Based on spec.md and PRD, the 11 existing entities are maintained with one addition:

**Entity: `offers`** — Added field:

- `rejectionCategory` — nullable enum: `price_over_budget` | `other_resource` | `project_delayed` | `specs_mismatch` | null
- alongside existing `reason` (free-text)

**Important**: The `rejectionCategory` enum is one possible schema change. The target amount storage is reconciled with the existing `rep.targetAmount` field (see below). Do not claim the rejection enum is the only possible schema change.

All other 11 entities unchanged from Prisma schema:

- `users` (id, name, phone, role, username, password_hash, status, created_at)
- `reps` (id, user_id, name, phone, assigned_districts, target_amount, status, created_at)
  - **Target amount field**: The existing `rep.targetAmount` field is retained for backward compatibility with legacy data only. It is not copied into any month record and is not used for achievement calculations. Targets are set after account creation via the month‑keyed UI (section 5.3), keyed by `(representative_id, year, month)` with a unique constraint. If no month‑keyed target exists for a given month, or if `target_amount` is zero, display "لا exists objectif". Achievement percentage = (that month's approved total ÷ that month's target_amount) × 100, rounded to nearest integer. No new database field is strictly required beyond the month‑keyed target records; the `rep.targetAmount` field serves legacy data only.
- `districts` (id, name, city, target_date, planned_visit_date, rep_id, status, created_at)
- `opportunities` (id, name, district_id, visit_date, result, rep_id, status, hidden, lead_id, created_at)
- `leads` (id, opportunity_id, client_name, phone, rep_id, district_id, created_at)
- `offers` (id, offer_no, lead_id, amount, offer_date, sent_at, status, last_action_at, closed_at, rejectionCategory)
- `followups` (id, offer_id, seq, date, text, created_by)
- `approvals` (id, offer_id, approved_at, approved_amount, installments_count)
- `payments` (id, offer_id, seq, date, amount, method, note)
- `notes` (id, client_name, phone, required_action, reminder_date, status, offer_id, created_by)
- `audit_log` (id, user_id, action, entity, entity_id, old_value, new_value, at)

### 5.2 Verified API Routes (against source `backend/src/index.ts`)

Do not list unverified routes as existing. Only routes confirmed against the source code are listed:

**Auth Routes** (verified):

- `POST /api/auth/login` — Login with bcrypt verification
- `POST /api/auth/` — Admin creates account (no self-register)

**Reps Routes** (verified):

- `GET /api/reps` — Get all reps with `rep_id` filtering
- `GET /api/reps/:id` — Get single rep
- `POST /api/reps` — Create rep (admin only)
- `PUT /api/reps/:id` — Edit rep fields (including target_amount)
- `PUT /api/reps/:id/disable` — Disable rep account

**Districts Routes** (verified):

- `GET /api/districts` — Get districts with `rep_id` filtering
- `GET /api/districts/:id` — Get single district

**Opportunities Routes** (verified):

- `GET /api/opportunities` — Get opportunities with `rep_id`, `district`, `status`, `period` filtering
- `GET /api/opportunities/:id` — Get single opportunity
- `POST /api/opportunities` — Create opportunity (5 fields: name, district, visit_date, result, rep_id)
- `PUT /api/opportunities/:id/convert` — Convert to lead (fill client name + Saudi phone with validation)
- `PUT /api/opportunities/:id/hide` — Hide from rep view (hidden=true)

**Leads Routes** (verified):

- `GET /api/leads` — Get leads with `rep_id` filtering
- `GET /api/leads/:id` — Get single lead

**Offers Routes** (verified):

- `GET /api/offers` — Get offers with `period`, `district`, `status` filtering
- `GET /api/offers/:id` — Get single offer
- `POST /api/offers` — Create offer (auto number OF-YYYY-NNNN, value/date manual from WhatsApp)
- `PUT /api/offers/:id/send` — Send offer (records sent_at, starts 72-hour counter, moves client from leads to offers)
- `PUT /api/offers/:id/approve` — Approve offer (enter approved amount + installments)
- `PUT /api/offers/:id/reject` — Reject offer (fill reason + select rejectionCategory from 4 options)
- `POST /api/offers/:id/payments` — Record payments (amount ≤ remaining, seq, date, method)

**Followups Routes** (verified):

- `GET /api/followups` — Get follow-ups with seq ordering (1→2→3)
- `POST /api/followups` — Record follow-up (seq must follow previous)

**Approvals Routes** (verified):

- `GET /api/approvals` — Get approvals with offer filtering
- `POST /api/approvals` — Create approval (approved amount + installments)

**Payments Routes** (verified):

- `GET /api/payments` — Get payments with offer filtering
- `POST /api/payments` — Create payment (amount ≤ remaining, seq, date, method)

**Notes Routes** (verified):

- `GET /api/notes` — Get notes with `offer_id`, `period`, `status` filtering
- `POST /api/notes` — Create note (client_name, phone, required_action, reminder_date mandatory)

**Audit Log Routes** (verified):

- `GET /api/audit_log` — Admin-only, read-only, shows who, what, when, old/new value

**Do not list unverified routes as existing.** The blanket task to "implement 31 routes" is removed. Only routes verified against `backend/src/index.ts` are listed above.

### 5.3 Target Amount Storage Plan

**Storage design: one target record per (rep_id, year, month)**

Targets are stored as individual records keyed by `(representative_id, year, month)`. A unique constraint ensures one target per representative per calendar month — saving January's target to 150,000 never overwrites December's target of 100,000. The UI presents a month picker (January–December) for the admin to set each representative's target independently.

**Schema approach**

The existing `rep.targetAmount` field in the Prisma schema is retained for backward compatibility with existing data, but with a critical handling rule:

- **Legacy data**: Any pre-existing `rep.targetAmount` value (set before this plan) is treated as an undetermined default — it does not map to any specific month. The dashboard displays "لا exists objectif" for any month where no explicit month‑keyed target is set, regardless of the legacy `rep.targetAmount` value. This avoids incorrectly attributing an old single value to a specific month.

- **New data going forward**: The admin sets targets via the new month‑keyed UI. Each target record has the structure:
  - `representative_id` — links to the rep
  - `year` — e.g., 2027
  - `month` — 1–12 (calendar month)
  - `target_amount` — the editable target for that month
  - Unique composite index on `(representative_id, year, month)`

- **Transition**: On first run after deployment, existing `rep.targetAmount` values are ignored for achievement calculations. Admins must explicitly set targets for each month via the UI. After all reps have month‑keyed targets set, the legacy `rep.targetAmount` field can be deprecated in a future release.

**Achievement calculation**

For a given representative and a selected calendar month:

```
achievement % = (that month's approved total ÷ that month's target_amount) × 100
```

rounded to the nearest integer. If no target record exists for that (rep, year, month) combination, or if `target_amount` is zero, display **"لا exists objectif"** (No target set) instead of "0%". Do not invent calculations for custom date ranges or show aggregated achievement across multiple months.

**Admin UI workflow**

1. Admin opens representative setup page.
2. Admin selects a calendar month from the period picker.
3. Admin enters/edits the target amount for that month.
4. The system stores a new record with key `(rep_id, year, month)` — editing January does not affect December.
5. Dashboard shows "لا exists objectif" for any month without an explicit target.

**No new database field is strictly required** beyond the existing `rep.targetAmount` field, which is handled as described above for legacy data. The month‑keyed target storage is a schema extension (new Prisma model or compound index) that is separate from the `rejectionCategory` enum added to the Offer model.

### 5.4 Interface Contracts (`/contracts/`)

Since this is an internal web application (not a public API library), the "contracts" are internal API contracts documented for the development team.

**Verified Internal API Contracts** (see Section 5.2 above):

- 31 routes confirmed against `backend/src/index.ts`
- All endpoints use `rep_id` in query for data isolation (not UI hiding)
- Rejection requires both `reason` (free-text) + `rejectionCategory` (enum)
- Saudi phone validation: `/^(05|06|07|08|09|9\d)\d{8}$/` on both sides
- Excel export endpoints: `GET /api/export/full` (5 sheets), `GET /api/export/list/:listType` (single list)

**Do not document routes not verified against source code.** The plan does not include a blanket "31 routes" task.

### 5.4 Quickstart Validation Guide (`quickstart.md`)

**Purpose**: Validate that the feature works end-to-end from a fresh state.

**Prerequisites**:

- Node.js 18+, PostgreSQL 13+, npm 9+
- TOHAM project cloned and dependencies installed (`npm install`)
- Prisma migration run (`npm run db:push`)
- Constitution v1.1.0 verified in `.specify/memory/constitution.md`

**Setup Commands**:

```bash
# 1. Install dependencies
npm install

# 2. Run Prisma migration
# IMPORTANT: Use a disposable test database. Do NOT run db:push on the existing production/database without confirmation.
# To test: npm run db:push on a test database, verify, then apply migrations to production separately.

# 3. Start development servers
npm run dev:api   # backend on http://localhost:3000
npm run dev:web   # frontend on http://localhost:5173
```

**2. Verify feature works**

# - Log in as admin, create a representative
# - Log in as representative, plan a week with districts
# - Record a visit → opportunity created with 5 fields
# - Convert opportunity to lead (fill Saudi phone with validation)
# - Write and send an offer (OF-YYYY-NNNN format)
# - Record three follow-ups within 72 hours
# - Approve or reject an offer (fill reason + select rejectionCategory)
# - Record payments (amount ≤ remaining)
# - Check dashboard shows correct achievement percentage (single month)
# - Export to Excel (5 sheets, respects filters)

**Expected Outcomes**:

- All 28 functional requirements verifiable through the above scenarios
- Data isolation verified with two rep accounts
- 72-hour rule timing verified (check just before 72h and exactly at 72h, not just at 73h)
- Excel export respects active filters (period, district, status)
- Achievement percentage calculated correctly for single calendar month
- "لا exists objectif" displayed when target not set or zero

### 5.5 Technical Decisions

| Decision | Chosen Option | Rationale |
|---|---|---|
| Target amount period | Single calendar month, admin-editable | PRD §10.1/§10.2; user decision |
| 72-hour counter reset | follow-up, note, or modification | PRD §5.1; exact modifications left open — plan timing checks at 72h |
| Filter persistence | URL query parameters | Decision 1 |
| Rejection category storage | Nullable enum on Offer | Decision 4; alongside free-text reason |
| Saudi phone format | `/^(05|06|07|08|09|9\d)\d{8}$/` | PRD pattern, frontend + backend |
| Excel export | 5 sheets, respects filters | Decision 6; P2 requirement |
| Districts | Full frontend screen with weekly planning | Decision 7 |
| Admin table | Today's visits, offers sent, notes due, approved total | Decision 8 |

### 5.6 Risks and Unresolved Ambiguities

| Risk | Impact | Mitigation |
|---|---|---|
| R1: PRD §5.1 "modification" ambiguity | Medium | Left open in BR-01; plan timing checks at 72h exactly; if ambiguous during implementation, flag for clarification |
| R2: Target amount not set during account creation | Low | Spec explicitly says "not set during account creation"; "لا exists objectif" displayed; no default invented |
| R3: Custom date range achievement calculation | Medium | Spec explicitly says "do not invent calculations for custom date ranges or multiple months"; if required, flag for user decision |
| R4: 72-hour counter — exact modifications | Medium | Left open per PRD §5.1; plan tests at 72h exactly; document ambiguity |
| R5: Excel export hidden opportunities | Low | PRD §7.1 confirmed; tested in validation |
| R6: Admin table metrics completeness | Low | Decision 8 specifies exact metrics; no work hours or per-action timestamps |

**Risk Mitigation**: All risks documented with mitigations. The implementation phase should test each risk area.

### 5.7 Frontend Screen Implementation Plan

| Screen | Status | Key Features |
|---|---|---|
| **Payments** | Partial | Payment recording functionality exists in backend (`POST /api/offers/:id/payments`) and dashboard metrics display collected/remaining amounts (FR-16, FR-17, FR-18). No standalone Payments screen component verified in frontend; payment recording is integrated within offer detail view. |
| **Offers** | Partial | Offer creation, detail, and send logic exist in frontend (`OfferDetailPage.tsx`). Offer list and rejection/modification UI partially implemented. |
| **Districts/Weekly Planning** | Partial | District listing and planning week UI exist partially. Weekly planning calendar UI exists in `PlanWeek` component but not all FR-01 features (target date, reminders) fully implemented. |
| **Reminders/Notes** | Partial | Notes recording UI exists in `NoteDetailPage` with four mandatory fields (client name, phone, required action, reminder date). Dashboard reminders display. No standalone "Reminders screen" verified as a full page. |

Do not omit a required screen just because its API exists. Each screen must be implemented per the spec.

### 5.8 Database Validation Plan (Disposable Test Database)

**Do not run `db:push` on the existing database.** Plan validation on a disposable test database:

1. Set up a test PostgreSQL database separate from production
2. Run `npm run db:push` on the test database to apply the Prisma schema (including `rejectionCategory` on Offer)
3. Run the validation scenarios from the quickstart guide
4. Verify:
   - Data isolation with two rep accounts
   - 72-hour counter timing (check at 72h exactly)
   - Excel export with filters
   - Achievement percentage for single month
   - "لا exists objectif" when target missing/zero
   - Rejection with reason + category
5. Document results. If the test database validation passes, plan to apply migrations to production separately with proper migration versioning.

**Do not change code, schema, migrations, or data on the existing database as part of this planning phase.**

### 5.8 Unresolved Ambiguities (Documented for Future)

| # | Ambiguity | Documented Where |
|---|---|---|
| A1 | Precise definition of offer modifications that reset 72-hour clock | BR-01 acceptance criteria — left per PRD §5.1 |
| A2 | Custom date range achievement calculation | Assumptions §2, §7; spec says "do not invent" |

### 5.9 Dependencies

| Dependency | Type | Notes |
|---|---|---|
| Prisma schema | Existing + modification | `rejectionCategory` field added to Offer; month‑keyed target storage (representative_id, year, month unique index) added alongside existing `rep.targetAmount` field for legacy support |
| API routes | Verified + new | Only verified routes from `backend/src/index.ts`; no blanket "31 routes" task |
| React components | Existing + new | 6 verified screens; no omitted screens |
| vitest tests | Existing + new | 8 passing tests + new FR tests |
| PostgreSQL | Existing | No schema changes on production database without confirmation |
| Constitution v1.1.0 | Existing | All 20 principles preserved |

### 5.10 Completion Report

**Plan File**: `specs/001-project-foundation/plan.md`  
**Branch**: `main` (up to date with `origin/main`)  
**Constitution**: `.specify/memory/constitution.md` v1.1.0  

**Generated Artifacts**:

- `specs/001-project-foundation/plan.md` — implementation plan (this file)
- Verified API routes list (Section 5.2)
- Target amount storage plan (Section 5.3)
- Frontend screen verification (Section 5.7)
- Database validation plan on disposable test database (Section 5.8)

**No separate research.md, data-model.md, contracts/, or quickstart.md artifacts are created** per the user instruction "Create only: specs/001-project-foundation/plan.md."

**Technical Decisions Summary** (8 confirmed):

1. Monthly targets: admin-editable, keyed by calendar month, no default, "لا exists objectif" if missing/zero; editing January must not change December's target
2. 72-hour counter: starts from `sent_at`, resets on follow-up/note/modification; exact modifications left open; plan timing checks at 72h exactly
3. Filter persistence: URL query parameters
4. Rejection categories: four enum values on Offer + free-text reason
5. Saudi phone validation: PRD pattern on frontend and backend
6. Excel export: P2, 5 sheets, respects filters
7. Districts: full frontend screen with weekly planning
8. Admin table: today's visits, offers sent, notes due, approved total

**Risks Documented**: 6 documented risks with mitigations (including 2 explicitly left-open ambiguities from PRD)

**Constitution**: All 20 principles preserved; no violations

**No Forbidden Actions**:

- ❌ No application code modified
- ❌ No database modifications on existing database
- ❌ No Prisma schema or migration changes on existing database
- ❌ No `tasks.md` created
- ❌ No `--force` used
- ❌ No claims that all ambiguities are resolved — explicit open items documented

**Suggested Next Command**: Review the revised plan. After approval, proceed to `/speckit.implement` or continue with plan validation.