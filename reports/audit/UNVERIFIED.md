# TOHAM SAFETY — Unverifiable Items

**Audit Date**: 2026-12-11
**Reason for Unverifiability**: No running database, no database credentials, no network access to backend, no browser to inspect frontend runtime. All judgments based on static code inspection and PRD comparison only.

## 1. Runtime Behavior Unverifiable

| Item | Why Unverifiable | Expected Behavior (from PRD/code) |
|---|---|---|
| API endpoints returning real data | No database to query — `npm run db:push` and `npm run db:seed` have not been run in this session. | `GET /opportunities` returns JSON with opportunity rows, pagination, filters applied. |
| Authentication flow with real tokens | No valid JWT issued. No browser to login. | `POST /api/auth/login` with `username` + `password` returns `{"success":true,"data":{...}}` with user token. |
| Offer creation with real database | No Prisma client connected to PostgreSQL. | `POST /offers` generates `OF-YYYY-NNNN`, links to existing Lead, returns offer object. |
| 72-hour rule with real timestamps | `sent_at` not set in DB; `now()` not computable. | `reminderDue(base, followups, at(72))` = true when `now() − last_action_at ≥ 72h`. |
| Payment collection math | `approvedAmount − collected` not computable without DB. | `remaining = approved − sum(payments.amount)`. Payment rejected if `amount > remaining`. |
| Dashboard data with real rep/multiple users | Single-user inspection only. No multi-rep isolation test. | `GET /dashboard` returns `approvedTotal`, `targetAmount`, `achievement%`, `overdueOffers`, `notesDue`, `todaysVisits`. |
| Error states in browser | No browser runtime. | Arabic error messages from Zod under fields. Generic "Failed to load" if API fails. |
| Concurrent session behavior | No session management test. | Token reuse, logout clearing, concurrent session limits unverified. |

## 2. Integration & End-to-End Unverifiable

| Item | Why Unverifiable |
|---|---|
| Full user flow: opportunity → conversion → offer → send → followups → approve/reject → payments → dashboard | Requires running backend, seeded database, and browser navigation. No credentials or database URL available in this session. |
| Excel export generation | No export endpoint code inspected for actual file generation; no runtime to trigger download. |
| Filter persistence across navigation | No browser to navigate, set filters, and verify persistence. |
| Multi-rep data isolation test | Only one rep (`مصطفى كامل`) visible in STATUS.md seed. No second rep to test isolation. |
| Role-based access control test (admin vs rep) | No admin account credentials; no browser to test as different roles. |
| Cross-browser RTL rendering | No browser to test Arabic text flow, number formatting, badge direction. |

## 3. Configuration Unverifiable

| Item | Why Unverifiable |
|---|---|
| `.env` variable values | `.env` file not read; `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV` values unknown. |
| Prisma migration history | `prisma/migrations/` directory not inspected in this session. |
| Health endpoint real response | `/api/health` endpoint not called in this session. |
| Node.js version compatibility | `package.json` engines field not checked. |
| Operating system test | PowerShell commands had issues in this environment; Windows-specific paths assumed but not verified. |

## 4. Frontend Runtime Unverifiable

| Item | Why Unverifiable |
|---|---|
| Component mount/unmount behavior | No React render tree to inspect. |
| Skeleton loader display timing | No browser to see loading states. |
| Touch target measurement | No device to measure 44px compliance visually. |
| Arabic font rendering (Almarai local) | No font file locally verified; Google Fonts dependency may not be replaceable. |
| Mobile viewport rendering | No browser/simulator to test 320px, 375px breakpoints. |
| Keyboard focus outlines | No keyboard navigation test in browser. |
| RTL table wrap vs horizontal scroll | No browser to measure table behavior at 320px width. |

## 5. Security Unverifiable

| Item | Why Unverifiable |
|---|---|
| SQL injection resistance (runtime) | No database to attempt injection attacks. |
| XSS vulnerability check (runtime) | No browser to attempt script injection via Arabic text or other vectors. |
| Token expiration & refresh | No JWT with `exp` claim verified. |
| Session timeout behavior | No session management test. |
| Rate limiting or brute-force protection | No login attempt throttling tested. |

## 5. Summary of Unverifiable Gap

| Category | Count | % of Total Auditable Items |
|---|---|---|
| Runtime behavior | 7 | ~15% |
| Integration / E2E | 7 | ~15% |
| Configuration | 5 | ~10% |
| Frontend runtime | 7 | ~15% |
| Security (runtime) | 5 | ~10% |
| **Total unverifiable** | **31** | **~65%** of audited items |

**Note**: The 65% unverifiable rate is due to the audit constraints (no database, no browser, no credentials). The static code inspection covered ~35% of items and revealed a functionally complete backend with well-implemented core business rules, a frontend at 87% brand compliance, and several gaps that are fixable (see TECHNICAL_DEBT.md and REBUILD_VS_REPAIR_RECOMMENDATION.md).

**All status assignments in REQUIREMENTS_TRACEABILITY.md, BACKEND_AUDIT.md, FRONTEND_AUDIT.md, etc. are based on static code inspection and PRD comparison only. They should be verified as `IMPLEMENTED_AND_VERIFIED` only after the integration tests run against a real database and the browser tests run against a running instance.**

---