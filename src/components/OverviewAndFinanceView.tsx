"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, PlusCircle, ShieldCheck } from "lucide-react";
import { formatUsd, statusBadgeClass, WorkspacePayload } from "./erpTypes";

interface Props {
  workspace: WorkspacePayload;
  mode: "overview" | "finance";
  canWriteFinance: boolean;
  onCreateAccount: (payload: {
    code: string;
    name: string;
    accountType: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
    normalBalance: "DEBIT" | "CREDIT";
  }) => Promise<void>;
  onPostJournal: (payload: {
    periodId: string;
    description: string;
    lines: Array<{ accountId: string; debitCents: number; creditCents: number; memo: string }>;
  }) => Promise<void>;
  onNavigate: (tab: "capstone" | "approvals" | "incidents" | "procurement") => void;
  accessToken: string | null;
}

export function OverviewAndFinanceView({
  workspace,
  mode,
  canWriteFinance,
  onCreateAccount,
  onPostJournal,
  onNavigate,
  accessToken,
}: Props) {
  const { kpis, trialBalance, vendorSpend, lowStockAlerts } = workspace.analytics;

  const [accCode, setAccCode] = useState("");
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<"ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE">("EXPENSE");
  const [jeDesc, setJeDesc] = useState("Office infrastructure service accrual");
  const [debitAcc, setDebitAcc] = useState("coa-6100");
  const [creditAcc, setCreditAcc] = useState("coa-1000");
  const [amountUsd, setAmountUsd] = useState("450");
  const [busy, setBusy] = useState(false);

  const maxVendorSpend = Math.max(1, ...vendorSpend.map((v) => v.spendCents));

  async function handleAccountSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const normalBalance = accType === "ASSET" || accType === "EXPENSE" ? "DEBIT" : "CREDIT";
      await onCreateAccount({ code: accCode, name: accName, accountType: accType, normalBalance });
      setAccCode("");
      setAccName("");
    } finally {
      setBusy(false);
    }
  }

  async function handleJournalSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const cents = Math.round(Number(amountUsd) * 100);
      await onPostJournal({
        periodId: "fp-2026-12",
        description: jeDesc,
        lines: [
          { accountId: debitAcc, debitCents: cents, creditCents: 0, memo: jeDesc },
          { accountId: creditAcc, debitCents: 0, creditCents: cents, memo: jeDesc },
        ],
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCsvExport() {
    const res = await fetch("/api/v1/reports?format=csv", {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      credentials: "include",
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "enterprisex-trial-balance.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (mode === "overview") {
    return (
      <div className="space-y-6">
        {/* System Health & Balance Banner */}
        <div
          className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${
            trialBalance.isBalanced && workspace.diagnostics.healthy
              ? "border-emerald-200 bg-emerald-50/70"
              : "border-rose-200 bg-rose-50"
          }`}
        >
          <div className="flex items-center gap-3">
            {trialBalance.isBalanced && workspace.diagnostics.healthy ? (
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-6 w-6 text-rose-600" />
            )}
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {trialBalance.isBalanced && workspace.diagnostics.healthy
                  ? "Cross-Module Integrity & General Ledger Balanced"
                  : `${workspace.diagnostics.issueCount} Integrity Incident(s) Detected`}
              </p>
              <p className="text-xs text-slate-600 tabular-nums">
                Trial Balance Debits: {formatUsd(trialBalance.totalDebitsCents)} | Credits:{" "}
                {formatUsd(trialBalance.totalCreditsCents)} | Storage: {workspace.persistenceMode}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigate("capstone")}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Run P2P Capstone Flow
            </button>
            <button
              onClick={() => onNavigate("approvals")}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Approvals ({kpis.pendingApprovalsCount})
            </button>
            <button
              onClick={() => onNavigate("incidents")}
              className="rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              Incident Lab
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Operating Cash & Bank" value={formatUsd(kpis.cashCents)} sub="GL Account 1000" />
          <KpiCard label="Inventory Asset Valuation" value={formatUsd(kpis.inventoryValueCents)} sub={`${workspace.stockBalances.length} Active SKUs`} />
          <KpiCard label="Committed Procurement" value={formatUsd(kpis.totalProcurementSpendCents)} sub={`${workspace.purchaseOrders.length} Purchase Orders`} />
          <KpiCard label="Sales Book & AR Open" value={formatUsd(kpis.totalSalesRevenueOrdersCents)} sub={`AR Open: ${formatUsd(kpis.arOutstandingCents)}`} />
        </div>

        {/* Charts + Operational Alerts */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Procurement Spend by Vendor</h3>
                <p className="text-xs text-slate-500">Live aggregation across active purchase orders</p>
              </div>
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
                Real-Time GL Sync
              </span>
            </div>
            <div className="space-y-4">
              {vendorSpend.map((v) => {
                const pct = Math.max(4, Math.round((v.spendCents / maxVendorSpend) * 100));
                return (
                  <div key={v.vendorId}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-medium text-slate-800">{v.vendorName}</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatUsd(v.spendCents)} ({v.poCount} POs)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Role Scope & Control Limits</h3>
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <span className="text-slate-500">Signed-in User</span>
                <span className="font-semibold text-slate-900">{workspace.currentUser.fullName}</span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <span className="text-slate-500">Approval Limit</span>
                <span className="font-semibold text-emerald-700 tabular-nums">
                  {formatUsd(workspace.currentUser.approvalLimitCents)}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <span className="text-slate-500">Active Period</span>
                <span className="font-semibold text-slate-900">2026-12 (OPEN)</span>
              </div>
              <div className="flex justify-between pb-1">
                <span className="text-slate-500">Low-Stock Alerts</span>
                <span className="font-semibold text-amber-700">{lowStockAlerts.length} item(s)</span>
              </div>
            </div>
            <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <ShieldCheck className="mb-1 h-4 w-4 text-blue-600" />
              Server-side RBAC, branch/warehouse scoping, and idempotency keys guard every state mutation.
            </div>
          </div>
        </div>

        {/* Recent Ledger Snapshot */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Posted Journal Entries</h3>
            <span className="text-xs text-slate-500">{workspace.journalEntries.length} total entries</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Entry #</th>
                  <th className="py-2 pr-3 font-medium">Source</th>
                  <th className="py-2 pr-3 font-medium">Description</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Balanced Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.journalEntries.slice(0, 6).map((je) => {
                  const total = je.lines.reduce((s, l) => s + l.debitCents, 0);
                  return (
                    <tr key={je.id} className="hover:bg-slate-50">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{je.entryNumber}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{je.sourceType}</td>
                      <td className="py-2.5 pr-3 text-slate-700">{je.description}</td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(je.status)}`}>
                          {je.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-semibold tabular-nums">{formatUsd(total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Finance & Chart of Accounts View
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">General Ledger, Trial Balance & Financial Periods</h2>
          <p className="text-xs text-slate-500">
            Double-entry accounting with period locking and integer-cent precision
          </p>
        </div>
        <button
          onClick={handleCsvExport}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4" />
          Export Trial Balance CSV
        </button>
      </div>

      {canWriteFinance && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form onSubmit={handleJournalSubmit} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileSpreadsheet className="h-4 w-4 text-blue-600" />
              Post Balanced Manual Journal Entry
            </div>
            <input
              value={jeDesc}
              onChange={(e) => setJeDesc(e.target.value)}
              placeholder="Journal description"
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">Debit Account</label>
                <select
                  value={debitAcc}
                  onChange={(e) => setDebitAcc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  {workspace.chartOfAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">Credit Account</label>
                <select
                  value={creditAcc}
                  onChange={(e) => setCreditAcc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  {workspace.chartOfAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-end gap-3">
              <div className="flex-1">
                <label className="mb-1 block text-[11px] font-medium text-slate-600">Amount (USD)</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={amountUsd}
                  onChange={(e) => setAmountUsd(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Post Journal
              </button>
            </div>
          </form>

          <form onSubmit={handleAccountSubmit} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <PlusCircle className="h-4 w-4 text-emerald-600" />
              Add Chart of Accounts Entry
            </div>
            <div className="grid grid-cols-3 gap-3">
              <input
                value={accCode}
                onChange={(e) => setAccCode(e.target.value)}
                placeholder="Code (e.g. 6200)"
                required
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Account Name"
                required
                className="col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex items-center gap-3">
              <select
                value={accType}
                onChange={(e) => setAccType(e.target.value as typeof accType)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="ASSET">ASSET (Debit Normal)</option>
                <option value="LIABILITY">LIABILITY (Credit Normal)</option>
                <option value="EQUITY">EQUITY (Credit Normal)</option>
                <option value="REVENUE">REVENUE (Credit Normal)</option>
                <option value="EXPENSE">EXPENSE (Debit Normal)</option>
              </select>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Create Account
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Trial Balance Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Trial Balance</h3>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              trialBalance.isBalanced
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            {trialBalance.isBalanced ? "BALANCED" : `IMBALANCE: ${formatUsd(trialBalance.imbalanceCents)}`}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Code</th>
                <th className="py-2 pr-3 font-medium">Account</th>
                <th className="py-2 pr-3 font-medium">Type</th>
                <th className="py-2 pr-3 text-right font-medium">Total Debits</th>
                <th className="py-2 pr-3 text-right font-medium">Total Credits</th>
                <th className="py-2 text-right font-medium">Net Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trialBalance.accounts.map((acc) => (
                <tr key={acc.accountId}>
                  <td className="py-2 pr-3 font-mono font-semibold text-slate-900">{acc.code}</td>
                  <td className="py-2 pr-3 text-slate-700">{acc.name}</td>
                  <td className="py-2 pr-3 text-slate-500">{acc.type}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatUsd(acc.debitCents)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatUsd(acc.creditCents)}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{formatUsd(acc.netCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );
}
