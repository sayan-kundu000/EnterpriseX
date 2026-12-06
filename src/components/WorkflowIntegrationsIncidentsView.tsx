"use client";

import { useState } from "react";
import { Activity, AlertOctagon, History, Play, RefreshCw, ShieldAlert, Wrench } from "lucide-react";
import { IncidentScenario } from "@/lib/erp/types";
import { statusBadgeClass, WorkspacePayload } from "./erpTypes";

interface Props {
  workspace: WorkspacePayload;
  mode: "capstone" | "integrations" | "incidents" | "audit";
  onRunCapstone: (payload: {
    vendorId: string;
    warehouseId: string;
    itemId: string;
    qty: number;
    simulateFailureAt: "NONE" | "GOODS_RECEIPT" | "INVOICE_MATCH" | "PAYMENT";
  }) => Promise<{ outcome: string; rolledBack: boolean; steps: Array<{ step: string; status: string; detail: string }> }>;
  onDispatchIntegration: (channel: "EMAIL" | "DOCUMENT_STORAGE" | "VENDOR_API" | "ACCOUNTING_EXPORT", simulateFail: boolean) => Promise<void>;
  onRetryIntegration: (eventId: string) => Promise<void>;
  onInjectIncident: (scenario: IncidentScenario) => Promise<void>;
  onRecoverIncidents: () => Promise<void>;
}

export function WorkflowIntegrationsIncidentsView({
  workspace,
  mode,
  onRunCapstone,
  onDispatchIntegration,
  onRetryIntegration,
  onInjectIncident,
  onRecoverIncidents,
}: Props) {
  const [vendorId, setVendorId] = useState(workspace.vendors[0]?.id || "vnd-1");
  const [itemId, setItemId] = useState(workspace.items[0]?.id || "itm-2");
  const [qty, setQty] = useState(4);
  const [failAt, setFailAt] = useState<"NONE" | "GOODS_RECEIPT" | "INVOICE_MATCH" | "PAYMENT">("NONE");
  const [capstoneTrace, setCapstoneTrace] = useState<{
    outcome: string;
    rolledBack: boolean;
    steps: Array<{ step: string; status: string; detail: string }>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleRunCapstone(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await onRunCapstone({ vendorId, warehouseId: "wh-east", itemId, qty: Number(qty), simulateFailureAt: failAt });
      setCapstoneTrace(res);
    } finally {
      setBusy(false);
    }
  }

  if (mode === "capstone") {
    return (
      <div className="space-y-6">
        <form onSubmit={handleRunCapstone} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Purchase-to-Pay Capstone Workflow Engine (Assessment 07 & Section 7)</h2>
            <p className="text-xs text-slate-500">
              Executes PO Creation -&gt; Approval -&gt; Goods Receipt -&gt; Stock Ledger -&gt; 3-Way AP Invoice -&gt; Payment Settlement atomically, or injects a mid-flight failure to prove ACID rollback.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {workspace.vendors.map((v) => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </select>
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {workspace.items.map((i) => (
                <option key={i.id} value={i.id}>{i.sku} — {i.name}</option>
              ))}
            </select>
            <input type="number" min={1} max={100} value={qty} onChange={(e) => setQty(Number(e.target.value))} className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            <select value={failAt} onChange={(e) => setFailAt(e.target.value as typeof failAt)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              <option value="NONE">Commit Full P2P Workflow (Happy Path)</option>
              <option value="GOODS_RECEIPT">Simulate Failure at Goods Receipt</option>
              <option value="INVOICE_MATCH">Simulate Failure at 3-Way Match</option>
              <option value="PAYMENT">Simulate Failure at Bank Payment</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Play className="h-3.5 w-3.5" /> Execute Workflow Transaction
          </button>
        </form>

        {capstoneTrace && (
          <div className={`rounded-xl border p-5 ${capstoneTrace.rolledBack ? "border-amber-200 bg-amber-50/70" : "border-emerald-200 bg-emerald-50/70"}`}>
            <h3 className="text-sm font-semibold text-slate-900">Execution Result: {capstoneTrace.outcome}</h3>
            <div className="mt-3 space-y-2">
              {capstoneTrace.steps.map((s, idx) => (
                <div key={idx} className="flex items-start justify-between gap-3 rounded-lg bg-white p-3 text-xs shadow-2xs">
                  <div>
                    <p className="font-semibold text-slate-900">{s.step}</p>
                    <p className="text-slate-600">{s.detail}</p>
                  </div>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(s.status === "OK" ? "COMPLETED" : s.status === "COMPENSATED" ? "PENDING" : "FAILED")}`}>
                    {s.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === "integrations") {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">ERP External Integrations & Retry Queue (Assessment 08)</h3>
          <p className="mt-1 text-xs text-slate-500">Test idempotent email, document storage, vendor webhook dispatch, and accounting CSV exports with transient failure recovery.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={() => onDispatchIntegration("EMAIL", false)} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">
              Send Email Notification
            </button>
            <button onClick={() => onDispatchIntegration("DOCUMENT_STORAGE", false)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800">
              Store Signed Voucher PDF
            </button>
            <button onClick={() => onDispatchIntegration("VENDOR_API", true)} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100">
              Simulate Transient Vendor Webhook Failure
            </button>
            <button onClick={() => onDispatchIntegration("ACCOUNTING_EXPORT", false)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Generate Accounting GL Batch
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Outbox & Retry Log</h3>
          <div className="space-y-2.5">
            {workspace.integrationEvents.map((evt) => (
              <div key={evt.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">{evt.channel}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(evt.status)}`}>{evt.status}</span>
                    <span className="text-slate-500">Attempts: {evt.attempts}</span>
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-slate-600">{JSON.stringify(evt.payload)}</p>
                  {evt.lastError && <p className="mt-0.5 text-[11px] text-rose-600">{evt.lastError}</p>}
                </div>
                {evt.status === "RETRYING" && (
                  <button
                    onClick={() => onRetryIntegration(evt.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Retry Delivery
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (mode === "incidents") {
    const scenarios: Array<{ id: IncidentScenario; label: string; desc: string }> = [
      { id: "LEDGER_IMBALANCE", label: "1. Ledger Imbalance", desc: "Injects single-legged journal missing credit line" },
      { id: "DUPLICATE_INVOICE", label: "2. Duplicate Invoice", desc: "Bypasses idempotency with second AP invoice on same PO" },
      { id: "STOCK_VALUATION_DRIFT", label: "3. Stock Valuation Drift", desc: "Mutates stock balance without stock ledger movement" },
      { id: "PARTIAL_WORKFLOW", label: "4. Partial Workflow", desc: "Orphans posted GRN against a cancelled PO" },
      { id: "CROSS_MODULE_MISMATCH", label: "5. Cross-Module Mismatch", desc: "Marks AP invoice PAID while PO stays PENDING_APPROVAL" },
    ];

    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-rose-600" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">ERP Incident Simulation & Automated Remediation (Assessment 15)</h3>
                <p className="text-xs text-slate-500">Inject controlled corruption scenarios, inspect cross-module diagnostic findings, and execute compensating recovery.</p>
              </div>
            </div>
            <button
              onClick={onRecoverIncidents}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Wrench className="h-4 w-4" /> Diagnose & Auto-Recover All
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {scenarios.map((s) => (
              <button
                key={s.id}
                onClick={() => onInjectIncident(s.id)}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-rose-300 hover:bg-rose-50/40"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                  <AlertOctagon className="h-3.5 w-3.5 text-rose-600" />
                  {s.label}
                </div>
                <p className="mt-1 text-[11px] text-slate-600">{s.desc}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center gap-2">
            <Activity className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">Live Integrity Scanner Findings ({workspace.diagnostics.issueCount})</h3>
          </div>
          {workspace.diagnostics.healthy ? (
            <p className="rounded-lg bg-emerald-50 p-3 text-xs font-medium text-emerald-700">
              All ledgers, invoices, stock valuations, and cross-module states pass integrity checks.
            </p>
          ) : (
            <div className="space-y-2">
              {workspace.diagnostics.issues.map((issue, i) => (
                <div key={i} className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <span className="font-mono font-bold">[{issue.severity}] {issue.code}</span>: {issue.detail}
                </div>
              ))}
            </div>
          )}

          {workspace.incidentRuns.length > 0 && (
            <div className="mt-5">
              <h4 className="mb-2 text-xs font-semibold text-slate-700">Incident Simulation History</h4>
              <div className="space-y-2">
                {workspace.incidentRuns.map((run) => (
                  <div key={run.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-slate-900">{run.scenario}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(run.status)}`}>{run.status}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{run.diagnosisSummary}</p>
                    {run.compensationActions.length > 0 && (
                      <ul className="mt-1 list-disc pl-4 text-[11px] text-emerald-700">
                        {run.compensationActions.map((a, idx) => <li key={idx}>{a}</li>)}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Audit Trail View
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex items-center gap-2">
        <History className="h-5 w-5 text-blue-600" />
        <h3 className="text-sm font-semibold text-slate-900">Immutable System Audit Trail</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-2 pr-3 font-medium">Timestamp</th>
              <th className="py-2 pr-3 font-medium">Action</th>
              <th className="py-2 pr-3 font-medium">Module</th>
              <th className="py-2 pr-3 font-medium">Actor Role</th>
              <th className="py-2 pr-3 font-medium">Entity</th>
              <th className="py-2 font-medium">Request ID</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {workspace.auditLogs.slice(0, 30).map((log) => (
              <tr key={log.id}>
                <td className="py-2 pr-3 text-slate-500 tabular-nums">{new Date(log.createdAt).toLocaleString()}</td>
                <td className="py-2 pr-3 font-mono font-semibold text-slate-900">{log.action}</td>
                <td className="py-2 pr-3 text-slate-700">{log.module}</td>
                <td className="py-2 pr-3 text-slate-600">{log.actorRole}</td>
                <td className="py-2 pr-3 text-slate-600">{log.entityType}:{log.entityId}</td>
                <td className="py-2 font-mono text-[11px] text-slate-400">{log.requestId.slice(0, 12)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
