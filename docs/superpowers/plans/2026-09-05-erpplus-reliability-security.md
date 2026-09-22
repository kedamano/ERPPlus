# ERPPlus Reliability and Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix database isolation, application lifecycle, authorization, invoice associations, API documentation, Node compatibility, and frontend bundle splitting with test-first evidence.

**Architecture:** Separate Express app construction from database bootstrap, make SQLite configurable and disposable, enforce permissions at route boundaries, expose only minimal reference data, and preserve current URLs while adding route-level lazy loading.

**Tech Stack:** Node.js 20, Express, better-sqlite3, Jest/Supertest, React 18, React Router 6, Vitest/Testing Library, Swagger JSDoc.

---

### Task 1: Restore Node 20 Baseline

**Files:** `server/package.json`, `client/package.json`, `.nvmrc`, `启动系统.bat`, `server/run-test.bat`, `client/run-test.bat`

- [ ] Verify an available Node 20 executable and run the existing backend suite.
- [ ] Add `engines.node` and `.nvmrc`.
- [ ] Remove user-specific Node paths from batch scripts and add clear version/ABI diagnostics.
- [ ] Verify no machine-specific Node path remains.

### Task 2: Isolate Database and Bootstrap

**Files:** `server/src/database/db.js`, `server/src/app.js`, `server/src/bootstrap.js`, `server/src/index.js`, `server/src/__tests__/database.test.js`, `server/src/__tests__/app-lifecycle.test.js`, `server/src/__tests__/setup.js`

- [ ] Write failing tests for `DB_PATH`, `getDatabasePath()`, `closeDb()`, import side effects, and idempotent bootstrap.
- [ ] Run focused tests and confirm expected RED failures.
- [ ] Implement configurable database paths and explicit connection cleanup.
- [ ] Split app creation, database bootstrap, and process listening.
- [ ] Update existing tests to import the side-effect-free app.
- [ ] Run database, lifecycle, and health tests GREEN.

### Task 3: Enforce Module Permissions

**Files:** `server/src/middleware/auth.js`, all backend routers, `server/src/features/users/users.router.js`, `server/src/__tests__/permissions.test.js`, `client/src/pages/CRM.jsx`, `client/src/pages/Projects.jsx`

- [ ] Write failing tests for wildcard, exact, module wildcard, missing, malformed, and wrong-type permissions.
- [ ] Confirm restricted APIs currently return 200 instead of 403.
- [ ] Implement safe permission parsing and `requirePermission()`.
- [ ] Apply module permission middleware to all protected route groups.
- [ ] Add login-only `/api/users/directory` with minimal fields; keep full user/role operations behind `users`.
- [ ] Update dropdown consumers and run permission plus module regressions GREEN.

### Task 4: Correct Invoice Behavior

**Files:** `server/src/features/finance/finance.router.js`, `server/src/__tests__/finance.test.js`, `client/src/pages/Finance.jsx`, `client/src/__tests__/pages/Finance.test.jsx`

- [ ] Write backend RED tests for required associations, missing records, zero tax, invalid amount, overpayment, and repeated payment.
- [ ] Implement minimal validation and normalized customer/supplier IDs.
- [ ] Write frontend RED tests asserting select-based IDs and no `party_name` payload.
- [ ] Implement customer/supplier dropdowns and client-side validation.
- [ ] Run backend and frontend finance tests GREEN.

### Task 5: Synchronize Swagger

**Files:** `server/src/utils/swagger-docs.js`, `server/src/utils/swagger.js`, `server/src/__tests__/swagger.test.js`

- [ ] Write RED tests for required real paths, absent stale paths, security, and invoice association schema.
- [ ] Remove stale operations and document actual key routes and storage enums.
- [ ] Run Swagger tests GREEN and verify `/api-docs/` responds.

### Task 6: Lazy Load Frontend Routes

**Files:** `client/src/App.jsx`, `client/src/__tests__/App.test.jsx`

- [ ] Write RED tests for a Suspense loading state while preserving login and permission redirects.
- [ ] Convert protected pages to `React.lazy`; keep Login synchronous.
- [ ] Run App tests GREEN.
- [ ] Build and confirm multiple page chunks and a smaller main entry than the 905.46KB baseline.

### Task 7: Full Verification

- [ ] Run Node 20 syntax checks for all backend JavaScript.
- [ ] Run the complete backend suite.
- [ ] Run the complete frontend suite.
- [ ] Run the frontend production build.
- [ ] Confirm `erp.db`, secrets, coverage, and dist are absent from the intended patch.
