"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BookOpen,
  Boxes,
  Building2,
  ClipboardCheck,
  FileCode2,
  History,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Network,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Store,
  TrendingUp,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErpModule, IncidentScenario, PermissionAction, SafeUser } from "@/lib/erp/types";
import {
  ActiveTab,
  apiFetch,
  canUser,
  DEMO_PERSONAS,
  formatUsd,
  ROLE_LABELS,
  WorkspacePayload,
} from "./erpTypes";
import { OverviewAndFinanceView } from "./OverviewAndFinanceView";
import { ProcurementAndInventoryView } from "./ProcurementAndInventoryView";
import { SalesInvoicesPaymentsView } from "./SalesInvoicesPaymentsView";
import { WorkflowIntegrationsIncidentsView } from "./WorkflowIntegrationsIncidentsView";

interface SessionState {
  accessToken: string;
  refreshToken: string;
  user: SafeUser;
}

const STORAGE_KEY = "enterprisex_session_v1";

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  module: ErpModule;
  icon: typeof LayoutDashboard;
}> = [
  { id: "overview", label: "Executive Overview", module: "dashboard", icon: LayoutDashboard },
  { id: "procurement", label: "Procurement & POs", module: "procurement", icon: ShoppingCart },
  { id: "approvals", label: "Approvals Queue", module: "approvals", icon: ClipboardCheck },
  { id: "inventory", label: "Inventory & Ledger", module: "inventory", icon: Boxes },
  { id: "vendors", label: "Vendors", module: "vendors", icon: Store },
  { id: "sales", label: "Sales & Fulfillment", module: "sales", icon: TrendingUp },
  { id: "invoices", label: "Invoices & Payments", module: "invoices", icon: Receipt },
  { id: "finance", label: "Finance & COA", module: "chart_of_accounts", icon: Landmark },
  { id: "capstone", label: "P2P Capstone Flow", module: "procurement", icon: Workflow },
  { id: "integrations", label: "Integrations", module: "integrations", icon: Network },
  { id: "incidents", label: "Incident Lab", module: "incidents", icon: ShieldAlert },
  { id: "audit", label: "Audit Trail", module: "audit", icon: History },
];

export function ErpApp() {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<SessionState | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [email, setEmail] = useState("admin@enterprisex.local");
  const [password, setPassword] = useState("EnterpriseX!2026");
  const [authError, setAuthError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        setSession(JSON.parse(saved) as SessionState);
      }
    } catch {
      // ignore storage failure
    }
    setHydrated(true);
  }, []);

  function notify(type: "ok" | "err", text: string) {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  }

  const meQuery = useQuery({
    queryKey: ["auth-me", session?.accessToken],
    enabled: Boolean(session?.accessToken),
    queryFn: async () => {
      const res = await apiFetch<{
        user: SafeUser;
        permissions: Partial<Record<ErpModule, PermissionAction[]>>;
      }>("/api/v1/auth/me", {}, session?.accessToken);
      return res.data;
    },
  });

  const workspaceQuery = useQuery({
    queryKey: ["workspace", session?.accessToken],
    enabled: Boolean(session?.accessToken),
    queryFn: async () => {
      const res = await apiFetch<WorkspacePayload>("/api/v1/workspace", {}, session?.accessToken);
      return res.data;
    },
  });

  async function signIn(targetEmail: string, targetPassword: string) {
    setAuthError(null);
    setLoginBusy(true);
    try {
      const res = await apiFetch<{
        user: SafeUser;
        accessToken: string;
        refreshToken: string;
      }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const nextSession: SessionState = {
        user: res.data.user,
        accessToken: res.data.accessToken,
        refreshToken: res.data.refreshToken,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
      setSession(nextSession);
      setActiveTab("overview");
      notify("ok", `Signed in as ${res.data.user.fullName} (${ROLE_LABELS[res.data.user.role]})`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    if (session?.accessToken) {
      await apiFetch(
        "/api/v1/auth/logout",
        { method: "POST", body: JSON.stringify({ refreshToken: session.refreshToken }) },
        session.accessToken
      ).catch(() => {});
    }
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
    queryClient.clear();
  }

  async function handleRefreshToken() {
    if (!session?.refreshToken) return;
    try {
      const res = await apiFetch<{
        user: SafeUser;
        accessToken: string;
        refreshToken: string;
      }>("/api/v1/auth/refresh", {
        method: "POST",
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      });
      const next: SessionState = {
        user: res.data.user,
        accessToken: res.data.accessToken,
        refreshToken: res.data.refreshToken,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSession(next);
      notify("ok", "Session JWT rotated and old refresh token revoked.");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Refresh failed");
    }
  }

  async function mutateAndRefresh<T>(fn: () => Promise<{ data: T; requestId: string }>, okMsg: string) {
    try {
      const res = await fn();
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
      notify("ok", `${okMsg} (Req: ${res.requestId.slice(0, 8)})`);
      return res.data;
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Operation failed");
      throw err;
    }
  }

  if (!hydrated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-500">
        Initializing EnterpriseX ERP...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-slate-950 text-white">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-6 py-14 lg:grid-cols-2 lg:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-300">
              <Building2 className="h-3.5 w-3.5" />
              Project 08 · Modular Enterprise Resource Planning
            </div>
            <h1 className="mt-4 text-4xl font-bold tracking-tight text-white">
              EnterpriseX ERP
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Integrated Finance, Procurement, Inventory, Sales, 3-Way Invoice Matching, Approvals,
              and Incident Recovery. Every transaction preserves double-entry ledger balance and
              immutable stock tracking across modules.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3 text-xs text-slate-300">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                <p className="font-semibold text-white">ACID &amp; Idempotent Workflows</p>
                <p className="mt-1 text-slate-400">Purchase-to-Pay &amp; Order-to-Cash with safe rollback</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                <p className="font-semibold text-white">6-Role RBAC + Limits</p>
                <p className="mt-1 text-slate-400">Org, branch, warehouse &amp; approval limit checks</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                <p className="font-semibold text-white">Polyglot Architecture</p>
                <p className="mt-1 text-slate-400">Next.js 16 + Express + Python FastAPI + PostgreSQL</p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                <p className="font-semibold text-white">OpenAPI &amp; Incident Lab</p>
                <p className="mt-1 text-slate-400">Live failure simulation &amp; automated ledger repair</p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/api-docs"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <FileCode2 className="h-4 w-4 text-blue-400" /> OpenAPI / Swagger Docs
              </Link>
              <Link
                href="/architecture"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <BookOpen className="h-4 w-4 text-emerald-400" /> Architecture &amp; Assessments
              </Link>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-white p-6 text-slate-900 shadow-2xl">
            <h2 className="text-lg font-bold text-slate-900">Sign In to EnterpriseX</h2>
            <p className="mt-1 text-xs text-slate-500">
              Authenticate with JWT + Refresh Rotation or select one of the 6 synthetic ERP roles below.
            </p>

            {authError && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {authError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                signIn(email, password);
              }}
              className="mt-4 space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Work Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={loginBusy}
                className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {loginBusy ? "Authenticating..." : "Sign In"}
              </button>
            </form>

            <div className="mt-5 border-t border-slate-200 pt-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                One-Click Synthetic Role Switcher (Demo Password: EnterpriseX!2026)
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {DEMO_PERSONAS.map((p) => (
                  <button
                    key={p.email}
                    type="button"
                    disabled={loginBusy}
                    onClick={() => {
                      setEmail(p.email);
                      setPassword("EnterpriseX!2026");
                      signIn(p.email, "EnterpriseX!2026");
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left hover:border-blue-400 hover:bg-blue-50/50"
                  >
                    <p className="text-xs font-semibold text-slate-900">{p.label}</p>
                    <p className="text-[11px] text-slate-500">Approval Limit: {p.limit}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const permissions = meQuery.data?.permissions || {};
  const workspace = workspaceQuery.data;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full shrink-0 border-b border-slate-200 bg-slate-950 text-slate-200 lg:w-64 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 font-bold text-white">
              EX
            </div>
            <div>
              <p className="text-sm font-bold text-white">EnterpriseX</p>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">Modular ERP v1.0</p>
            </div>
          </div>
        </div>

        <div className="border-b border-slate-800 px-5 py-3 text-xs">
          <p className="font-semibold text-white">{session.user.fullName}</p>
          <p className="text-[11px] text-blue-300">{ROLE_LABELS[session.user.role]}</p>
          <p className="mt-1 text-[10px] text-slate-400">
            Limit: {formatUsd(session.user.approvalLimitCents)} | Branch: {session.user.branchId}
          </p>
        </div>

        <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-col">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const allowed = canUser(permissions, item.module, "read");
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                disabled={!allowed}
                onClick={() => setActiveTab(item.id)}
                className={`flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-blue-600 text-white"
                    : allowed
                    ? "text-slate-300 hover:bg-slate-900 hover:text-white"
                    : "cursor-not-allowed text-slate-600 opacity-60"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {!allowed && <Lock className="h-3 w-3" />}
              </button>
            );
          })}
        </nav>

        <div className="hidden border-t border-slate-800 p-4 text-xs lg:block space-y-2">
          <Link href="/api-docs" className="flex items-center gap-2 text-slate-300 hover:text-white">
            <FileCode2 className="h-4 w-4 text-blue-400" /> OpenAPI / Swagger
          </Link>
          <Link href="/architecture" className="flex items-center gap-2 text-slate-300 hover:text-white">
            <BookOpen className="h-4 w-4 text-emerald-400" /> Architecture &amp; ER Docs
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3.5">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label || "EnterpriseX"}
            </h1>
            <p className="text-xs text-slate-500">
              {workspace
                ? `${workspace.organizations[0]?.name} · ${workspace.branches[0]?.name}`
                : "Loading ERP telemetry..."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleRefreshToken}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Rotate JWT
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </header>

        {toast && (
          <div
            className={`mx-6 mt-4 rounded-lg border px-4 py-2.5 text-xs font-semibold ${
              toast.type === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {toast.text}
          </div>
        )}

        <main className="flex-1 p-6">
          {workspaceQuery.isError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">
              Session expired or unauthorized. Please sign out and sign back in.
            </div>
          )}

          {!workspace && !workspaceQuery.isError && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Activity className="h-4 w-4 animate-spin" /> Loading modular ERP state...
            </div>
          )}

          {workspace && (activeTab === "overview" || activeTab === "finance") && (
            <OverviewAndFinanceView
              workspace={workspace}
              mode={activeTab}
              accessToken={session.accessToken}
              canWriteFinance={canUser(permissions, "chart_of_accounts", "write")}
              onNavigate={(t) => setActiveTab(t)}
              onCreateAccount={async (payload) => {
                await mutateAndRefresh(
                  () =>
                    apiFetch(
                      "/api/v1/accounts",
                      { method: "POST", body: JSON.stringify(payload) },
                      session.accessToken
                    ),
                  `GL account ${payload.code} created`
                );
              }}
              onPostJournal={async (payload) => {
                await mutateAndRefresh(
                  () =>
                    apiFetch(
                      "/api/v1/journals",
                      {
                        method: "POST",
                        headers: { "Idempotency-Key": `je-${Date.now()}` },
                        body: JSON.stringify(payload),
                      },
                      session.accessToken
                    ),
                  "Double-entry journal posted"
                );
              }}
            />
          )}

          {workspace &&
            (activeTab === "procurement" ||
              activeTab === "approvals" ||
              activeTab === "inventory" ||
              activeTab === "vendors") && (
              <ProcurementAndInventoryView
                workspace={workspace}
                mode={activeTab}
                permissions={{
                  canWritePo: canUser(permissions, "procurement", "write"),
                  canApprove: canUser(permissions, "approvals", "approve"),
                  canReceive: canUser(permissions, "goods_receipts", "write"),
                  canWriteVendor: canUser(permissions, "vendors", "write"),
                }}
                onCreatePo={async (payload) => {
                  await mutateAndRefresh(
                    () =>
                      apiFetch(
                        "/api/v1/purchase-orders",
                        {
                          method: "POST",
                          headers: { "Idempotency-Key": `po-${Date.now()}` },
                          body: JSON.stringify({
                            vendorId: payload.vendorId,
                            warehouseId: payload.warehouseId,
                            submitForApproval: true,
                            lines: [{ itemId: payload.itemId, qtyOrdered: payload.qtyOrdered }],
                          }),
                        },
                        session.accessToken
                      ),
                    "Purchase order submitted"
                  );
                }}
                onDecideApproval={async (id, decision) => {
                  await mutateAndRefresh(
                    () =>
                      apiFetch(
                        `/api/v1/approvals/${id}/decide`,
                        { method: "POST", body: JSON.stringify({ decision, note: `${decision} via UI` }) },
                        session.accessToken
                      ),
                    `Approval ${decision}`
                  );
                }}
                onPostGrn={async (poId) => {
                  await mutateAndRefresh(
                    () =>
                      apiFetch(
                        "/api/v1/goods-receipts",
                        {
                          method: "POST",
                          headers: { "Idempotency-Key": `grn-${poId}-${Date.now()}` },
                          body: JSON.stringify({ poId }),
                        },
                        session.accessToken
                      ),
                    "Goods receipt & GL inventory accrual posted"
                  );
                }}
                onCreateVendor={async (payload) => {
                  await mutateAndRefresh(
                    () =>
                      apiFetch(
                        "/api/v1/vendors",
                        { method: "POST", body: JSON.stringify(payload) },
                        session.accessToken
                      ),
                    `Vendor ${payload.code} registered`
                  );
                }}
              />
            )}

          {workspace && (activeTab === "sales" || activeTab === "invoices") && (
            <SalesInvoicesPaymentsView
              workspace={workspace}
              mode={activeTab}
              permissions={{
                canWriteSales: canUser(permissions, "sales", "write"),
                canWriteInvoices: canUser(permissions, "invoices", "write"),
                canWritePayments: canUser(permissions, "payments", "write"),
              }}
              onCreateSalesOrder={async (payload) => {
                await mutateAndRefresh(
                  () =>
                    apiFetch(
                      "/api/v1/sales-orders",
                      {
                        method: "POST",
                        body: JSON.stringify({
                          customerId: payload.customerId,
                          warehouseId: payload.warehouseId,
                          lines: [{ itemId: payload.itemId, qtyOrdered: payload.qtyOrdered }],
                        }),
                      },
                      session.accessToken
                    ),
                  "Sales order created & stock reserved"
                );
              }}
              onFulfillSalesOrder={async (soId) => {
                await mutateAndRefresh(
                  () =>
                    apiFetch(
                      `/api/v1/sales-orders/${soId}/fulfill`,
                      { method: "POST" },
                      session.accessToken
                    ),
                  "Sales order fulfilled & COGS posted"
                );
              }}
              onCreateInvoice={async (payload) => {
                await mutateAndRefresh(
                  () =>
                    apiFetch(
                      "/api/v1/invoices",
                      {
                        method: "POST",
                        headers: { "Idempotency-Key": `inv-${Date.now()}` },
                        body: JSON.stringify(payload),
                      },
                      session.accessToken
                    ),
                  `${payload.direction} invoice matched & posted`
                );
              }}
              onPayInvoice={async (invoiceId) => {
                await mutateAndRefresh(
                  () =>
                    apiFetch(
                      "/api/v1/payments",
                      {
                        method: "POST",
                        headers: { "Idempotency-Key": `pay-${invoiceId}-${Date.now()}` },
                        body: JSON.stringify({ invoiceId, method: "ACH" }),
                      },
                      session.accessToken
                    ),
                  "Payment settled & GL balanced"
                );
              }}
            />
          )}

          {workspace &&
            (activeTab === "capstone" ||
              activeTab === "integrations" ||
              activeTab === "incidents" ||
              activeTab === "audit") && (
              <WorkflowIntegrationsIncidentsView
                workspace={workspace}
                mode={activeTab}
                onRunCapstone={async (payload) =>
                  mutateAndRefresh(
                    () =>
                      apiFetch(
                        "/api/v1/workflows/purchase-to-pay",
                        { method: "POST", body: JSON.stringify(payload) },
                        session.accessToken
                      ),
                    payload.simulateFailureAt === "NONE"
                      ? "Full Purchase-to-Pay workflow committed"
                      : "Simulated failure safely rolled back"
                  )
                }
                onDispatchIntegration={async (channel, simulateTransientFailure) => {
                  await mutateAndRefresh(
                    () =>
                      apiFetch(
                        "/api/v1/integrations",
                        {
                          method: "POST",
                          headers: { "Idempotency-Key": `intg-${channel}-${Date.now()}` },
                          body: JSON.stringify({
                            channel,
                            simulateTransientFailure,
                            payload: { triggeredBy: session.user.email, timestamp: new Date().toISOString() },
                          }),
                        },
                        session.accessToken
                      ),
                    `Integration event (${channel}) dispatched`
                  );
                }}
                onRetryIntegration={async (retryEventId) => {
                  await mutateAndRefresh(
                    () =>
                      apiFetch(
                        "/api/v1/integrations",
                        { method: "POST", body: JSON.stringify({ retryEventId }) },
                        session.accessToken
                      ),
                    "Integration retry processed"
                  );
                }}
                onInjectIncident={async (scenario: IncidentScenario) => {
                  await mutateAndRefresh(
                    () =>
                      apiFetch(
                        "/api/v1/incidents",
                        { method: "POST", body: JSON.stringify({ scenario }) },
                        session.accessToken
                      ),
                    `Incident scenario ${scenario} injected`
                  );
                }}
                onRecoverIncidents={async () => {
                  await mutateAndRefresh(
                    () =>
                      apiFetch(
                        "/api/v1/incidents",
                        { method: "POST", body: JSON.stringify({ action: "recover" }) },
                        session.accessToken
                      ),
                    "Automated incident remediation completed"
                  );
                }}
              />
            )}
        </main>
      </div>
    </div>
  );
}
