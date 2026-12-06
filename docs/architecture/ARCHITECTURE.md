# EnterpriseX Architecture, Entity-Relationship, and Data-Flow Diagrams

## 1. High-Level Modular System Architecture

```mermaid
flowchart LR
  User["Browser Client (6 ERP Roles)"] -->|"HTTP/HTTPS"| NextUI["Next.js App Router (:3000 / Netlify SSR)"]
  NextUI -->|"TanStack Query + Zod"| ApiProxy["API Gateway / Next.js Route Handlers (/api/v1)"]
  ApiProxy -->|"REST + Request ID"| ExpressAPI["Express.js Modular Business API (:4000)"]
  ApiProxy -->|"Embedded Mode (Netlify/Local)"| ErpCore["EnterpriseX Shared Domain Core (src/lib/erp)"]
  ExpressAPI --> ErpCore
  ErpCore -->|"ACID Transactions / Pool"| PG[("PostgreSQL 16 (System of Record)")]
  ErpCore -->|"Serverless Fallback"| Blobs[("Netlify Blobs / Local Snapshot DB")]
  ErpCore -->|"Validation, Tax & Analytics"| FastAPI["Python 3.12 FastAPI Finance Service (:8000)"]
  ExpressAPI -->|"Async Jobs & Cache"| Redis[("Redis 7 + BullMQ Worker")]
  FastAPI -->|"Read Analytics"| PG
  Worker["BullMQ Async Worker"] -->|"Email, Export, Webhook Retries"| Integrations["Integration Adapters (SMTP Mock, Docs, Vendor API)"]
```

## 2. Service Boundaries & Data Ownership

| Service / Layer | Owned Entities | Responsibilities |
|---|---|---|
| **Next.js App Router (`src/app`)** | UI State, TanStack Cache | Permission-aware dashboards, forms (Zod), OpenAPI docs view, BFF route handlers (`/api/v1/*`) |
| **Express Business API (`backend/`)** | Operational REST lifecycle | Domain routes, RBAC enforcement, rate limiting, request ID correlation, metrics, BullMQ producers |
| **EnterpriseX Domain Core (`src/lib/erp/`)** | Shared pure business rules | Double-entry posting, 3-way match, weighted-avg/FIFO valuation, RBAC/ABAC checks, idempotency, compensation |
| **Python FastAPI Finance (`services/python-finance/`)** | Tax engine & analytics read models | Journal validation, configurable tax rules, bank/ledger reconciliation, CSV/JSON exports, consolidated analytics |
| **PostgreSQL / Storage Adapter** | Authoritative system of record | ACID transactions, check constraints, unique idempotency keys, immutable stock & journal ledgers |
| **Redis + BullMQ Worker** | Ephemeral cache & async jobs | Token revocation cache, retry-safe email/export/vendor webhook queues, dead-letter tracking |

## 3. Core Database Entity-Relationship (ER) Diagram

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ BRANCHES : contains
  BRANCHES ||--o{ DEPARTMENTS : has
  BRANCHES ||--o{ WAREHOUSES : operates
  ORGANIZATIONS ||--o{ USERS : employs
  ORGANIZATIONS ||--o{ CHART_OF_ACCOUNTS : defines
  ORGANIZATIONS ||--o{ FINANCIAL_PERIODS : tracks
  FINANCIAL_PERIODS ||--o{ JOURNAL_ENTRIES : scopes
  JOURNAL_ENTRIES ||--|{ JOURNAL_LINES : contains
  CHART_OF_ACCOUNTS ||--o{ JOURNAL_LINES : classifies
  VENDORS ||--o{ PURCHASE_ORDERS : fulfills
  PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_LINES : includes
  PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : receives
  GOODS_RECEIPTS ||--|{ GOODS_RECEIPT_LINES : records
  WAREHOUSES ||--o{ STOCK_BALANCES : holds
  ITEMS ||--o{ STOCK_BALANCES : stocked_in
  ITEMS ||--o{ STOCK_LEDGER : tracks_movements
  CUSTOMERS ||--o{ SALES_ORDERS : places
  SALES_ORDERS ||--|{ SALES_ORDER_LINES : contains
  PURCHASE_ORDERS ||--o{ INVOICES : bills_ap
  SALES_ORDERS ||--o{ INVOICES : bills_ar
  INVOICES ||--o{ PAYMENTS : settles
  USERS ||--o{ APPROVALS : decides
```

## 4. Purchase-to-Pay (P2P) Cross-Module Workflow & Rollback Flow

```mermaid
sequenceDiagram
  autonumber
  participant PO_User as Procurement Officer
  participant Mgr as Dept Manager
  participant WH as Warehouse Operator
  participant Fin as Finance Officer
  participant Engine as Workflow Engine & DB
  participant GL as General Ledger

  PO_User->>Engine: Create Purchase Order (DRAFT -> PENDING_APPROVAL)
  Engine->>Mgr: Create Approval Task (if amount > PO officer limit)
  Mgr->>Engine: Approve PO (PENDING_APPROVAL -> APPROVED)
  WH->>Engine: Post Goods Receipt (Idempotency-Key)
  Engine->>Engine: Begin ACID Transaction (Update PO qty, Stock Balance, Stock Ledger)
  Engine->>GL: Post DR Inventory Asset (1400) / CR GRN Clearing (2100)
  Fin->>Engine: Post Vendor Invoice + 3-Way Match (PO == GRN == Invoice)
  Engine->>GL: Post DR GRN Clearing (2100) + DR Input VAT (1500) / CR Accounts Payable (2000)
  Fin->>Engine: Execute Payment (Idempotency-Key)
  Engine->>GL: Post DR Accounts Payable (2000) / CR Operating Cash (1000)
  Note over Engine,GL: On downstream failure, compensating REVERSAL journal & stock reversal restore consistency!
```
