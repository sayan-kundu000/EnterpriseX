# EnterpriseX Assessments 01–15 Implementation & Verification Guide

This document maps all **15 Mandatory Hands-on Assessments** and the **Domain-Specific Capstone Challenge** directly to code, tests, setup instructions, design trade-offs, and verifiable evidence in the repository.

---

## Assessment 01 — ERP Frontend Architecture
- **Implementation:** `src/app/page.tsx`, `src/components/ErpApp.tsx`, `src/components/OverviewAndFinanceView.tsx`, `src/components/ProcurementAndInventoryView.tsx`, `src/components/SalesInvoicesPaymentsView.tsx`, `src/components/WorkflowIntegrationsIncidentsView.tsx`.
- **Design Decisions:** Modular client workspaces managed with React 19, Next.js 16 App Router, TypeScript, Tailwind CSS v4, and TanStack Query (`@tanstack/react-query`). Sidebar navigation enforces permission-aware visibility per role while keeping security enforcement strictly server-side.

## Assessment 02 — ERP Backend Architecture
- **Implementation:** `backend/src/server.ts` (Express 5 REST API), `src/app/api/v1/*` (Next.js Route Handlers), `src/lib/erp/engine.ts` (domain core), `src/lib/erp/validation.ts` (Zod schemas).
- **Trade-offs:** Sharing `src/lib/erp/engine.ts` between Next.js route handlers and the standalone Express API eliminates duplicated business logic across BFF and microservices modes while letting the app deploy seamlessly to Netlify without needing a separate Express VM.

## Assessment 03 — ERP Database Design
- **Implementation:** `database/migrations/001_initial_schema.sql`, `database/migrations/002_seed_data.sql`, `database/migrate.mjs`, `database/README.md`.
- **Integrity & Concurrency:** Monetary columns use `BIGINT` (`*_cents`); check constraints enforce `debit_cents >= 0` and single-sided journal lines; `version` columns + unique `idempotency_key` constraints prevent race conditions and duplicate postings.

## Assessment 04 — ERP Authorization
- **Implementation:** `src/lib/erp/auth.ts`, `src/lib/erp/engine.ts` (`assertPermission`, `decideApproval`).
- **Details:** Implements 6 ERP roles (`procurement_officer`, `warehouse_operator`, `sales_user`, `finance_officer`, `department_manager`, `erp_admin`), org/branch/warehouse scoping, dollar approval limits, segregation of duties (requester cannot self-approve), HMAC-SHA256 JWT access/refresh token rotation, and token revocation (`revokedTokens`).

## Assessment 05 — Python Finance Processing
- **Implementation:** `services/python-finance/app/main.py` & `services/python-finance/tests/test_finance_service.py`.
- **Capabilities:** Double-entry journal validator, integer-bps tax calculator, sub-ledger reconciliation (GL vs Stock vs Payments), deterministic SHA-256 checksum CSV export.

## Assessment 06 — FastAPI Business Reporting
- **Implementation:** `POST /api/v1/analytics/consolidated` in `services/python-finance/app/main.py` + `src/app/api/v1/reports/route.ts`.
- **Benchmark:** Tested with 200+ journal entries completing under 5 ms locally (`queryDurationMs` returned in response payload).

## Assessment 07 — Cross-Module Workflow Engine (Capstone)
- **Implementation:** `executePurchaseToPayCapstone` in `src/lib/erp/engine.ts`, `/api/v1/workflows/purchase-to-pay`.
- **Rollback Proof:** Executes PO Creation -> Approval -> Goods Receipt -> Stock Ledger -> 3-Way Match AP Invoice -> Payment inside an ACID mutex/transaction boundary (`runInTransaction`); simulated mid-flight failures at `GOODS_RECEIPT`, `INVOICE_MATCH`, or `PAYMENT` roll back atomically without leaving orphaned stock or unbalanced journals.

## Assessment 08 — ERP Integrations
- **Implementation:** `dispatchIntegration` & `retryIntegrationEvent` in `src/lib/erp/engine.ts`, `backend/src/worker.ts` (BullMQ + Redis).
- **Channels:** Email notifications, signed document storage metadata, vendor API webhooks (with transient failure simulation + retry -> dead-letter), and accounting GL CSV export.

## Assessment 09 — Docker ERP Infrastructure
- **Implementation:** `Dockerfile`, `backend/Dockerfile`, `services/python-finance/Dockerfile`, `docker-compose.yml`, `docker-compose.prod.yml`.
- **Security:** PostgreSQL and Redis run on isolated `erp_private` bridge network without public ports in production override.

## Assessment 10 — Git & Domain Governance
- **Implementation:** `.github/CODEOWNERS`, `.github/PULL_REQUEST_TEMPLATE.md`, forward-only `database/migrations/` numbering.

## Assessment 11 — ERP CI/CD
- **Implementation:** `.github/workflows/ci-cd.yml` (TypeScript typecheck, secret hygiene, Python pytest, live PostgreSQL migration verification, Node unit/integration tests, Next.js production build).

## Assessment 12 — ERP End-to-End Testing
- **Implementation:** `tests/unit/erp-domain.test.ts`, `tests/integration/workflows.test.ts`, `tests/integration/express-api.test.ts`, `services/python-finance/tests/test_finance_service.py`, plus Playwright browser E2E verification.

## Assessment 13 — ERP API Documentation
- **Implementation:** `docs/api/openapi.yaml`, `docs/api/EnterpriseX.postman_collection.json`, interactive `/api-docs` route & `/api/v1/openapi` JSON endpoint.

## Assessment 14 — ERP Deployment
- **Implementation:** `netlify.toml`, `@netlify/blobs` transactional persistence on Netlify, `deploy/backup-and-restore.sh`, `deploy/backup-and-restore.ps1`, `/api/health`, `/api/ready`, `/api/metrics`.

## Assessment 15 — ERP Incident Simulation & Runbook
- **Implementation:** `injectIncidentScenario`, `runIntegrityDiagnostics`, and `recoverIncidents` in `src/lib/erp/engine.ts`, interactive Incident Lab tab in UI.
- **Scenarios Covered:**
  1. `LEDGER_IMBALANCE` — detects debit/credit inequality; posts compensating reversal.
  2. `DUPLICATE_INVOICE` — detects multiple active AP invoices on one PO; voids duplicate.
  3. `STOCK_VALUATION_DRIFT` — detects stock balance mismatch vs stock ledger sum; recalculates from immutable ledger.
  4. `PARTIAL_WORKFLOW` — detects GRN posted against cancelled PO; reverses orphaned GRN.
  5. `CROSS_MODULE_MISMATCH` — detects paid AP invoice on unapproved PO; quarantines/voids mismatched invoice.
