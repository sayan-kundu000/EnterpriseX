import type {
  Approval,
  AuditLog,
  Branch,
  ChartOfAccount,
  Customer,
  Department,
  ErpModule,
  FinancialPeriod,
  GoodsReceipt,
  IncidentRun,
  IntegrationEvent,
  Invoice,
  Item,
  JournalEntry,
  Organization,
  Payment,
  PermissionAction,
  PurchaseOrder,
  SafeUser,
  SalesOrder,
  StockBalance,
  StockLedgerEntry,
  TaxRule,
  UserRole,
  Vendor,
  Warehouse,
} from "@/lib/erp/types";

export interface WorkspacePayload {
  currentUser: SafeUser;
  persistenceMode: string;
  organizations: Organization[];
  branches: Branch[];
  departments: Department[];
  warehouses: Warehouse[];
  users: SafeUser[];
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
  integrationEvents: IntegrationEvent[];
  incidentRuns: IncidentRun[];
  analytics: {
    generatedAt: string;
    kpis: {
      cashCents: number;
      inventoryValueCents: number;
      totalProcurementSpendCents: number;
      totalSalesRevenueOrdersCents: number;
      revenueCents: number;
      expenseCents: number;
      netIncomeCents: number;
      apOutstandingCents: number;
      arOutstandingCents: number;
      pendingApprovalsCount: number;
      lowStockCount: number;
    };
    trialBalance: {
      isBalanced: boolean;
      totalDebitsCents: number;
      totalCreditsCents: number;
      imbalanceCents: number;
      accounts: Array<{
        accountId: string;
        code: string;
        name: string;
        type: string;
        debitCents: number;
        creditCents: number;
        netCents: number;
      }>;
    };
    lowStockAlerts: StockBalance[];
    vendorSpend: Array<{
      vendorId: string;
      vendorName: string;
      poCount: number;
      spendCents: number;
    }>;
  };
  diagnostics: {
    healthy: boolean;
    issueCount: number;
    issues: Array<{ code: string; severity: string; entityId: string; detail: string }>;
  };
}

export type ActiveTab =
  | "overview"
  | "procurement"
  | "approvals"
  | "inventory"
  | "vendors"
  | "sales"
  | "invoices"
  | "finance"
  | "capstone"
  | "integrations"
  | "incidents"
  | "audit";

export const ROLE_LABELS: Record<UserRole, string> = {
  erp_admin: "ERP Administrator",
  department_manager: "Department Manager",
  procurement_officer: "Procurement Officer",
  warehouse_operator: "Warehouse Operator",
  sales_user: "Sales User",
  finance_officer: "Finance Officer",
};

export const DEMO_PERSONAS: Array<{
  email: string;
  role: UserRole;
  label: string;
  limit: string;
}> = [
  { email: "admin@enterprisex.local", role: "erp_admin", label: "Aarav Mehta — ERP Admin", limit: "$1,000,000" },
  { email: "manager@enterprisex.local", role: "department_manager", label: "Priya Nair — Dept Manager", limit: "$250,000" },
  { email: "procurement@enterprisex.local", role: "procurement_officer", label: "Rohan Verma — Procurement", limit: "$5,000" },
  { email: "warehouse@enterprisex.local", role: "warehouse_operator", label: "Marcus Cole — Warehouse", limit: "$0" },
  { email: "sales@enterprisex.local", role: "sales_user", label: "Elena Vance — Sales", limit: "$20,000" },
  { email: "finance@enterprisex.local", role: "finance_officer", label: "David Kim — Finance", limit: "$500,000" },
];

export function formatUsd(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(cents) / 100;
  return `${neg ? "-" : ""}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "PAID":
    case "APPROVED":
    case "POSTED":
    case "COMPLETED":
    case "DELIVERED":
    case "RECOVERED":
    case "ACTIVE":
    case "THREE_WAY_MATCHED":
    case "FULFILLED":
    case "OPEN":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "PENDING":
    case "PENDING_APPROVAL":
    case "PARTIALLY_RECEIVED":
    case "PARTIALLY_PAID":
    case "RETRYING":
    case "ALLOCATED":
    case "CONFIRMED":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "REJECTED":
    case "CANCELLED":
    case "ROLLED_BACK":
    case "VOIDED":
    case "REVERSED":
    case "VARIANCE_HOLD":
    case "INJECTED":
    case "DEAD_LETTER":
      return "bg-rose-50 text-rose-700 border-rose-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
  accessToken?: string | null
): Promise<{ data: T; requestId: string }> {
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  const res = await fetch(url, { ...options, headers, credentials: "include" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.ok === false) {
    const msg = body?.error?.message || body?.message || `Request failed (${res.status})`;
    const code = body?.error?.code || "API_ERROR";
    throw new Error(`[${code}] ${msg}`);
  }
  return { data: body.data as T, requestId: body.requestId || "" };
}

export function canUser(
  permissions: Partial<Record<ErpModule, PermissionAction[]>>,
  module: ErpModule,
  action: PermissionAction
): boolean {
  const list = permissions[module];
  return Boolean(list && list.includes(action));
}
