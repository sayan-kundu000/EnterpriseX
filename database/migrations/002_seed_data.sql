-- ============================================================================
-- EnterpriseX ERP — PostgreSQL Migration 002: Synthetic Seed Dataset
-- Safe synthetic data only (no real PII, financials, or production secrets).
-- ============================================================================

INSERT INTO organizations (id, code, name, base_currency) VALUES
  ('org-1', 'ENTX', 'EnterpriseX Global Manufacturing Corp', 'USD')
ON CONFLICT (id) DO NOTHING;

INSERT INTO branches (id, org_id, code, name, country, timezone) VALUES
  ('br-nyc', 'org-1', 'NYC', 'North America HQ (New York)', 'United States', 'America/New_York'),
  ('br-blr', 'org-1', 'BLR', 'APAC Operations Hub (Bengaluru)', 'India', 'Asia/Kolkata')
ON CONFLICT (id) DO NOTHING;

INSERT INTO departments (id, branch_id, code, name, monthly_budget_cents) VALUES
  ('dept-proc', 'br-nyc', 'PROC', 'Strategic Procurement', 25000000),
  ('dept-ops', 'br-nyc', 'OPS', 'Warehouse & Logistics', 18000000),
  ('dept-sales', 'br-nyc', 'SALES', 'Enterprise Sales', 30000000),
  ('dept-fin', 'br-nyc', 'FIN', 'Corporate Finance', 15000000),
  ('dept-it', 'br-blr', 'ENG', 'Platform & Systems', 20000000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO warehouses (id, branch_id, code, name, location) VALUES
  ('wh-east', 'br-nyc', 'WH-EAST', 'Newark Central Fulfillment', 'Newark, NJ'),
  ('wh-west', 'br-nyc', 'WH-WEST', 'Chicago Distribution Center', 'Chicago, IL'),
  ('wh-apac', 'br-blr', 'WH-BLR', 'Bengaluru Tech Hub Depot', 'Bengaluru, IN')
ON CONFLICT (id) DO NOTHING;

-- Demo password for all synthetic demo users: "EnterpriseX!2026" (PBKDF2-SHA256 / scrypt hash verified at runtime)
INSERT INTO users (id, org_id, branch_id, department_id, warehouse_id, email, full_name, password_hash, role, approval_limit_cents) VALUES
  ('usr-admin', 'org-1', 'br-nyc', 'dept-fin', 'wh-east', 'admin@enterprisex.local', 'Aarav Mehta (ERP Admin)', 'scrypt:demo:admin', 'erp_admin', 100000000),
  ('usr-mgr', 'org-1', 'br-nyc', 'dept-proc', 'wh-east', 'manager@enterprisex.local', 'Priya Nair (Department Manager)', 'scrypt:demo:mgr', 'department_manager', 25000000),
  ('usr-proc', 'org-1', 'br-nyc', 'dept-proc', 'wh-east', 'procurement@enterprisex.local', 'Rohan Verma (Procurement Officer)', 'scrypt:demo:proc', 'procurement_officer', 5000000),
  ('usr-wh', 'org-1', 'br-nyc', 'dept-ops', 'wh-east', 'warehouse@enterprisex.local', 'Marcus Cole (Warehouse Operator)', 'scrypt:demo:wh', 'warehouse_operator', 0),
  ('usr-sales', 'org-1', 'br-nyc', 'dept-sales', 'wh-east', 'sales@enterprisex.local', 'Elena Vance (Sales User)', 'scrypt:demo:sales', 'sales_user', 2000000),
  ('usr-fin', 'org-1', 'br-nyc', 'dept-fin', 'wh-east', 'finance@enterprisex.local', 'David Kim (Finance Officer)', 'scrypt:demo:fin', 'finance_officer', 50000000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO financial_periods (id, org_id, code, name, start_date, end_date, status) VALUES
  ('fp-2026-11', 'org-1', '2026-11', 'November 2026', '2026-11-01', '2026-11-30', 'CLOSED'),
  ('fp-2026-12', 'org-1', '2026-12', 'December 2026', '2026-12-01', '2026-12-31', 'OPEN')
ON CONFLICT (id) DO NOTHING;

INSERT INTO chart_of_accounts (id, org_id, code, name, account_type, normal_balance) VALUES
  ('coa-1000', 'org-1', '1000', 'Operating Cash & Bank', 'ASSET', 'DEBIT'),
  ('coa-1200', 'org-1', '1200', 'Accounts Receivable', 'ASSET', 'DEBIT'),
  ('coa-1400', 'org-1', '1400', 'Inventory Asset', 'ASSET', 'DEBIT'),
  ('coa-1500', 'org-1', '1500', 'Input VAT Recoverable', 'ASSET', 'DEBIT'),
  ('coa-2000', 'org-1', '2000', 'Accounts Payable', 'LIABILITY', 'CREDIT'),
  ('coa-2100', 'org-1', '2100', 'GRN Clearing Liability', 'LIABILITY', 'CREDIT'),
  ('coa-2200', 'org-1', '2200', 'Output VAT Payable', 'LIABILITY', 'CREDIT'),
  ('coa-3000', 'org-1', '3000', 'Retained Earnings', 'EQUITY', 'CREDIT'),
  ('coa-4000', 'org-1', '4000', 'Product Sales Revenue', 'REVENUE', 'CREDIT'),
  ('coa-5000', 'org-1', '5000', 'Cost of Goods Sold', 'EXPENSE', 'DEBIT'),
  ('coa-6100', 'org-1', '6100', 'Procurement & Freight Expense', 'EXPENSE', 'DEBIT')
ON CONFLICT (id) DO NOTHING;

INSERT INTO tax_rules (id, org_id, code, name, rate_bps, region, account_id) VALUES
  ('tax-std', 'org-1', 'VAT_STD', 'Standard Commercial Tax (10%)', 1000, 'US-EAST', 'coa-2200'),
  ('tax-red', 'org-1', 'VAT_RED', 'Reduced Hardware Tax (5%)', 500, 'US-EAST', 'coa-2200'),
  ('tax-zero', 'org-1', 'EXEMPT', 'Tax Exempt / Export (0%)', 0, 'GLOBAL', 'coa-2200')
ON CONFLICT (id) DO NOTHING;

INSERT INTO vendors (id, org_id, code, name, tax_id, email, payment_terms_days, status, rating) VALUES
  ('vnd-1', 'org-1', 'VND-APEX', 'Apex Industrial Components Ltd', 'US-TIN-884120', 'billing@apexindustrial.example', 30, 'ACTIVE', 4.85),
  ('vnd-2', 'org-1', 'VND-NOVA', 'Nova Semiconductor Supply', 'US-TIN-992310', 'ar@novasemi.example', 45, 'ACTIVE', 4.70),
  ('vnd-3', 'org-1', 'VND-KINETIC', 'Kinetic Packaging & Logistics', 'US-TIN-441098', 'accounts@kineticpack.example', 15, 'ACTIVE', 4.40)
ON CONFLICT (id) DO NOTHING;

INSERT INTO customers (id, org_id, code, name, email, credit_limit_cents, status) VALUES
  ('cust-1', 'org-1', 'CUST-HORIZON', 'Horizon Retail Systems Inc', 'ap@horizonretail.example', 50000000, 'ACTIVE'),
  ('cust-2', 'org-1', 'CUST-MERIDIAN', 'Meridian Robotics Corp', 'finance@meridianrobotics.example', 75000000, 'ACTIVE'),
  ('cust-3', 'org-1', 'CUST-SUMMIT', 'Summit Cloud Infrastructure', 'procurement@summitcloud.example', 40000000, 'ACTIVE')
ON CONFLICT (id) DO NOTHING;

INSERT INTO items (id, org_id, sku, name, category, uom, unit_cost_cents, unit_price_cents, tax_code, reorder_point, valuation_method) VALUES
  ('itm-1', 'org-1', 'SKU-SRV-100', 'Enterprise Rack Server Unit X1', 'Compute Hardware', 'EA', 120000, 185000, 'VAT_STD', 10, 'WEIGHTED_AVG'),
  ('itm-2', 'org-1', 'SKU-NET-24P', 'Managed 24-Port Fiber Switch', 'Networking', 'EA', 45000, 72000, 'VAT_STD', 15, 'WEIGHTED_AVG'),
  ('itm-3', 'org-1', 'SKU-UPS-3K', 'Smart Online 3kVA UPS Backup', 'Power Systems', 'EA', 60000, 95000, 'VAT_RED', 8, 'FIFO'),
  ('itm-4', 'org-1', 'SKU-CAB-42U', 'Reinforced 42U Server Enclosure', 'Infrastructure', 'EA', 85000, 132000, 'VAT_STD', 5, 'WEIGHTED_AVG')
ON CONFLICT (id) DO NOTHING;

INSERT INTO stock_balances (id, warehouse_id, item_id, qty_on_hand, qty_reserved, avg_cost_cents, total_value_cents, version) VALUES
  ('sb-1', 'wh-east', 'itm-1', 25, 0, 120000, 3000000, 1),
  ('sb-2', 'wh-east', 'itm-2', 40, 0, 45000, 1800000, 1),
  ('sb-3', 'wh-east', 'itm-3', 18, 0, 60000, 1080000, 1),
  ('sb-4', 'wh-east', 'itm-4', 12, 0, 85000, 1020000, 1)
ON CONFLICT (id) DO NOTHING;
