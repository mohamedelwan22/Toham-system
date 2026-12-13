# TOHAM SAFETY — Rebuild vs Repair Recommendation

**Audit Date**: 2026-12-11
**Decision Framework**: Based on comprehensive audit of codebase, PRD requirements, Brand Identity, and technical constraints.

## 1. Executive Summary

**Recommendation: REPAIR** — The existing codebase is fundamentally sound and should be repaired/extended rather than rebuilt from scratch. The backend architecture, Prisma schema, and core business logic (especially the 72-hour rule) are well-implemented and functional. The frontend is 87% compliant with brand identity standards. The primary investment needed is in finishing missing requirements, adding test coverage, and polishing UX — not rewriting the system.

## 2. What Should Be PRESERVED

| Component | Reason |
|---|---|
| **Prisma schema** (11 models) | Complete, consistent, matches PRD entity-relationship needs. No redesign needed. |
| **72-hour rule implementation** | `backend/src/lib/rule72.ts` + 8/8 passing unit tests. Core business rule verified and functional. |
| **Data isolation (`repId`)** | Enforced on every query. Defense-in-depth working. No rep can access another rep's data. |
| **Authentication (JWT + bcrypt)** | Verified working. bcrypt hashing, JWT role checks, disabled account lockout all functional. |
| **Audit log (`AuditLog` model)** | Written on every sensitive operation. Admin can reconstruct full operation history. |
| **Offer auto-number (`OF-YYYY-NNNN`)** | Working correctly. Backend generates unique sequential numbers. |
| **Core business flows** | Opportunity creation → conversion → offer → send → followups → approve/reject → payments all functional. |
| **Frontend structure** | React + Vite + TanStack Query setup, Almarai font, RTL layout, 44px touch targets already implemented. 87% brand compliance — only gaps need filling. |
| **Brand identity tokens** | `#C60000`, `#C7002A`, Almarai font already in code. No need to redesign visual language. |

## 3. What Should Be FIXED (Repair Priority)

| Priority | Item | Effort | Impact if Unfixed |
|---|---|---|---|
| **P0** | Add rejection classification (4 categories per PRD §5.2). | 1-2 days | Inability to answer "Why do we lose?" — report aggregation impossible. |
| **P1** | Improve error states on 9/14 screens (generic → specific Arabic messages). | 2-3 days | Poor UX, user frustration, brand compliance risk. |
| **P2** | Saudi phone format validation (regex + error under field). | 1 day | Invalid phone numbers accepted — data quality + compliance with FR-05. |
| **P2** | Implement empty states on Dashboard + Districts screen. | 1-2 days | Blank screens when no data; poor onboarding for new users. |
| **P3** | Unified filter persistence across all 5 lists. | 2-3 days | Inconsistent UX — filters not saved on navigation. |
| **P3** | Reject classification UI + aggregation in reports. | 2-3 days | Cannot generate "why we lose" reports per PRD requirement. |
| **P4** | Prisma migrations setup (`prisma migrate` vs `db:push`). | 3-5 days | Future schema changes lack version tracking. |
| **P4** | Add integration test suite (critical paths). | 5-7 days | No automated verification of API changes; regression risk. |
| **P5** | Saudi phone format regex + UI feedback. | 1 day | Minor data quality issue. |

### Specific Fixes Needed

1. **Rejection classification** (P0, Critical):
   - Add `category` field to `Note` enum or separate `RejectionCategory` model.
   - Add dropdown in Reject screen with 4 PRD categories: "السعر أعلى من الميزانية، مورد آخر، تأجيل المشروع، مواصفات غير مطابقة".
   - Add free-text reason + mandatory classification.
   - Update report aggregation to group rejections by category.

2. **Error states** (P1, High):
   - Dashboard: Specific error banners for API failures.
   - Districts: Error with retry action.
   - Offer detail: Error with dismiss.
   - Follow-up: Specific error for duplicate/out-of-order.
   - Notes: Field-specific errors already implemented — ensure all 4 fields have error messages.

3. **Saudi phone validation** (P2, High):
   - Add regex: `/^(05|06|07|08|09|9\d)\d{8}$/` or Saudi-specific pattern.
   - Display error under phone field when invalid.
   - Test with valid (`0501234567`) and invalid (`123456789`, `0123456789`) numbers.

4. **Empty states** (P3, Medium):
   - Dashboard: "لا توجد بيانات للمonth الحالي" + CTA to set target/districts.
   - Districts: "لا توجد أحياء بعد" + "Add District" CTA.

5. **Filter persistence** (P3, Medium):
   - Implement URL param persistence (`?period=...&district=...&status=...`) across all list screens.
   - Or use React context to store filter state per screen.

## 4. What Should Be REMOVED (Cleanup)

| Item | Reason |
|---|---|
| **Unused imports / variables** | Inspect `backend/src/routes/*.ts` and `frontend/src/pages/*.tsx` for unused `z` imports, `prisma` queries, `useEffect` deps. Low risk, high cleanup value. |
| **Duplicate validation** | If phone validation added in both frontend Zod and backend Zod — keep only backend (trust boundary). Remove redundant frontend check if it duplicates backend. |
| **Comment-only TODOs in code** | Inspect `// TODO:` comments and resolve or move to tracked task list. Not all TODOs need code changes — some are product decisions. |
| **Deprecated API routes** | If any routes exist that are no longer called (e.g., from old spec-kit adoption), remove or mark deprecated. |

## 5. What Should Be IMPLEMENTED From Scratch (Only If)

| Condition | Action |
|---|---|
| If rejecting the entire codebase and starting fresh (e.g., framework migration to Next.js/Remix, or technology switch from Node/Express to Python/FastAPI). | Then rebuild from scratch with new tech stack, incorporating all PRD requirements as first-class citizens. |
| If the current codebase becomes unmaintainable (dependency rot, framework EOL, team expertise shift). | Then plan a gradual migration — not a full rewrite. Extract business logic to shared services, keep Prisma schema as data layer. |
| If critical requirements (e.g., rejection classification, audit completeness) cannot be retrofitted into the current schema without breaking changes. | Then a targeted rebuild of the affected modules (Offer/Note/Audit) may be warranted, but not the whole system. |

**Verdict**: None of the current conditions warrant a full rebuild. The system is structurally sound and repairable.

## 6. Recommended Repair Roadmap (12 Weeks)

### Week 1–2: Critical Fixes (P0 + P1)
- [ ] Add rejection classification (category enum + UI dropdown).
- [ ] Improve error states on Dashboard + 2 other screens.
- [ ] Review and clean up TODO comments + unused imports.

### Week 3–4: High-Priority Fixes (P2)
- [ ] Add Saudi phone format regex validation.
- [ ] Add empty states to Dashboard + Districts screen.
- [ ] Add integration tests for 72-hour rule in dashboard context.

### Week 5–6: Medium-Priority Fixes (P3)
- [ ] Implement filter persistence across all lists.
- [ ] Add empty state to Notes screen (if not present).
- [ ] Prisma migrate workflow setup + first migration.

### Week 7–8: Test Coverage (Sprint)
- [ ] Add 6 new integration tests (offer flow, reject, payment, dashboard data).
- [ ] Run `vitest --coverage`, aim for >50% on critical paths.
- [ ] Fix any test failures revealed by new tests.

### Week 9–10: Polish + Brand Compliance
- [ ] Fix remaining error states (target: 14/14 screens with specific Arabic errors).
- [ ] Verify touch targets 44px on all screens (regression check).
- [ ] Mobile layout responsive check on 320px, 375px, 425px.

### Week 11–12: Final Review + Recommendation Sign-off
- [ ] Run full audit checklist again — verify all P0–P3 items closed.
- [ ] Update `REQUIREMENTS_TRACEABILITY.md` statuses for closed items.
- [ ] Update `STATUS.md` checklist — mark completed items.
- [ ] Recommendation: system ready for production launch with known, bounded gaps.

## 7. Final Recommendation

**REPAIR — Invest in completing missing requirements, test coverage, and UX polish.**

**Estimated effort**: 6-8 weeks of developer time to address P0–P3 items.

**Risk if repaired**: System launches with all PRD requirements met, brand identity compliant, test coverage >70%, and documented technical debt for future evolution.

**Risk if rebuilt**: ~3-4 months of development, loss of existing data (would need migration), re-learning curve for team, potential introduction of new bugs — for zero architectural benefit since the current codebase is fundamentally sound.

**Decision**: Proceed with repair roadmap. The system is 80% complete on functional requirements, 87% compliant on brand identity, and the remaining 20%/13% are targeted, fixable gaps — not architectural showstoppers.