export type UserRole =
  | "procurement_officer"
  | "warehouse_operator"
  | "sales_user"
  | "finance_officer"
  | "department_manager"
  | "erp_admin";

export type ErpModule =
  | "dashboard"
  | "chart_of_accounts"
  | "vendors"
  | "procurement"
  | "goods_receipts"
  | "inventory"
  | "sales"
  | "invoices"
  | "payments"
  | "approvals"
  | "reporting"
  | "audit"
  | "integrations"
  | "incidents"
  | "admin";

export type PermissionAction = "read" | "write" | "approve";

export interface Organization {
  id: string;
  code: string;
  name: string;
  baseCurrency: string;
}

export interface Branch {
  id: string;
  orgId: string;
  code: string;
  name: string;
  country: string;
  timezone: string;
}

export interface Department {
  id: string;
  branchId: string;
  code: string;
  name: string;
  monthlyBudgetCents: number;
}

export interface Warehouse {
  id: string;
  branchId: string;
  code: string;
  name: string;
  location: string;
  isActive: boolean;
}

export interface User {
  id: string;
  orgId: string;
  branchId: string;
  departmentId: string;
  warehouseId: string | null;
  email: string;
  fullName: string;
  passwordHash: string;
  role: UserRole;
  approvalLimitCents: number;
  isActive: boolean;
  createdAt: string;
}

export interface SafeUser {
  id: string;
  orgId: string;
  branchId: string;
  departmentId: string;
  warehouseId: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  approvalLimitCents: number;
  isActive: boolean;
}

export interface RevokedToken {
  jti: string;
  userId: string;
  revokedAt: string;
  expiresAt: string;
}

export interface FinancialPeriod {
  id: string;
  orgId: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  status: "OPEN" | "CLOSED" | "LOCKED";
  closedBy?: string | null;
  closedAt?: string | null;
}

export type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
export type NormalBalance = "DEBIT" | "CREDIT";

export interface ChartOfAccount {
  id: string;
  orgId: string;
  code: string;
  name: string;
  accountType: AccountType;
  normalBalance: NormalBalance;
  parentId?: string | null;
  isActive: boolean;
}

export interface TaxRule {
  id: string;
  orgId: string;
  code: string;
  name: string;
  rateBps: number;
  region: string;
  accountId: string;
  isActive: boolean;
}

export interface JournalLine {
  id: string;
  accountId: string;
  accountCode: string;
  accountName: string;
  debitCents: number;
  creditCents: number;
  memo: string;
}

export interface JournalEntry {
  id: string;
  orgId: string;
  periodId: string;
  entryNumber: string;
  sourceType: string;
  sourceId: string;
  description: string;
  status: "DRAFT" | "POSTED" | "REVERSED";
  idempotencyKey?: string | null;
  postedBy: string;
  postedAt: string;
  lines: JournalLine[];
}

export interface Vendor {
  id: string;
  orgId: string;
  code: string;
  name: string;
  taxId: string;
  email: string;
  paymentTermsDays: number;
  status: "ACTIVE" | "HOLD" | "BLOCKED";
  rating: number;
  createdAt: string;
}

export interface Customer {
  id: string;
  orgId: string;
  code: string;
  name: string;
  email: string;
  creditLimitCents: number;
  status: "ACTIVE" | "HOLD" | "BLOCKED";
  createdAt: string;
}

export interface Item {
  id: string;
  orgId: string;
  sku: string;
  name: string;
  category: string;
  uom: string;
  unitCostCents: number;
  unitPriceCents: number;
  taxCode: string;
  reorderPoint: number;
  valuationMethod: "WEIGHTED_AVG" | "FIFO";
}

export type PurchaseOrderStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "PARTIALLY_RECEIVED"
  | "RECEIVED"
  | "INVOICED"
  | "PAID"
  | "CANCELLED"
  | "ROLLED_BACK";

export interface PurchaseOrderLine {
  id: string;
  itemId: string;
  sku: string;
  itemName: string;
  qtyOrdered: number;
  qtyReceived: number;
  unitCostCents: number;
  taxBps: number;
  lineTotalCents: number;
}

export interface PurchaseOrder {
  id: string;
  orgId: string;
  branchId: string;
  departmentId: string;
  warehouseId: string;
  poNumber: string;
  vendorId: string;
  vendorName: string;
  status: PurchaseOrderStatus;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  createdBy: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  idempotencyKey?: string | null;
  version: number;
  createdAt: string;
  lines: PurchaseOrderLine[];
}

export interface GoodsReceiptLine {
  id: string;
  poLineId: string;
  itemId: string;
  sku: string;
  itemName: string;
  qtyReceived: number;
  unitCostCents: number;
}

export interface GoodsReceipt {
  id: string;
  orgId: string;
  warehouseId: string;
  grnNumber: string;
  poId: string;
  poNumber: string;
  status: "DRAFT" | "POSTED" | "REVERSED";
  receivedBy: string;
  receivedAt: string;
  journalEntryId?: string | null;
  idempotencyKey?: string | null;
  lines: GoodsReceiptLine[];
}

export interface StockBalance {
  id: string;
  warehouseId: string;
  warehouseName: string;
  itemId: string;
  sku: string;
  itemName: string;
  qtyOnHand: number;
  qtyReserved: number;
  avgCostCents: number;
  totalValueCents: number;
  reorderPoint: number;
  valuationMethod: "WEIGHTED_AVG" | "FIFO";
  version: number;
}

export interface StockLedgerEntry {
  id: string;
  orgId: string;
  warehouseId: string;
  itemId: string;
  sku: string;
  movementType: "RECEIPT" | "ISSUE" | "RESERVE" | "RELEASE" | "ADJUSTMENT" | "REVERSAL";
  qtyDelta: number;
  unitCostCents: number;
  valueDeltaCents: number;
  balanceQtyAfter: number;
  balanceValueAfter: number;
  referenceType: string;
  referenceId: string;
  createdBy: string;
  createdAt: string;
}

export type SalesOrderStatus =
  | "DRAFT"
  | "CONFIRMED"
  | "ALLOCATED"
  | "FULFILLED"
  | "INVOICED"
  | "PAID"
  | "CANCELLED";

export interface SalesOrderLine {
  id: string;
  itemId: string;
  sku: string;
  itemName: string;
  qtyOrdered: number;
  qtyAllocated: number;
  unitPriceCents: number;
  taxBps: number;
  lineTotalCents: number;
}

export interface SalesOrder {
  id: string;
  orgId: string;
  branchId: string;
  warehouseId: string;
  soNumber: string;
  customerId: string;
  customerName: string;
  status: SalesOrderStatus;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  createdBy: string;
  version: number;
  createdAt: string;
  lines: SalesOrderLine[];
}

export interface Invoice {
  id: string;
  orgId: string;
  invoiceNumber: string;
  direction: "AP" | "AR";
  vendorId?: string | null;
  customerId?: string | null;
  counterpartyName: string;
  poId?: string | null;
  grnId?: string | null;
  soId?: string | null;
  status: "DRAFT" | "MATCHED" | "POSTED" | "PARTIALLY_PAID" | "PAID" | "VOIDED";
  matchStatus: "UNMATCHED" | "THREE_WAY_MATCHED" | "VARIANCE_HOLD" | "NOT_APPLICABLE";
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  paidCents: number;
  dueDate: string;
  journalEntryId?: string | null;
  idempotencyKey?: string | null;
  version: number;
  createdAt: string;
}

export interface Payment {
  id: string;
  orgId: string;
  paymentNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  direction: "OUTBOUND" | "INBOUND";
  method: "BANK_WIRE" | "ACH" | "CORPORATE_CARD";
  amountCents: number;
  status: "PENDING" | "COMPLETED" | "REVERSED" | "FAILED";
  referenceCode: string;
  journalEntryId?: string | null;
  idempotencyKey?: string | null;
  processedBy: string;
  paidAt: string;
}

export interface Approval {
  id: string;
  orgId: string;
  entityType: "PURCHASE_ORDER" | "VENDOR_ONBOARDING" | "PERIOD_CLOSE";
  entityId: string;
  entityCode: string;
  requestedBy: string;
  requestedByName: string;
  approverId?: string | null;
  approverName?: string | null;
  amountCents: number;
  requiredLimitCents: number;
  status: "PENDING" | "APPROVED" | "REJECTED" | "ESCALATED";
  decisionNote?: string | null;
  decidedAt?: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  orgId: string;
  requestId: string;
  actorId: string;
  actorRole: UserRole | "system";
  action: string;
  module: ErpModule | "system";
  entityType: string;
  entityId: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  ipAddress: string;
  createdAt: string;
}

export interface IdempotencyRecord {
  key: string;
  scope: string;
  requestHash: string;
  statusCode: number;
  responseJson: unknown;
  createdAt: string;
}

export interface IntegrationEvent {
  id: string;
  channel: "EMAIL" | "DOCUMENT_STORAGE" | "VENDOR_API" | "ACCOUNTING_EXPORT";
  status: "QUEUED" | "DELIVERED" | "RETRYING" | "DEAD_LETTER";
  attempts: number;
  payload: Record<string, unknown>;
  lastError?: string | null;
  idempotencyKey?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type IncidentScenario =
  | "LEDGER_IMBALANCE"
  | "DUPLICATE_INVOICE"
  | "STOCK_VALUATION_DRIFT"
  | "PARTIAL_WORKFLOW"
  | "CROSS_MODULE_MISMATCH";

export interface IncidentRun {
  id: string;
  scenario: IncidentScenario;
  status: "INJECTED" | "DIAGNOSED" | "RECOVERED";
  diagnosisSummary: string;
  compensationActions: string[];
  createdAt: string;
  resolvedAt?: string | null;
}

export interface ErpDatabaseState {
  version: number;
  sequences: {
    po: number;
    grn: number;
    so: number;
    inv: number;
    pay: number;
    je: number;
    apr: number;
    aud: number;
    intg: number;
    inc: number;
  };
  organizations: Organization[];
  branches: Branch[];
  departments: Department[];
  warehouses: Warehouse[];
  users: User[];
  revokedTokens: RevokedToken[];
  financialPeriods: FinancialPeriod[];
  chartOfAccounts: ChartOfAccount[];
  taxRules: TaxRule[];
  journalEntries: JournalEntry[];
  vendors: Vendor[];
  customers: Customer[];
  items: Item[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  stockBalances: StockBalance[];
  stockLedger: StockLedgerEntry[];
  salesOrders: SalesOrder[];
  invoices: Invoice[];
  payments: Payment[];
  approvals: Approval[];
  auditLogs: AuditLog[];
  idempotencyKeys: Record<string, IdempotencyRecord>;
  integrationEvents: IntegrationEvent[];
  incidentRuns: IncidentRun[];
}
