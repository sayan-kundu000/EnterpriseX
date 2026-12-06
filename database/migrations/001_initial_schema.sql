-- ============================================================================
-- EnterpriseX ERP — PostgreSQL Migration 001: Core Multi-Module Relational Schema
-- Covers: Org/RBAC, Chart of Accounts, Journals, Financial Periods, Tax Rules,
-- Vendors, Items, Purchase Orders, Goods Receipts, Stock Balances & Ledger,
-- Customers, Sales Orders, Invoices (AP/AR), Payments, Approvals, Audit,
-- Idempotency Keys, Integration Outbox, and Incident Runs.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Organization Hierarchy & Resource Scoping (Assessment 04)
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  base_currency CHAR(3) NOT NULL DEFAULT 'USD',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  country VARCHAR(80) NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  monthly_budget_cents BIGINT NOT NULL DEFAULT 0 CHECK (monthly_budget_cents >= 0),
  UNIQUE (branch_id, code)
);

CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  location VARCHAR(200) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (branch_id, code)
);

-- 2. Identity, RBAC & Session Revocation (Assessment 04)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  department_id TEXT NOT NULL REFERENCES departments(id),
  warehouse_id TEXT REFERENCES warehouses(id),
  email VARCHAR(190) NOT NULL UNIQUE,
  full_name VARCHAR(160) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(40) NOT NULL CHECK (
    role IN (
      'procurement_officer',
      'warehouse_operator',
      'sales_user',
      'finance_officer',
      'department_manager',
      'erp_admin'
    )
  ),
  approval_limit_cents BIGINT NOT NULL DEFAULT 0 CHECK (approval_limit_cents >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens(expires_at);

-- 3. Finance: Financial Periods, Chart of Accounts, Tax Rules, Journals (Assessment 03, 05)
CREATE TABLE IF NOT EXISTS financial_periods (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code VARCHAR(16) NOT NULL,
  name VARCHAR(100) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('OPEN', 'CLOSED', 'LOCKED')),
  closed_by TEXT REFERENCES users(id),
  closed_at TIMESTAMPTZ,
  UNIQUE (org_id, code),
  CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(160) NOT NULL,
  account_type VARCHAR(24) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
  normal_balance VARCHAR(10) NOT NULL CHECK (normal_balance IN ('DEBIT', 'CREDIT')),
  parent_id TEXT REFERENCES chart_of_accounts(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS tax_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  rate_bps INTEGER NOT NULL CHECK (rate_bps >= 0 AND rate_bps <= 5000),
  region VARCHAR(64) NOT NULL,
  account_id TEXT NOT NULL REFERENCES chart_of_accounts(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_id TEXT NOT NULL REFERENCES financial_periods(id),
  entry_number VARCHAR(40) NOT NULL,
  source_type VARCHAR(40) NOT NULL,
  source_id TEXT NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  idempotency_key VARCHAR(120),
  posted_by TEXT REFERENCES users(id),
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, entry_number),
  UNIQUE (org_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id TEXT PRIMARY KEY,
  journal_entry_id TEXT NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES chart_of_accounts(id),
  debit_cents BIGINT NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents BIGINT NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
  memo VARCHAR(240),
  CHECK (NOT (debit_cents > 0 AND credit_cents > 0)),
  CHECK (debit_cents > 0 OR credit_cents > 0)
);

CREATE INDEX IF NOT EXISTS idx_journal_lines_entry ON journal_lines(journal_entry_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines(account_id);

-- 4. Master Data: Vendors, Customers, Catalog Items
CREATE TABLE IF NOT EXISTS vendors (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  tax_id VARCHAR(64) NOT NULL,
  email VARCHAR(190) NOT NULL,
  payment_terms_days INTEGER NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('ACTIVE', 'HOLD', 'BLOCKED')),
  rating NUMERIC(3,2) NOT NULL DEFAULT 4.50,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(190) NOT NULL,
  credit_limit_cents BIGINT NOT NULL DEFAULT 0 CHECK (credit_limit_cents >= 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('ACTIVE', 'HOLD', 'BLOCKED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, code)
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sku VARCHAR(48) NOT NULL,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(80) NOT NULL,
  uom VARCHAR(24) NOT NULL DEFAULT 'EA',
  unit_cost_cents BIGINT NOT NULL CHECK (unit_cost_cents >= 0),
  unit_price_cents BIGINT NOT NULL CHECK (unit_price_cents >= 0),
  tax_code VARCHAR(32) NOT NULL DEFAULT 'VAT_STD',
  reorder_point INTEGER NOT NULL DEFAULT 10 CHECK (reorder_point >= 0),
  valuation_method VARCHAR(20) NOT NULL DEFAULT 'WEIGHTED_AVG' CHECK (valuation_method IN ('WEIGHTED_AVG', 'FIFO')),
  UNIQUE (org_id, sku)
);

-- 5. Procurement: Purchase Orders & Goods Receipts (Assessment 03, 07)
CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  department_id TEXT NOT NULL REFERENCES departments(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  po_number VARCHAR(40) NOT NULL,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  status VARCHAR(24) NOT NULL CHECK (
    status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'INVOICED', 'PAID', 'CANCELLED', 'ROLLED_BACK')
  ),
  subtotal_cents BIGINT NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents BIGINT NOT NULL CHECK (tax_cents >= 0),
  total_cents BIGINT NOT NULL CHECK (total_cents >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  created_by TEXT NOT NULL REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  idempotency_key VARCHAR(120),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, po_number),
  UNIQUE (org_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id TEXT PRIMARY KEY,
  po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id),
  qty_ordered INTEGER NOT NULL CHECK (qty_ordered > 0),
  qty_received INTEGER NOT NULL DEFAULT 0 CHECK (qty_received >= 0 AND qty_received <= qty_ordered),
  unit_cost_cents BIGINT NOT NULL CHECK (unit_cost_cents >= 0),
  tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps >= 0),
  line_total_cents BIGINT NOT NULL CHECK (line_total_cents >= 0)
);

CREATE TABLE IF NOT EXISTS goods_receipts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  grn_number VARCHAR(40) NOT NULL,
  po_id TEXT NOT NULL REFERENCES purchase_orders(id),
  status VARCHAR(20) NOT NULL CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  received_by TEXT NOT NULL REFERENCES users(id),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  journal_entry_id TEXT REFERENCES journal_entries(id),
  idempotency_key VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, grn_number),
  UNIQUE (org_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS goods_receipt_lines (
  id TEXT PRIMARY KEY,
  grn_id TEXT NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  po_line_id TEXT NOT NULL REFERENCES purchase_order_lines(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  qty_received INTEGER NOT NULL CHECK (qty_received > 0),
  unit_cost_cents BIGINT NOT NULL CHECK (unit_cost_cents >= 0)
);

-- 6. Inventory: Stock Balances & Immutable Stock Ledger (Assessment 03, 12)
CREATE TABLE IF NOT EXISTS stock_balances (
  id TEXT PRIMARY KEY,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  qty_on_hand INTEGER NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
  qty_reserved INTEGER NOT NULL DEFAULT 0 CHECK (qty_reserved >= 0),
  avg_cost_cents BIGINT NOT NULL DEFAULT 0 CHECK (avg_cost_cents >= 0),
  total_value_cents BIGINT NOT NULL DEFAULT 0 CHECK (total_value_cents >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (warehouse_id, item_id)
);

CREATE TABLE IF NOT EXISTS stock_ledger (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  movement_type VARCHAR(24) NOT NULL CHECK (
    movement_type IN ('RECEIPT', 'ISSUE', 'RESERVE', 'RELEASE', 'ADJUSTMENT', 'REVERSAL')
  ),
  qty_delta INTEGER NOT NULL,
  unit_cost_cents BIGINT NOT NULL CHECK (unit_cost_cents >= 0),
  value_delta_cents BIGINT NOT NULL,
  balance_qty_after INTEGER NOT NULL CHECK (balance_qty_after >= 0),
  balance_value_after BIGINT NOT NULL CHECK (balance_value_after >= 0),
  reference_type VARCHAR(40) NOT NULL,
  reference_id TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_ledger_item ON stock_ledger(warehouse_id, item_id, created_at DESC);

-- 7. Sales, Invoicing & Payments (Assessment 03, 07, 12)
CREATE TABLE IF NOT EXISTS sales_orders (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  so_number VARCHAR(40) NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  status VARCHAR(24) NOT NULL CHECK (
    status IN ('DRAFT', 'CONFIRMED', 'ALLOCATED', 'FULFILLED', 'INVOICED', 'PAID', 'CANCELLED')
  ),
  subtotal_cents BIGINT NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents BIGINT NOT NULL CHECK (tax_cents >= 0),
  total_cents BIGINT NOT NULL CHECK (total_cents >= 0),
  created_by TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, so_number)
);

CREATE TABLE IF NOT EXISTS sales_order_lines (
  id TEXT PRIMARY KEY,
  so_id TEXT NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id),
  qty_ordered INTEGER NOT NULL CHECK (qty_ordered > 0),
  qty_allocated INTEGER NOT NULL DEFAULT 0 CHECK (qty_allocated >= 0 AND qty_allocated <= qty_ordered),
  unit_price_cents BIGINT NOT NULL CHECK (unit_price_cents >= 0),
  tax_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_bps >= 0),
  line_total_cents BIGINT NOT NULL CHECK (line_total_cents >= 0)
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  invoice_number VARCHAR(40) NOT NULL,
  direction VARCHAR(4) NOT NULL CHECK (direction IN ('AP', 'AR')),
  vendor_id TEXT REFERENCES vendors(id),
  customer_id TEXT REFERENCES customers(id),
  po_id TEXT REFERENCES purchase_orders(id),
  grn_id TEXT REFERENCES goods_receipts(id),
  so_id TEXT REFERENCES sales_orders(id),
  status VARCHAR(20) NOT NULL CHECK (status IN ('DRAFT', 'MATCHED', 'POSTED', 'PARTIALLY_PAID', 'PAID', 'VOIDED')),
  match_status VARCHAR(24) NOT NULL CHECK (
    match_status IN ('UNMATCHED', 'THREE_WAY_MATCHED', 'VARIANCE_HOLD', 'NOT_APPLICABLE')
  ),
  subtotal_cents BIGINT NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents BIGINT NOT NULL CHECK (tax_cents >= 0),
  total_cents BIGINT NOT NULL CHECK (total_cents >= 0),
  paid_cents BIGINT NOT NULL DEFAULT 0 CHECK (paid_cents >= 0 AND paid_cents <= total_cents),
  due_date DATE NOT NULL,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  idempotency_key VARCHAR(120),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, invoice_number),
  UNIQUE (org_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  payment_number VARCHAR(40) NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  direction VARCHAR(12) NOT NULL CHECK (direction IN ('OUTBOUND', 'INBOUND')),
  method VARCHAR(24) NOT NULL CHECK (method IN ('BANK_WIRE', 'ACH', 'CORPORATE_CARD')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'COMPLETED', 'REVERSED', 'FAILED')),
  reference_code VARCHAR(80) NOT NULL,
  journal_entry_id TEXT REFERENCES journal_entries(id),
  idempotency_key VARCHAR(120),
  processed_by TEXT NOT NULL REFERENCES users(id),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, payment_number),
  UNIQUE (org_id, idempotency_key)
);

-- 8. Approvals, Audit Trail, Idempotency, Integration Events & Incident Runs
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_type VARCHAR(40) NOT NULL,
  entity_id TEXT NOT NULL,
  requested_by TEXT NOT NULL REFERENCES users(id),
  approver_id TEXT REFERENCES users(id),
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  required_limit_cents BIGINT NOT NULL CHECK (required_limit_cents >= 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'ESCALATED')),
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(org_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id VARCHAR(64) NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role VARCHAR(40) NOT NULL,
  action VARCHAR(80) NOT NULL,
  module VARCHAR(40) NOT NULL,
  entity_type VARCHAR(40) NOT NULL,
  entity_id TEXT NOT NULL,
  before_json JSONB,
  after_json JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key VARCHAR(160) PRIMARY KEY,
  scope VARCHAR(80) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  status_code INTEGER NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS integration_events (
  id TEXT PRIMARY KEY,
  channel VARCHAR(32) NOT NULL CHECK (channel IN ('EMAIL', 'DOCUMENT_STORAGE', 'VENDOR_API', 'ACCOUNTING_EXPORT')),
  status VARCHAR(20) NOT NULL CHECK (status IN ('QUEUED', 'DELIVERED', 'RETRYING', 'DEAD_LETTER')),
  attempts INTEGER NOT NULL DEFAULT 0,
  payload_json JSONB NOT NULL,
  last_error TEXT,
  idempotency_key VARCHAR(120) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS incident_runs (
  id TEXT PRIMARY KEY,
  scenario VARCHAR(40) NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('INJECTED', 'DIAGNOSED', 'RECOVERED')),
  diagnosis_summary TEXT NOT NULL,
  compensation_actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
