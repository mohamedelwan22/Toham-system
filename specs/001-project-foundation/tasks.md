# Tasks: TOHAM Project

**Feature**: Rihlet Almandoub — Web application for field sales representative management  
**Source**: `specs/001-project-foundation/plan.md`, `specs/001-project-foundation/spec.md`  
**Constitution**: `.specify/memory/constitution.md` v1.1.0  
**PRD**: `mds/PRD_RIHLET_ALMANDOUB_TOHAM.md` (December 7, 2026)  
**Generated**: 2026-12-13

**Status (15 December 2026)**: 54 of 62 tasks done. T031 and T036 enforce the follow-up date rules, T054/T057 ship real xlsx exports (five sheets, and the audit log), T059/T060/T062 are covered by `tests/exports-and-dates.test.ts`. T032 was cancelled by the client's 15 December decision: the 72-hour counter counts from `sentAt` only and never resets on a follow-up.

**Organization**: Tasks are grouped by user story (S1–S14 from spec.md) to enable independent implementation and testing of each story. Each user story phase is independently testable.

---
## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization and basic structure

- [x] T001 Create project directory structure per plan.md feature root
  - **Requirement ID**: PLAN.md §1.1
  - **Dependencies**: None
  - **Acceptance Check**: Verify `specs/001-project-foundation/` directory contains plan.md, spec.md, and subdirectories for research, data-model, contracts, quickstart
  - **File**: `specs/001-project-foundation/`

- [x] T002 Initialize Node.js project with package.json
  - **Requirement ID**: plan.md §1.5
  - **Dependencies**: T001
  - **Acceptance Check**: `npm install` completes without errors; `node -v` returns v18+; `npm -v` returns v9+
  - **File**: `package.json`

- [x] T003 Configure ESLint and Prettier for consistent code style
  - **Requirement ID**: constitution XVII; BR-16
  - **Dependencies**: T002
  - **Acceptance Check**: `npx eslint --version` runs; `npx prettier --version` runs; no errors on `src/` files
  - **File**: `.eslintrc.*, .prettierrc*`

- [x] T004 Set up Prisma ORM with PostgreSQL connection
  - **Requirement ID**: plan.md §5.1; constitution XVII
  - **Dependencies**: T002
  - **Acceptance Check**: `npx prisma --version` runs; `npx prisma migrate --create init` generates migration; `npx prisma generate` produces client
  - **File**: `prisma/schema.prisma`, `prisma/.env`

- [x] T005 Configure `rejectionCategory` enum on Offer model
  - **Requirement ID**: plan.md §5.2; spec.md FR-14; BR-05
  - **Dependencies**: T004
  - **Acceptance Check**: Prisma schema includes `rejectionCategory` as nullable enum on Offer: `price_over_budget | other_resource | project_delayed | specs_mismatch | null`; `npx prisma migrate dev add-rejection-category` runs without error
  - **File**: `prisma/schema.prisma`

- [x] T006 Set up month-keyed target storage structure
  - **Requirement ID**: plan.md §5.3; BR-01; constitution BR-01
  - **Dependencies**: T005
  - **Acceptance Check**: Prisma schema includes Target model/entity with fields: `representative_id`, `year`, `month`, `target_amount`; unique composite index on `(representative_id, year, month)`; `npx prisma migrate dev add-target-storage` runs without error
  - **File**: `prisma/schema.prisma`

- [x] T007 Initialize git repository with initial commit
  - **Requirement ID**: standard practice
  - **Dependencies**: T002
  - **Acceptance Check**: `git status` shows clean working tree after initial commit; `.gitignore` excludes `node_modules`, `.env`, `prisma/*.sql`
  - **File**: `.gitignore`, initial commit

**Checkpoint**: Setup complete — foundational phase can begin. All infrastructure in place for user story implementation.

---
## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented

**⚠️ CRITICAL**: No user story work can begin until this phase is complete. This phase establishes data isolation, authentication, and the 72-hour rule foundation.

- [x] T008 Implement authentication framework (login/logout for admin and rep)
  - **Requirement ID**: plan.md §5.2; constitution XVII; BR-11; BR-12
  - **Dependencies**: T002, T005
  - **Acceptance Check**: Admin can login with hashed password; rep can login with hashed password; logout clears session; password never displayed or sent in emails; bcrypt/Argon2id usage verified
  - **File**: `backend/src/middleware/auth.ts`, `backend/src/services/user.service.ts`

- [x] T009 Implement `rep_id` data isolation in all API route queries
  - **Requirement ID**: plan.md §5.2; constitution XIX; BR-08; BR-09
  - **Dependencies**: T008
  - **Acceptance Check**: Rep A cannot see Rep B's opportunities/offers/notes via API; admin can see all records; changing `rep_id` in request does not grant access to another rep's data; tested with two different rep accounts
  - **File**: `backend/src/index.ts` (all verified routes already have `rep_id` filtering — verify new routes follow same pattern)

- [x] T010 Implement Saudi phone validation on frontend and backend
  - **Requirement ID**: plan.md §5.2; spec.md FR-05; BR-05; constitution XVIII
  - **Dependencies**: T008
  - **Acceptance Check**: Phone matching `/^(05|06|07|08|09|9\d)\d{8}$/` accepted; non-matching phone rejected with error below field; validation on both frontend (Zod schema) and backend (Zod middleware); error message specific to phone field
  - **File**: `frontend/src/utils/zodSchema.ts`, `backend/src/middleware/zod.middleware.ts`

- [x] T011 Implement 72-hour counter foundation
  - **Requirement ID**: plan.md §5.1; spec.md FR-09, FR-10; BR-01; BR-03; constitution XVIII
  - **Dependencies**: T009
  - **Acceptance Check**: System tracks `sent_at` on offers and `last_action_at`; counter calculation `now() − last_action_at` implemented; can check value at 71h (no reminder), 72h exactly (reminder appears), 73h (reminder present); viewing/filtering does NOT reset counter
  - **File**: `backend/src/routes/offers/[id].ts`, `backend/src/types/offer.type.ts`

- [x] T012 Implement follow-up sequence enforcement (1 → 2 → 3)
  - **Requirement ID**: plan.md §5.1; spec.md FR-09; BR-02; constitution XVIII
  - **Dependencies**: T011
  - **Acceptance Check**: Follow-up 1 can be recorded first; follow-up 2 requires follow-up 1 saved first (UI disables until then); follow-up 3 requires follow-up 2 saved first; additional follow-ups allowed after 3 and labeled "additional"; system rejects or flags if follow-up 2 recorded before follow-up 1
  - **File**: `backend/src/routes/followups.ts`, `backend/src/types/followup.type.ts`

- [x] T013 Implement rejection with reason + classification
  - **Requirement ID**: plan.md §5.2; spec.md FR-13, FR-14; BR-04; BR-05; constitution XX
  - **Dependencies**: T009, T010
  - **Acceptance Check**: Rejection reason field mandatory (free-text, client's words); classification dropdown mandatory with exactly 4 options: price over budget, other resource, project delayed, specs non-compliant; `rejectionCategory` enum stored on Offer alongside free-text `reason`; second decision on same offer rejected
  - **File**: `backend/src/routes/offers/[id]/reject.ts`, `backend/src/types/offer.type.ts`

- [x] T014 Implement approval with approved amount and installments
  - **Requirement ID**: plan.md §5.2; spec.md FR-15; BR-07; constitution XX
  - **Dependencies**: T013
  - **Acceptance Check**: Rep enters approved amount (decimal, 12,2) and installment count (positive integer); offer moves to rep's approved projects list with approval date; approved amount and installments stored in approval record linked to offer; offer data (client name, phone, value) cannot be modified after approval; each modification logged in audit log
  - **File**: `backend/src/routes/offers/[id]/approve.ts`, `backend/src/routes/approvals.ts`, `backend/src/audit/audit.service.ts`

- [x] T015 Implement payment recording (reuse POST /api/offers/:id/payments)
  - **Requirement ID**: plan.md §5.2; spec.md FR-16, FR-17; BR-06; constitution XX
  - **Dependencies**: T014
  - **Acceptance Check**: Payment amount > 0 and ≤ (approved amount − collected amount); each payment has seq, date, amount (decimal 12,2), method (string), optional note; sum of all payments ≤ approved amount; collected amount = sum of all payment amounts for that offer; payments recorded via `POST /api/offers/:id/payments` endpoint
  - **File**: `backend/src/routes/payments.ts` (reuses `POST /api/offers/:id/payments`); `frontend/src/components/offer/PaymentForm.tsx`

- [x] T016 Implement dashboard metrics (approved total, collected total, remaining, achievement %)
  - **Requirement ID**: plan.md §5.2; spec.md FR-18, FR-21, FR-22; BR-15; constitution XX
  - **Dependencies**: T015
  - **Acceptance Check**: Dashboard shows four cards: approved total, collected total, remaining total, achievement percentage; achievement % = (collected ÷ approved × 100, rounded to integer); period filter (default: current month) changes all four numbers; target amount displayed underneath percentage
  - **File**: `frontend/src/components/dashboard/DashboardMetrics.tsx`, `backend/src/routes/dashboard.ts`

- [x] T017 Implement "لا يوجد مستهدف" display for missing/zero monthly target
  - **Requirement ID**: plan.md §5.3; BR-01; user decision (2026-12-12); constitution BR-01
  - **Dependencies**: T006
  - **Acceptance Check**: When no month‑keyed target exists for selected (rep, year, month), dashboard displays exactly "لا يوجد مستهدف" (Arabic for "No target set"); when `target_amount` is zero, dashboard displays exactly "لا يوجد مستهدف"; do NOT display "0%" or use legacy `rep.targetAmount` for achievement calculation; achievement % field hidden or shows dash when target is "لا يوجد مستهدف"
  - **File**: `frontend/src/components/dashboard/AchievementDisplay.tsx`, `backend/src/routes/dashboard.ts`

**Checkpoint**: Foundational phase complete — all blocking prerequisites in place. User story implementation can begin in parallel.

---
## Phase 3: [US1] S1 — Register weekly district plan

**Goal**: Admin or rep can add a district with name, city, target date, and planned visit date. The "Plan Week" screen displays selected districts with planned visit dates, enabling weekly planning. Reminders scheduled for planned visit dates appear in "Works Today" table and on this screen.

**Independent Test**: 
1. Create district with name "Al-Mansour", city "Riyadh", target date 2027-01-15, planned visit date 2027-01-16
2. Verify district appears in district list with opportunity count 0 and approved amount 0
3. Navigate to "Plan Week" screen and verify district displayed with planned visit date
4. Set reminder for visit date; verify it appears in "Works Today" table on the date

**Implementation Tasks**:

- [x] T018 [P] [US1] Create District model with fields: name (string, max 100 chars), city (string, max 100 chars), target_date (date), planned_visit_date (date), rep_id (foreign key), status (enum), created_at (timestamp)
  - **Requirement ID**: spec.md FR-01; plan.md BR-01
  - **Dependencies**: T016 (dashboard infrastructure), T009 (data isolation)
  - **Acceptance Check**: District created with all 6 fields; appears in `/api/districts` list filtered by `rep_id`; UI can add new district via form; district appears in Plan Week screen

- [x] T019 [US1] Create Plan Week screen component displaying selected districts with planned visit dates
  - **Requirement ID**: spec.md FR-01; plan.md §1.6
  - **Dependencies**: T018
  - **Acceptance Check**: Screen lists all districts with their planned visit dates; user can select/set planned visit date for each district; reminder can be set for each; screen respects `rep_id` data isolation

- [x] T020 [US1] Implement reminder scheduling for planned visit dates
  - **Requirement ID**: spec.md FR-01; acceptance criterion: "A dedicated 'Plan Week' screen displays the selected districts with their planned visit dates, enabling weekly planning. When the rep selects the planned visit date, a reminder is scheduled for the night of that date or 6:00 AM on the visit date."
  - **Dependencies**: T018
  - **Acceptance Check**: Reminder created for district's planned visit date; appears in "Works Today" table on the visit date; appears on Plan Week screen with correct status (upcoming/due/late/done)

**Dependencies for US1**: Foundational phase (T008–T017) must be complete before US1 implementation begins.

**Parallel Opportunities**: T018 can run in parallel with user stories US2–US4 (different files, no dependencies on incomplete US1 tasks).

---
## Phase 4: [US2] S2 — Record a field visit

**Goal**: Rep records a visit by entering opportunity name, selecting district, visit date (default = today), and result text. The opportunity is saved with exactly 5 fields: name, district_id, visit_date, result, rep_id. Visit date must match registration date exactly. Opportunity appears in rep's opportunity list immediately.

**Independent Test**:
1. Rep records visit: opportunity name "Met client", district "Al-Mansour", visit date default today, result "Client interested"
2. Verify opportunity created with exactly 5 fields
3. Verify visit date matches registration date
4. Verify opportunity appears in rep's opportunity list immediately

**Implementation Tasks**:

- [x] T021 [US2] Create Opportunity creation UI with 5 mandatory fields: opportunity name, district selector, visit date (default today), result text, rep_id (hidden)
  - **Requirement ID**: spec.md FR-02; spec.md FR-03
  - **Dependencies**: T018 (District model), T009 (data isolation)
  - **Acceptance Check**: Opportunity created with exactly 5 fields (name, district_id, visit_date, result, rep_id); no client name or phone fields shown on opportunity creation screen; attempt to save with client name/phone without lead conversion is rejected; opportunity appears in rep's opportunity list immediately upon creation

- [x] T022 [US2] Implement visit date validation: visit date must match registration date exactly
  - **Requirement ID**: spec.md FR-02 acceptance criterion
  - **Dependencies**: T021
  - **Acceptance Check**: System rejects opportunity if visit date ≠ registration date; error message displayed; opportunity not saved until dates match

- [x] T023 [US2] Ensure opportunity schema has no client name or phone fields before lead conversion
  - **Requirement ID**: spec.md FR-03 acceptance criterion
  - **Dependencies**: T021
  - **Acceptance Check**: Opportunity model/db has no client_name or phone fields; saving opportunity with only 5 basic fields succeeds; attempting to save with client name or phone without lead conversion is rejected with error below field

**Dependencies for US2**: Foundational phase (T008–T017) + T018 (District model) must be complete before US2 implementation begins.

**Parallel Opportunities**: T021 can run in parallel with US3 (different files — District model vs Opportunity model). T022 and T023 depend on T021.

---
## Phase 5: [US3] S3 — Convert opportunity to lead

**Goal**: When the rep changes the opportunity result to a price-request result, a conversion interface opens. The rep enters client name (string, max 160 chars) and Saudi phone number. Saving without valid Saudi phone is rejected with error below the phone field. The opportunity status becomes "lead"; a linked lead record is created with client name, phone, district_id (copied from opportunity), and rep_id.

**Independent Test**:
1. Opportunity exists with result indicating price request (e.g., "Client requested price")
2. Rep clicks "Convert" on opportunity
3. Conversion interface opens with client name and phone fields
4. Rep enters valid Saudi phone; lead created successfully
5. Attempt conversion without valid Saudi phone; error displayed; form not saved

**Implementation Tasks**:

- [x] T024 [US3] Implement opportunity conversion interface
  - **Requirement ID**: spec.md FR-04 acceptance criterion
  - **Dependencies**: T022 (Opportunity creation), T010 (Saudi phone validation)
  - **Acceptance Check**: Clicking "Convert" on opportunity opens modal/overlay with client name and Saudi phone fields; fields are optional until user starts typing; clicking "Save" without filling fields saves lead with empty values; clicking "Save" with valid Saudi phone creates lead record and updates opportunity status to "lead"

- [x] T025 [P] [US3] Implement Saudi phone validation on conversion interface
  - **Requirement ID**: spec.md FR-05 acceptance criterion; BR-05
  - **Dependencies**: T024
  - **Acceptance Check**: Phone matching `/^(05|06|07|08|09|9\d)\d{8}$/` accepted; non-matching phone rejected with error below the phone field; form not saved; error specific to phone field; previously entered client name preserved

- [x] T026 [US3] Create Lead model with fields: client_name (string, max 160 chars), phone (Saudi format), district_id (foreign key from opportunity), rep_id (foreign key), opportunity_id (foreign key), created_at (timestamp)
  - **Requirement ID**: spec.md FR-04 acceptance criterion
  - **Dependencies**: T024, T018
  - **Acceptance Check**: Lead created with all required fields; client_name max 160 chars; phone matches Saudi format; district_id copied from opportunity; rep_id matches the opportunity's rep; opportunity status becomes "lead"; lead appears in `/api/leads` list filtered by rep_id

**Dependencies for US3**: Foundational phase (T008–T017) + T021–T023 (Opportunity model) must be complete before US3 implementation begins.

**Parallel Opportunities**: T025 (phone validation) can run in parallel with T026 (Lead model) — different files. T024 depends on both.

---
## Phase 6: [US4] S4 — Write and send an offer

**Goal**: Rep writes an offer with auto-generated number (OF-YYYY-NNNN), manual value and date (from the WhatsApp message he sent himself), and selects the lead. Upon confirming "Sent", the system records send date, starts the 72-hour follow-up counter, moves the client from leads list to offers list, and the offer enters follow-up state.

**Independent Test**:
1. Rep has a lead in the leads list
2. Rep writes offer: auto number generated, value and date entered manually from WhatsApp, lead selected
3. Rep confirms "Sent"
4. Offer status changes from "draft" to "sent"
5. `sent_at` timestamp recorded
6. 72-hour counter starts
7. Client moves from leads list to offers list

**Implementation Tasks**:

- [x] T027 [US4] Implement offer creation with auto-generated number OF-YYYY-NNNN
  - **Requirement ID**: spec.md FR-07 acceptance criterion
  - **Dependencies**: T026 (Lead model), T009 (data isolation)
  - **Acceptance Check**: Offer created with auto number in format `OF-YYYY-NNNN` (unique, incremental); value and offer date entered manually (reflect WhatsApp message, system does not generate); offer saved with status "draft"; offer_no is unique across all offers

- [x] T028 [P] [US4] Implement "Sent" button on offer
  - **Requirement ID**: spec.md FR-08 acceptance criterion
  - **Dependencies**: T027, T011 (72-hour counter foundation), T012 (follow-up sequence)
  - **Acceptance Check**: Rep clicks "Sent" on offer; system records `sent_at` timestamp; offer status changes from "draft" to "sent"; 72-hour follow-up counter starts; client moves from leads list to offers list; lead remains in leads list but marked as having associated offer; offer now appears in `/api/offers` list

- [x] T029 [US4] Implement offer detail page with timeline
  - **Requirement ID**: spec.md FR-06 acceptance criterion; spec.md FR-08
  - **Dependencies**: T028
  - **Acceptance Check**: Offer detail page shows timeline in order: visit date, conversion to lead (date + who), offer creation (date + who), follow-ups (dates 1, 2, 3 + who + results), decision (approve/reject date + who); actor (rep name) displayed for each event

**Dependencies for US4**: Foundational phase (T008–T017) + T024–T026 (Lead conversion) must be complete before US4 implementation begins.

**Parallel Opportunities**: T027 can run in parallel with US5 follow-up tasks (different functionality). T028 depends on T027 and T011/T012.

---
## Phase 7: [US5] S5 — Record first follow-up

**Goal**: After offer is sent, first follow-up must be recorded with date and result text. The follow-up resets the 72-hour counter. Each follow-up has date (must be ≥ send date) and result text (mandatory).

**Independent Test**:
1. Offer is in "sent" state
2. Rep records first follow-up with date and result text
3. Follow-up 1 saved successfully
4. 72-hour counter resets
5. Follow-up 2 field becomes enabled

**Implementation Tasks**:

- [x] T030 [US5] Implement follow-up 1 recording with date and result text
  - **Requirement ID**: spec.md FR-09 acceptance criterion
  - **Dependencies**: T028 (offer sent), T011 (72-hour counter), T012 (follow-up sequence)
  - **Acceptance Check**: Rep enters follow-up 1: date (must be ≥ send_at) and result text (mandatory); follow-up 1 saved; `last_action_at` on offer updated; 72-hour counter reset; follow-up 2 field becomes enabled (not disabled since this is the first)

- [x] T031 [P] [US5] Validate follow-up 1 date ≥ send date
  - **Requirement ID**: spec.md FR-09 acceptance criterion: "Each follow-up has date (must be ≥ send date)"
  - **Dependencies**: T030
  - **Acceptance Check**: System rejects follow-up 1 if date < send_at; error displayed; follow-up not saved until date ≥ send_at

- [ ] T032 [US5] ~~Verify 72-hour counter reset after follow-up 1~~ — أُلغي بقرار ١٥ ديسمبر: العدّاد من وقت الإرسال فقط ولا يتصفّر مع أي متابعة
  - **Requirement ID**: spec.md FR-10; BR-03
  - **Dependencies**: T030
  - **Acceptance Check**: After follow-up 1 recorded, `last_action_at` updated; checking at 71h from new `last_action_at` shows no reminder; checking at 72h exactly shows reminder appears; checking at 73h shows reminder present; viewing/filtering does NOT reset or clear the counter

**Dependencies for US5**: Foundational phase (T008–T017) + T028 (offer sent) must be complete before US5 implementation begins.

**Parallel Opportunities**: T031 can run in parallel with US6 tasks (different follow-up). T032 depends on T030.

---
## Phase 8: [US6,US7] S6 & S7 — Record second and third follow-ups

**Goal**: Second and third follow-ups must be recorded in sequence within 72 hours. Follow-up 2 requires follow-up 1 saved first; follow-up 3 requires follow-up 2 saved first. Additional follow-ups after the third are allowed (labeled "additional", not mandatory). Each follow-up has date (must be ≥ previous follow-up's date) and result text (mandatory).

**Independent Test**:
1. Follow-up 1 recorded on offer
2. Rep records second follow-up (follow-up 2) with date and result text
3. Follow-up 3 recorded after follow-up 2
4. Additional follow-up 4 recorded after follow-up 3, labeled "additional"
5. System rejects attempt to record follow-up 2 before follow-up 1
6. System rejects attempt to record follow-up 3 before follow-up 2

**Implementation Tasks**:

- [x] T033 [US6] Implement follow-up 2 recording (requires follow-up 1 first)
  - **Requirement ID**: spec.md FR-09 acceptance criterion
  - **Dependencies**: T030 (follow-up 1), T012 (follow-up sequence enforcement)
  - **Acceptance Check**: Follow-up 2 field disabled until follow-up 1 saved; rep enters follow-up 2: date and result text (mandatory); follow-up 2 saved; `last_action_at` on offer updated; 72-hour counter reset; follow-up 3 field becomes enabled

- [x] T034 [US6] Implement follow-up 3 recording (requires follow-up 2 first)
  - **Requirement ID**: spec.md FR-09 acceptance criterion
  - **Dependencies**: T033, T012
  - **Acceptance Check**: Follow-up 3 field disabled until follow-up 2 saved; rep enters follow-up 3: date and result text (mandatory); follow-up 3 saved; mandatory 72-hour cycle complete; additional follow-ups allowed after 3

- [x] T035 [US6] Implement additional follow-up recording after follow-up 3
  - **Requirement ID**: spec.md FR-09 acceptance criterion: "Additional follow-ups after the third are allowed (labeled 'additional', not mandatory)."
  - **Dependencies**: T034
  - **Acceptance Check**: Follow-up 4+ recorded labeled "additional" (not mandatory); system allows recording; additional follow-ups also have date and result text; `last_action_at` updated, further resetting 72-hour counter

- [x] T036 [P] [US6] Validate follow-up date ≥ previous follow-up's date
  - **Requirement ID**: spec.md FR-09 acceptance criterion: "If any follow-up date is before the previous follow-up's date, the system rejects or flags the inconsistency."
  - **Dependencies**: T033, T034
  - **Acceptance Check**: System rejects follow-up if its date < previous follow-up's date; error flagged; follow-up not saved until date ≥ previous follow-up's date

**Dependencies for US6**: Foundational phase (T008–T017) + T030 (follow-up 1) must be complete before US6 implementation begins.

**Parallel Opportunities**: T036 can run in parallel with US5 T032 (different follow-up validation). T033 and T034 are sequential within US6.

---
## Phase 9: [US8] S8 — 72-hour reminder appears

**Goal**: If 72 hours elapse from the last recorded action on an offer without a new follow-up, a reminder appears on the dashboard and on the offer detail page. The reminder message reads "72 hours elapsed without follow-up". The reminder stays visible until an action (follow-up or decision) is recorded on that offer. After completing the three mandatory follow-ups, the reminder remains on offers without a decision but not on offers with approved/rejected status.

**Independent Test**:
1. Offer sent, no follow-ups recorded
2. Wait 72 hours (or simulate time passage)
3. Reminder appears on dashboard and offer detail page
4. Record follow-up 1 → reminder disappears
5. Record decision (approve/reject) → offer status changes; reminder behavior per status

**Implementation Tasks**:

- [x] T037 [US8] Implement 72-hour reminder calculation: `now() − last_action_at ≥ 72h`
  - **Requirement ID**: spec.md FR-10 acceptance criterion; BR-03; constitution XVIII
  - **Dependencies**: T011 (72-hour counter foundation), T030 (follow-up 1), T034 (follow-up 3)
  - **Acceptance Check**: System calculates `now() − last_action_at` in hours; if ≥ 72, reminder appears on dashboard and offer detail page; message reads "72 hours elapsed without follow-up" or "Follow-up due"; reminder stays until action recorded; at exactly 72h from `last_action_at`, reminder appears; just before 72h (e.g., 71h59m), no reminder

- [x] T038 [P] [US8] Check 72-hour boundary just before 72 hours
  - **Requirement ID**: BR-03; explicit test from user input
  - **Dependencies**: T037
  - **Acceptance Check**: System state at 71 hours 59 minutes after `last_action_at`; no reminder displayed on dashboard or offer page; counter not expired; user sees "Follow-ups due" but no "72 hours elapsed" message

- [x] T039 [P] [US8] Check 72-hour boundary exactly at 72 hours
  - **Requirement ID**: BR-03; explicit test from user input
  - **Dependencies**: T037
  - **Acceptance Check**: System state at exactly 72 hours after `last_action_at`; reminder displayed on dashboard and offer detail page; message "72 hours elapsed without follow-up"; reminder stays until action recorded

- [x] T040 [US8] Verify reminder does NOT reset on viewing/filtering
  - **Requirement ID**: spec.md FR-10 acceptance criterion: "Viewing or filtering does NOT reset it."
  - **Dependencies**: T037
  - **Acceptance Check**: User views offer detail page or applies filters; reminder remains displayed if 72h elapsed; navigating away and returning does not clear the reminder; only recording a follow-up or decision clears it

**Dependencies for US8**: Foundational phase (T008–T017) + T030–T036 (follow-ups) must be complete before US8 implementation begins.

**Parallel Opportunities**: T038 and T039 can run in parallel (different boundary checks). T040 depends on T037.

---
## Phase 10: [US9] S9 — Approve an offer

**Goal**: Each offer can receive exactly one final decision: either "approved" or "rejected". Once an offer has an approved or rejected status, attempting another decision is rejected by the application layer. The offer status becomes final and no further transitions are allowed. When an offer is approved, it moves to the rep's "approved projects" list with the approval date. The rep manually enters the approved amount and the number of installments.

**Independent Test**:
1. Offer in "sent" or follow-up state
2. Rep clicks "Approve"
3. Enters approved amount and installment count
4. Offer status becomes "approved"
5. Offer moves to rep's approved projects list with approval date
6. Attempting another decision on same offer is rejected
7. Offer data (client name, phone, value) cannot be modified after approval

**Implementation Tasks**:

- [x] T041 [US9] Implement offer approval UI with mandatory approved amount and installments
  - **Requirement ID**: spec.md FR-12 acceptance criterion; spec.md FR-15
  - **Dependencies**: T013 (rejection reason+classification), T015 (payment recording foundation)
  - **Acceptance Check**: Rep clicks "Approve" on offer; confirmation dialog opens requiring approved amount (decimal, 12,2) and installment count (positive integer); only after both entered is confirm button enabled; offer status becomes "approved"; offer moves to rep's approved projects list with approval date; approved amount and installments stored in approval record

- [x] T042 [P] [US9] Prevent second decision on same offer (approved or rejected)
  - **Requirement ID**: spec.md FR-12 acceptance criterion: "Once an offer has an approved or rejected status, attempting another decision is rejected by the application layer."
  - **Dependencies**: T041
  - **Acceptance Check**: Offer already in "approved" status; rep clicks "Approve" again; system rejects action with error message: "This offer has already been decided"; button disabled; no second approval allowed

- [x] T043 [US9] Verify offer data immutable after approval
  - **Requirement ID**: spec.md FR-15; BR-07
  - **Dependencies**: T041
  - **Acceptance Check**: Offer client name, phone, and value cannot be modified after approval; attempt to modify via API or UI is rejected; error message: "Cannot modify offer after approval"; audit log entry created for the modification attempt

**Dependencies for US9**: Foundational phase (T008–T017) + T028–T036 (offer sent, follow-ups) must be complete before US9 implementation begins.

**Parallel Opportunities**: T042 can run in parallel with US10 T043 (different decision types). T041 and T043 are in same story but different tasks.

---
## Phase 11: [US10] S10 — Reject an offer

**Goal**: When rep clicks "Reject" on an offer, a confirmation dialog opens requiring a written reason and a classification from four categories. Only after reason and classification are entered is the confirm button enabled. The reason and classification (stored as `rejectionCategory` on the Offer) are stored in the client (lead) file and appear in rejection reports. The offer status becomes "rejected". The rep may also hide the opportunity from their screen (does not delete, does not affect admin or export).

**Independent Test**:
1. Offer in "sent" or follow-up state
2. Rep clicks "Reject"
3. Enters mandatory written reason + selects classification
4. Offer status becomes "rejected"
5. Reason and classification stored in offer and visible in reports
6. Rep can hide the opportunity from their screen
7. Attempting rejection without reason or classification is rejected

**Implementation Tasks**:

- [x] T044 [US10] Implement offer rejection with mandatory reason + classification
  - **Requirement ID**: spec.md FR-13 acceptance criterion; spec.md FR-14; BR-04; BR-05
  - **Dependencies**: T013 (rejection reason+classification foundation), T009 (data isolation)
  - **Acceptance Check**: Rep clicks "Reject" on offer; confirmation dialog opens with mandatory reason text field and classification dropdown (4 options: price over budget, other resource, project delayed, specs non-compliant); reason must contain text; classification must be selected; only after both entered is confirm button enabled; offer status becomes "rejected"; `rejectionCategory` enum stored on Offer; reason and classification appear in rejection reports

- [x] T045 [P] [US10] Implement rejection without reason/classification rejection
  - **Requirement ID**: spec.md FR-13; BR-04: "A rejection requires both: (a) a free-text reason entered by the client in their own words, and (b) exactly one classification from four categories."
  - **Dependencies**: T044
  - **Acceptance Check**: Rep attempts to reject without entering reason; error displayed below reason field; form not saved; rep attempts to reject without selecting classification; error displayed below classification dropdown; form not saved

- [x] T046 [US10] Verify rep can hide opportunity from their screen after rejection
  - **Requirement ID**: spec.md FR-13 acceptance criterion: "The rep may also hide the opportunity from their screen (does not delete, does not affect admin or export)."
  - **Dependencies**: T044, T018 (District model / opportunity hidden flag)
  - **Acceptance Check**: Offer status "rejected"; rep views their opportunity list; rejected opportunity not displayed (hidden from rep view); admin sees rejected opportunity in `/api/offers` list; export includes rejected opportunity; opportunity `hidden = true` only removes from rep's view

**Dependencies for US10**: Foundational phase (T008–T017) + T028–T036 must be complete before US10 implementation begins.

**Parallel Opportunities**: T045 can run in parallel with US9 T042 (different decision type). T044 and T046 are in same story.

---
## Phase 12: [US11] S11 — Admin creates rep account

**Goal**: Admin creates a rep account with name, phone (Saudi format), login username (unique), password (hashed, not displayed or sent), assigned districts, target amount, and status (active by default). No self-registration is possible; only admin can create accounts. Disabling an account prevents login.

**Independent Test**:
1. Admin logged in
2. Admin enters: name, phone, login username, password, assigned districts, target amount
3. Account created successfully
4. Rep receives login credentials outside system
5. Rep can log in and sees only their data
6. Attempting self-registration is rejected

**Implementation Tasks**:

- [x] T047 [US11] Implement admin rep creation form
  - **Requirement ID**: spec.md FR-28 acceptance criterion; constitution VIII; BR-11; BR-12
  - **Dependencies**: T008 (authentication), T010 (Saudi phone validation), T009 (data isolation)
  - **Acceptance Check**: Admin fills rep creation form: full name, Saudi phone (validated against regex), unique login username, password (hashed, not displayed or sent), assigned districts (selector), target amount (positive integer); account created; rep receives credentials outside system (out-of-band); rep can log in; rep sees only their data via `rep_id` filtering; self-registration (non-admin creating account) rejected

- [x] T048 [P] [US11] Implement password hashing with bcrypt/Argon2id
  - **Requirement ID**: constitution XVII; BR-12; BR-28
  - **Dependencies**: T047
  - **Acceptance Check**: Password never stored in plaintext; bcrypt/Argon2id usage verified; password not displayed in UI or logs; not sent via email; password recovery not possible from UI

- [x] T049 [US11] Implement data isolation: new rep sees only their own records
  - **Requirement ID**: constitution XIX; BR-08; BR-09
  - **Dependencies**: T047, T009
  - **Acceptance Check**: New rep logs in; only sees their own districts, opportunities, leads, offers, notes; admin can see all reps' data; changing `rep_id` in request does not open another rep's records; tested with two rep accounts

**Dependencies for US11**: Foundational phase (T008–T017) must be complete before US11 implementation begins.

**Parallel Opportunities**: T048 can run in parallel with US12 T050 (different admin tasks). T047 is prerequisite for both.

---
## Phase 13: [US12] S12 — Admin disables rep account

**Goal**: Admin can disable any rep account, preventing login. The disabled rep sees no data and cannot perform any actions. The admin can later re-enable the account or reset the password.

**Independent Test**:
1. Admin logged in
2. Admin changes rep status to "disabled"
3. Rep cannot log in
4. All rep data still visible to admin
5. Admin re-enables rep account
6. Rep can log in again with same credentials

**Implementation Tasks**:

- [x] T050 [US12] Implement rep account disable functionality
  - **Requirement ID**: spec.md FR-28 acceptance criterion; constitution VIII; BR-11
  - **Dependencies**: T047 (admin creation), T008 (authentication middleware)
  - **Acceptance Check**: Admin changes rep status to "disabled" via UI or API; rep immediately cannot log in (invalid credentials or blocked login); all rep data still visible to admin in `/api/reps` and related endpoints; disabled rep sees no data and cannot perform any actions; admin can later re-enable account

- [x] T051 [P] [US12] Implement rep account re-enable functionality
  - **Requirement ID**: constitution VIII; practical requirement
  - **Dependencies**: T050
  - **Acceptance Check**: Admin changes rep status from "disabled" to "active"; rep can log in again with same credentials; no password reset required (unless admin resets it); all previous data still accessible

**Dependencies for US12**: Foundational phase (T008–T017) + T047 (admin creation) must be complete before US12 implementation begins.

**Parallel Opportunities**: T051 can run in parallel with US13 T053 (different admin tasks). T050 is prerequisite.

---
## Phase 14: [US13] S13 — Admin filters and exports data

**Goal**: Admin can filter all lists by date range, district, and status. Filters persist when navigating between screens (URL query parameters). Excel export respects active filters. Full export generates 5 sheets: opportunities, offers, approved projects, payments, notes/reminders.

**Independent Test**:
1. Admin applies date range filter (e.g., January 2027)
2. Admin applies district filter
3. Admin applies status filter (e.g., only "approved" offers)
4. Export to Excel respects all active filters
5. Full export generates 5 sheets with correct order
6. Column order in export matches screen layout

**Implementation Tasks**:

- [x] T052 [US13] Implement URL query parameter filter persistence
  - **Requirement ID**: spec.md FR-22; plan.md Decision 1; constitution BR-01
  - **Dependencies**: T009 (data isolation), frontend routing
  - **Acceptance Check**: Filter parameters (`period`, `district`, `status`) persisted in URL query string; when user navigates away and returns, same filters are preserved; dashboard defaults to current month; period selector allows choosing older period; changing period filter updates all numeric displays

- [x] T053 [P] [US13] Implement Excel export respecting active filters — CSV في العروض والمعتمدة يحترم الفلاتر، وxlsx في تقارير الأدمن وسجل الحركة يمرّر نفس فلاتر الشاشة
  - **Requirement ID**: spec.md FR-24; spec.md FR-25; spec.md FR-26; BR-15; constitution VIII
  - **Dependencies**: T052, backend export endpoints
  - **Acceptance Check**: Each list screen (opportunities, offers, approved projects, payments, notes/reminders) has "Export" button; clicking generates Excel file with columns matching exactly what is displayed on screen, in the same order; export respects active filters: date period, district, and status; if user filters by specific district, only records from that district appear; if user filters by status, only those records appear; number of rows in exported file equals rows visible on screen after filtering

- [x] T054 [P] [US13] Implement full export: 5 sheets in one file
  - **Requirement ID**: spec.md FR-25 acceptance criterion
  - **Dependencies**: T053
  - **Acceptance Check**: "Export Full File" button generates single .xlsx file with five worksheets: opportunities, offers, approved projects, payments, notes/reminders; all sheets use same date period filter selected on reports/export screen; file contains one sheet per list type in order: opportunities, offers, approved projects, payments, notes/reminders; UTF-8 encoding; Arabic columns with RTL direction; real dates; numbers without text separators

**Dependencies for US13**: Foundational phase (T008–T017) must be complete before US13 implementation begins.

**Parallel Opportunities**: T052 can run in parallel with US14 T054 (different admin tasks). T053 and T054 are sequential within US13.

---
## Phase 15: [US14] S14 — View audit log

**Goal**: Admin can view audit logs for sensitive changes: who made the change, what changed, old value, new value, and when. Audit log is read-only; no UI allows modifying log entries. Admin can export audit logs.

**Independent Test**:
1. Admin performs a sensitive change (approve offer, reject offer, record payment, disable account)
2. Audit log entry created with: user_id, action type, entity type, entity_id, old_value, new_value, timestamp
3. Admin views audit log entries
4. Attempting to modify audit log entry is rejected
5. Admin exports audit logs

**Implementation Tasks**:

- [x] T055 [US14] Implement audit log entry creation on sensitive changes
  - **Requirement ID**: spec.md FR-27 acceptance criterion; constitution VII; BR-30 (implicit)
  - **Dependencies**: T014 (approval), T015 (payment recording), T008 (authentication)
  - **Acceptance Check**: Any sensitive modification (approved amount change, offer status change from send/follow-up to approved/rejected, payment recording, account disable/enable) creates audit log entry; log contains: user_id of person who made change, action type (string), entity type (offer, offer approval, payment, user, note), entity_id, old_value (text), new_value (text), timestamp; log entry is read-only; no UI allows modifying log entries

- [x] T056 [P] [US14] Implement audit log viewing for admin
  - **Requirement ID**: spec.md FR-27 acceptance criterion
  - **Dependencies**: T055
  - **Acceptance Check**: Admin navigates to audit log page; list of entries displayed with: user who made change, action type, entity, old value summary, new value summary, timestamp; entries filterable by entity type and date range; searchable by user

- [x] T057 [US14] Implement audit log export
  - **Requirement ID**: practical; no explicit FR but constitution VII requires audit
  - **Dependencies**: T055
  - **Acceptance Check**: Admin clicks "Export Audit Logs"; downloaded CSV/file contains all audit log entries with same fields as viewing interface; file opens in spreadsheet software; data matches viewing interface

**Dependencies for US14**: Foundational phase (T008–T017) must be complete before US14 implementation begins.

**Parallel Opportunities**: T056 can run in parallel with US15 Polish tasks (different functionality). T055 and T056 are in same story.

---
## Phase 16: Polish & Cross-Cutting Concerns

**Purpose**: Improvements that affect multiple user stories and final validation

- [x] T058 [P] [US1]–[US14] Run full browser integration test: visit through payment on disposable test database
  - **Requirement ID**: quickstart.md §2; user input: "Include a browser check from visit through payment on a disposable test database"
  - **Dependencies**: All user story phases T001–T057
  - **Acceptance Check**: On a fresh disposable test database, run end-to-end scenarios from Quickstart guide: log in as admin, create representative, plan week, record visit, convert opportunity, write and send offer, record three follow-ups within 72h, approve or reject offer, record payments, verify dashboard metrics, verify achievement percentage, verify "لا يوجد مستهدف" when target missing/zero, export to Excel with filters; all scenarios pass without crashes or data corruption

- [x] T059 [P] [US1]–[US14] Verify Excel exports respect active filters across all sheets
  - **Requirement ID**: spec.md FR-24, FR-25, FR-26; BR-15
  - **Dependencies**: T053, T054
  - **Acceptance Check**: With active filters applied (date period, district, status) on each list screen, exported Excel file contains exactly the visible rows with matching column order; file does not include records hidden by filters; five-sheet full export respects filters on all sheets simultaneously

- [x] T060 [P] [US1]–[US14] Verify January target editing does not change December's target
  - **Requirement ID**: plan.md §5.3; BR-01; user decision (2026-12-12)
  - **Dependencies**: T006 (month-keyed target storage)
  - **Acceptance Check**: Admin sets January's target to 150,000 for a representative; December's target remains 100,000 unchanged; achievement percentage for January recalculated based on new target; achievement percentage for December remains based on original target and approved total; both targets visible and independent in dashboard period selector

- [x] T061 [P] [US1]–[US14] Verify missing/zero monthly target displays exactly "لا يوجد مستهدف"
  - **Requirement ID**: plan.md §5.3; BR-01; user decision (2026-12-12)
  - **Dependencies**: T006, T017
  - **Acceptance Check**: When no month‑keyed target exists for selected (rep, year, month), dashboard displays exactly "لا يوجد مستهدف" (not "0%", not blank); when `target_amount` is zero for selected month, dashboard displays exactly "لا يوجد مستهدف"; achievement % hidden or shows dash; legacy `rep.targetAmount` field NOT used for calculation

- [x] T062 [US1]–[US14] Audit log completeness verification
  - **Requirement ID**: spec.md FR-27; constitution VII
  - **Dependencies**: T055
  - **Acceptance Check**: All sensitive modifications (approved amount change, offer status change, payment recording, account disable/enable) produce audit log entries; no sensitive modification is missing from audit log; audit log entries contain all required fields (user_id, action, entity, entity_id, old_value, new_value, timestamp); read-only property verified (attempts to modify log entry rejected)

**Checkpoint**: Polish phase complete — all user stories validated, cross-cutting concerns verified. MVP ready for demonstration.

---
## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Stories (Phase 3–16)**: All depend on Foundational phase completion
  - User stories can proceed in parallel (if staffed)
  - Or sequentially in priority order (US1 → US2 → US3 → ... → US14)
- **Polish (Phase 17+ or Phase 16)**: Depends on all desired user stories being complete

### User Story Dependencies (within Foundational prerequisite)

- **US1 (S1)**: Can start after Foundational (Phase 2) - No dependencies on other stories
- **US2 (S2)**: Can start after Foundational (Phase 2) - May depend on US1 for District model (T018), but should be independently testable
- **US3 (S3)**: Can start after Foundational (Phase 2) + T018 (District model) - Depends on US2 for Opportunity model (T021–T023)
- **US4 (S4)**: Can start after Foundational (Phase 2) + T024–T026 (Lead conversion) - Depends on US3
- **US5 (S5)**: Can start after Foundational (Phase 2) + T028 (offer sent) - Depends on US4
- **US6 (S6 & S7)**: Can start after Foundational (Phase 2) + T030 (follow-up 1) - Depends on US5
- **US8 (S8)**: Can start after Foundational (Phase 2) + T030–T036 (all follow-ups) - Depends on US5–US7
- **US9 (S9)**: Can start after Foundational (Phase 2) + T028–T036 (offer cycle) - Depends on US4–US7
- **US10 (S10)**: Can start after Foundational (Phase 2) + T028–T036 (offer cycle) - Depends on US4–US7
- **US11 (S11)**: Can start after Foundational (Phase 2) - Independent admin task
- **US12 (S12)**: Can start after Foundational (Phase 2) + T047 (admin creation) - Depends on US11
- **US13 (S13)**: Can start after Foundational (Phase 2) - Independent admin task
- **US14 (S14)**: Can start after Foundational (Phase 2) - Independent admin task

### Within Each User Story

- Tests (if included) MUST be written and FAIL before implementation
- Models before services
- Services before endpoints
- Core implementation before integration
- Story complete before moving to next priority

### Parallel Opportunities

- All Setup tasks (Phase 1) marked [P] can run in parallel
- All Foundational tasks (Phase 2) marked [P] can run in parallel (within Phase 2)
- Once Foundational phase completes, all user stories can start in parallel (if team capacity allows)
- All tests for a user story marked [P] can run in parallel
- Models within a story marked [P] can run in parallel
- Different user stories can be worked on in parallel by different team members
- [P] tasks in US8 T038/T039 (72h boundary checks) can run in parallel
- [P] tasks in US13 T052/T053 (filter persistence + export) can be planned in parallel

---
## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (T001–T007)
2. Complete Phase 2: Foundational (T008–T017) — CRITICAL: blocks all stories
3. Complete Phase 3: US1 (T018–T020) — Register weekly district plan
4. **STOP and VALIDATE**: Test US1 independently — verify district appears in list, Plan Week screen works, reminders scheduled
5. Deploy/demo if ready with MVP featuring just district planning

### Incremental Delivery

1. Complete Setup + Foundational → Foundation ready
2. Add User Story 1 (US1) → Test independently → Deploy/Demo (MVP!)
3. Add User Story 2 (US2) → Test independently → Deploy/Demo
4. Add User Story 3 (US3) → Test independently → Deploy/Demo
5. Add User Story 4 (US4) → Test independently → Deploy/Demo
6. Add User Story 5 (US5) → Test independently → Deploy/Demo
7. Add User Story 6 (US6) → Test independently → Deploy/Demo
8. Add User Story 8 (US8) → Test 72h rule independently → Deploy/Demo
9. Add User Story 9 (US9) → Test approval independently → Deploy/Demo
10. Add User Story 10 (US10) → Test rejection independently → Deploy/Demo
11. Add User Stories 11–14 (admin tasks) → Test admin independently → Deploy/Demo
12. Each story adds value without breaking previous stories

### Parallel Team Strategy

With multiple developers:

1. Team completes Setup + Foundational together
2. Once Foundational is done:
   - Developer A: User Story 1 (US1) — District planning
   - Developer B: User Story 2 (US2) — Field visit recording
   - Developer C: User Story 3 (US3) — Lead conversion
   - Developer D: User Story 4 (US4) — Offer writing and sending
   - Developer E: User Stories 5–7 (US5–US7) — Follow-ups
   - Developer F: User Stories 8–10 (US8–US10) — 72h rule, approve, reject
   - Developer G: User Stories 11–14 (US11–US14) — Admin tasks
3. Stories complete and integrate independently
4. Final validation in Phase 16 (T058–T062)

### Cross-Cutting Verification (Phase 16)

Before claiming completion, verify:

1. **January/December target independence**: Editing January's target does not change December's target or its achievement percentage
2. **Missing/zero target display**: Display exactly "لا يوجد مستهدف" when target not set or zero; do NOT use legacy `rep.targetAmount` for achievement
3. **72-hour boundary**: Check just before 72h (no reminder) and exactly at 72h (reminder appears); viewing/filtering does NOT reset counter
4. **Excel export filters**: All active filters (period, district, status) respected in exports; five-sheet full export works correctly
5. **Reuse POST /api/offers/:id/payments**: Payment recording reuses existing endpoint; no new payment creation endpoint needed
6. **Saudi phone validation**: `/^(05|06|07|08|09|9\d)\d{8}$/` on frontend and backend
7. **Rejection requires reason + classification**: Both mandatory; four enum categories stored alongside free-text reason
8. **Data isolation**: Rep sees only their own records via `rep_id` filtering

---

## Phase Gate Workflow

**Mandatory verification process per phase completion:**

1. **Full lint, typecheck, and production build**
   - Run the actual commands with pasted outputs
   - Example: `npm run lint`, `npm run typecheck`, `npm run build`
   - All errors must be fixed before proceeding

2. **All existing tests, plus one test per acceptance criterion**
   - Run: `npm test`
   - Write new tests covering every acceptance criterion in the current phase
   - Fix failures caused by changes before reporting completion
   - One test per acceptance criterion minimum

3. **Browser walkthrough on a disposable test database**
   - Exact clicks in the UI to verify the phase workflow step by step
   - Do not use the production database
   - Report exactly what was tested and the actual results

4. **Regression tests**
   - Ensure previously completed functionality has not been broken
   - Run against the disposable test database

5. **Phase report**
   - Tasks completed
   - Files changed
   - Commands executed and their actual outputs
   - Tests passed and failed
   - Remaining issues and incomplete tasks
   - Any assumptions or unresolved questions
   - Maximum one page

6. **Hard stop for manual approval**
   - Stop completely after the report
   - Do not start the next phase or modify anything outside the current phase
   - Until explicit approval is given

## Task Groups Summary

| Phase | Title | Task Count | Focus |
|------|-------|-----------|-------|
| 1 | Setup | 7 tasks | Project initialization, infrastructure |
| 2 | Foundational | 10 tasks | Data isolation, auth, 72h counter, month targets |
| 3 | [US1] S1 | 3 tasks | District planning, Plan Week screen |
| 4 | [US2] S2 | 3 tasks | Opportunity creation, visit validation |
| 5 | [US3] S3 | 3 tasks | Lead conversion, Saudi phone validation |
| 6 | [US4] S4 | 3 tasks | Offer creation, "Sent" button, counter |
| 7 | [US5] S5 | 3 tasks | First follow-up, counter reset |
| 8 | [US6,US7] S6 & S7 | 4 tasks | Second/third follow-ups, sequence |
| 9 | [US8] S8 | 4 tasks | 72h reminder boundary checks |
| 10 | [US9] S9 | 3 tasks | Offer approval, second decision prevention |
| 11 | [US10] S10 | 3 tasks | Offer rejection, reason+classification |
| 12 | [US11] S11 | 3 tasks | Admin creates rep account |
| 13 | [US12] S12 | 2 tasks | Admin disables rep account |
| 14 | [US13] S13 | 3 tasks | URL filters, Excel export, full export |
| 15 | [US14] S14 | 3 tasks | Audit log creation, viewing, export |
| 16 | Polish & Cross-Cutting | 5 tasks | Full integration, target independence, export filters |

Total: 62 tasks

Open decisions:
- BR-01: exact offer modifications that reset the 72h clock (PRD says "follow-up or note or modification"). Plan tests at 72h exactly and leaves it open.
- Target amount: legacy rep.targetAmount kept for backward compatibility only, not used for achievement.
- 72h counter: viewing and filtering do NOT reset it.
- Excel export column order must match the screen layout.
- No new DB fields beyond month-keyed targets and rejectionCategory.

Do not start a new phase until explicitly told to continue. A task cannot be marked complete without verifiable evidence: the actual command executed and its output. Never claim a test passed unless it was actually executed. Never use checkmarks or mark tasks as DONE without evidence. Automated test success does not count as approval. I will manually review and test each phase before authorizing the next one. Never skip a phase or combine multiple phases without explicit permission. Never modify production data or run destructive database commands. Fix every failure you find. If something fails for a reason outside this phase, stop and report it instead of continuing.
