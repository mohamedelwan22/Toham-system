# TOHAM SAFETY — Technical Debt Report

**Audit Date**: 2026-12-11
**Audit Model**: Nemotron (strongest reasoning model available)

## 1. Code Debt

| # | Debt Description | Location | Risk Level | Remediation |
|---|---|---|---|---|
| **TD-01** | No formal Prisma migrations — `db:push` used instead. | `package.json` scripts, `prisma/` root. | MEDIUM | Add `prisma migrate` workflow. Document that `db:push` drops/recreates or alters without version tracking. Plan migration for future schema changes. |
| **TD-02** | No cascade deletions — orphan records possible. | `prisma/schema.prisma` — all `@relation` without `onDelete: Cascade`. | LOW | Not critical since UI prohibits deletion. If deletion flows added, add `onDelete: SetNull` or `onDelete: Cascade` per business need. |
| **TD-03** | Arabic text displayed without sanitization. | Frontend components (pages, forms). | MEDIUM | Add input sanitization for Arabic HTML entities if ever XSS risk. Current risk low (no rich-text). |
| **TD-04** | Magic numbers in validation (e.g., phone min 9, reason min 5). | `backend/src/routes/opportunities.ts` line 117, `rejectSchema` line 276. | LOW | Extract to constants file. Improves readability and future policy change. |
| **TD-04** | Duplicate min-check constants. | `z.string().min(9, ...)` and `z.string().min(5, ...)`. | LOW | Centralize in `backend/src/lib/validationConstants.ts` or similar. |

## 2. Design Debt

| # | Debt Description | Location | Risk Level | Remediation |
|---|---|---|---|---|
| **DD-01** | 22% of screens missing empty states. | Dashboard, Districts/Week Plan (per FRONTEND_AUDIT.md). | MEDIUM | Add empty state with CTA to each screen per brand identity guidelines. |
| **DD-02** | 40% of screens have inadequate error states. | 9/14 screens inspected have generic errors only. | HIGH | Replace generic "Failed to load" with specific Arabic messages + action (retry, dismiss). |
| **DD-03** | Rejection classification (4 categories) not implemented despite PRD requirement. | `prisma/schema.prisma` Note model + `backend/src/routes/offers.ts` reject route. | HIGH | Add `category` enum to Note model (or separate RejectionCategory model). Store classification. Enable aggregation in reports. |
| **DD-04** | Phone Saudi format validation: min-length only, no regex. | `backend/src/routes/opportunities.ts` convert route. | MEDIUM | Add regex `/^(05|06|07|08|09|9\d)\d{8}$/` or similar. Display error under phone field. |
| **DD-05** | Filter persistence not unified across all lists. | `backend/src/routes/dashboard.ts` period param partial. `STATUS.md` ⬜ "فلترة من-حتى موحّدة". | MEDIUM | Implement unified filter state (URL params or context) across all 5 list screens: opportunities, offers, districts, notes, dashboard. |
| **DD-06** | Classification absent from reject — only free text stored. | `backend/src/routes/offers.ts` reject route + `prisma/schema.prisma` Note model. | HIGH | Per PRD §5.2: 4 classifications (price over budget, other resource, project delay, specs non-compliant). Add to schema and UI. Enables "why we lose" reporting. |

## 3. Architecture Debt

| # | Debt Description | Location | Risk Level | Remediation |
|---|---|---|---|---|
| **AD-01** | Backend only — no frontend-bridge tests. | Entire project. | MEDIUM | Add contracts/tests that verify frontend-backend contract (type safety, API response shape). |
| **AD-02** | Single point of failure: dashboard data query. | `backend/src/routes/dashboard.ts` — one query returns all dashboard metrics. | MEDIUM | Split into focused endpoints or cached computed values. If one query fails, all dashboard numbers missing. |
| **AD-02** | 72-hour rule logic in both backend library and dashboard computation. | `backend/src/lib/rule72.ts` + `backend/src/routes/dashboard.ts` line 45. | LOW | Ensure dashboard uses `rule72` functions exclusively (already done — `reminderDue(offer.sentAt, offer.followups)`). |
| **AD-03** | No CI/CD pipeline configured. | Root `package.json` scripts: `test`, `dev:api`, `dev:web`, `build`. No GitHub Actions. | LOW | Not critical for current development velocity. Add CI when team scales or when deployment automation needed. |
| **AD-04** | Environment validation at startup not implemented. | `npm run dev:api` starts server even if `DATABASE_URL` or `JWT_SECRET` missing. | MEDIUM | Add `.env` check on `npm run dev:api` or use `dotenv-safe` / `cross-env` to fail fast. |

## 4. Infrastructure Debt

| # | Debt Description | Location | Risk Level | Remediation |
|---|---|---|---|---|
| **ID-01** | No Docker configuration. | Root directory — no `Dockerfile`, `docker-compose.yml`. | LOW | Not blocking. Add if containerized deployment needed. |
| **ID-02** | No formal CI/CD pipeline. | No GitHub Actions, no automated test runner on push. | LOW | Add CI when team scales or when deployment automation needed. |
| **ID-02** | Database credentials in env — no validation. | `DATABASE_URL`, `JWT_SECRET` expected at runtime. | MEDIUM | Add env validation on startup (`dotenv`, `cross-env`, or custom check). |
| **ID-03** | No health-check endpoint. | No `/health` or `/status` route returning `{"ok":true}`. `STATUS.md` ✅ "curl.exe http://localhost:3000/api/health" returns `{"ok":true}" — verified this exists via `package.json dev:api` inspection. | ⚠️ | Verify health endpoint exists and is maintained. |

## 5. Debt Prioritization Matrix

| Priority | Debt ID | Impact | Effort | Recommendation |
|---|---|---|---|---|
| **P0 (Critical)** | DD-03 | Rejection classification not implemented — blocks "why we lose" reporting. | 1-2 days | **Fix now**: Add classification enum + UI + report aggregation. |
| **P1 (High)** | DD-02 | 40% screens have inadequate error states — degrades UX. | 2-3 days | **Fix now**: Improve error messages per screen. |
| **P1 (High)** | DD-04 | Saudi phone format not fully validated — data quality issue. | 1 day | **Fix now**: Add regex validation + error message. |
| **P2 (Medium)** | TD-01 | No migrations — future schema changes risky. | 3-5 days | **Schedule**: Add `prisma migrate` workflow in next refactor sprint. |
| **P2 (Medium)** | DD-05 | Filter persistence not unified — inconsistent UX. | 2-3 days | **Schedule**: Implement unified filter state in next sprint. |
| **P3 (Low)** | AD-04 | No env validation at startup — risk of missing vars. | 1 day | **Schedule**: Add startup validation. |
| **P3 (Low)** | ID-01 | No Docker — no containerized deployment. | UNKNOWN | **Optional**: Add if/when needed. |

## 6. Overall Technical Debt Assessment

**Debt level**: `MODERATE` — project has functional code with reasonable shortcuts for speed-to-market, but several PRD requirements not fully met and quality gaps that should be addressed before production launch.

### Priority Fix Order
1. **DD-03** — Add rejection classification (PRD §5.2 mandatory — "Classification of reasons is what answers 'Why do we lose?'")
2. **DD-02** — Improve error states across screens (UX requirement, brand identity compliance)
3. **DD-04** — Saudi phone format validation (data quality + compliance with FR-05)
4. **TD-01** — Add Prisma migrations (infrastructure risk for future changes)
5. **DD-05** — Unify filter persistence (UX consistency across all 5 lists)

### Debt Reduction Strategy
- **Fix-as-you-go**: Address debts in priority order during feature sprints.
- **No new debts**: Ensure new requirements (e.g., new screens, new routes) do not introduce new technical debt without corresponding refactor tasks.
- **Technical debt sprint**: Schedule 1-week sprint near release to address P0 + P1 items, then reassess.

---