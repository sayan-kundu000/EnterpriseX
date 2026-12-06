# EnterpriseX Database Design & Concurrency Decisions (Assessment 03)

## 1. Query Layer Selection & Justification
EnterpriseX uses **parameterized SQL migrations (`database/migrations/*.sql`) paired with a repository abstraction (`pg` Pool for PostgreSQL + deterministic embedded store fallback / `@netlify/blobs` for serverless preview & Netlify Free-tier deployments)**.

Why parameterized SQL + Repository Layer instead of heavy runtime ORM magic?
- **Exact ACID Transaction Boundaries:** Double-entry accounting (`journal_entries` + `journal_lines`), 3-way invoice matching, and stock ledger updates require explicit `BEGIN`, `SELECT ... FOR UPDATE`, and `COMMIT`/`ROLLBACK` blocks across 4+ tables simultaneously.
- **Integer-Cent Precision:** Monetary columns use `BIGINT` (`*_cents`) rather than floating-point numbers, eliminating IEEE-754 rounding drift in trial balance and tax calculations.
- **Portability:** The same domain validation, idempotency checks, and state transitions execute against PostgreSQL in Docker/production and against an ACID-locked snapshot repository locally or on Netlify.

## 2. Concurrency & Integrity Controls
1. **Row-Level Locking & Optimistic Versioning:** `purchase_orders`, `sales_orders`, `stock_balances`, and `invoices` carry a `version` column and check optimistic concurrency (`WHERE id = $1 AND version = $2`) alongside PostgreSQL `FOR UPDATE` row locks during goods receipt and stock allocation.
2. **Idempotency Keys:** Financial posting endpoints (`POST /api/v1/purchase-orders`, `POST /api/v1/goods-receipts`, `POST /api/v1/invoices`, `POST /api/v1/payments`) enforce `Idempotency-Key` uniqueness via `idempotency_keys` and unique constraints (`UNIQUE (org_id, idempotency_key)`), preventing duplicate postings when clients retry after network timeouts.
3. **Immutable Ledgers:** `journal_entries` and `stock_ledger` never overwrite historical rows; corrections happen via explicit `REVERSAL` entries so audit trails remain tamper-evident.
4. **Database Check Constraints:** Every `journal_line` enforces `debit_cents >= 0`, `credit_cents >= 0`, `NOT (debit_cents > 0 AND credit_cents > 0)`, and `stock_balances` enforces `qty_on_hand >= 0`.
