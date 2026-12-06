"use client";

import { useState } from "react";
import { Boxes, Check, ClipboardCheck, PackageCheck, ShoppingCart, Truck, X } from "lucide-react";
import { formatUsd, statusBadgeClass, WorkspacePayload } from "./erpTypes";

interface Props {
  workspace: WorkspacePayload;
  mode: "procurement" | "approvals" | "inventory" | "vendors";
  permissions: {
    canWritePo: boolean;
    canApprove: boolean;
    canReceive: boolean;
    canWriteVendor: boolean;
  };
  onCreatePo: (payload: { vendorId: string; warehouseId: string; itemId: string; qtyOrdered: number }) => Promise<void>;
  onDecideApproval: (id: string, decision: "APPROVED" | "REJECTED") => Promise<void>;
  onPostGrn: (poId: string) => Promise<void>;
  onCreateVendor: (payload: { code: string; name: string; taxId: string; email: string; paymentTermsDays: number }) => Promise<void>;
}

export function ProcurementAndInventoryView({
  workspace,
  mode,
  permissions,
  onCreatePo,
  onDecideApproval,
  onPostGrn,
  onCreateVendor,
}: Props) {
  const [vendorId, setVendorId] = useState(workspace.vendors[0]?.id || "vnd-1");
  const [warehouseId, setWarehouseId] = useState(workspace.warehouses[0]?.id || "wh-east");
  const [itemId, setItemId] = useState(workspace.items[0]?.id || "itm-1");
  const [qtyOrdered, setQtyOrdered] = useState(5);
  const [busy, setBusy] = useState(false);

  const [vCode, setVCode] = useState("");
  const [vName, setVName] = useState("");
  const [vTax, setVTax] = useState("US-TIN-551029");
  const [vEmail, setVEmail] = useState("");
  const [vTerms, setVTerms] = useState(30);

  async function handlePoSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onCreatePo({ vendorId, warehouseId, itemId, qtyOrdered: Number(qtyOrdered) });
    } finally {
      setBusy(false);
    }
  }

  async function handleVendorSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onCreateVendor({ code: vCode, name: vName, taxId: vTax, email: vEmail, paymentTermsDays: Number(vTerms) });
      setVCode("");
      setVName("");
      setVEmail("");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "vendors") {
    return (
      <div className="space-y-6">
        {permissions.canWriteVendor && (
          <form onSubmit={handleVendorSubmit} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Register Approved Supplier</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
              <input value={vCode} onChange={(e) => setVCode(e.target.value)} placeholder="Code (VND-ACME)" required className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <input value={vName} onChange={(e) => setVName(e.target.value)} placeholder="Vendor Legal Name" required className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2" />
              <input value={vTax} onChange={(e) => setVTax(e.target.value)} placeholder="Tax ID" required className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <input value={vEmail} onChange={(e) => setVEmail(e.target.value)} type="email" placeholder="Billing Email" required className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span>Terms (days):</span>
                <input value={vTerms} onChange={(e) => setVTerms(Number(e.target.value))} type="number" className="w-20 rounded border border-slate-300 px-2 py-1 text-xs" />
              </div>
              <button disabled={busy} type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
                Add Vendor
              </button>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Vendor Directory & Master Catalog</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Code</th>
                  <th className="py-2 pr-3 font-medium">Vendor Name</th>
                  <th className="py-2 pr-3 font-medium">Tax ID</th>
                  <th className="py-2 pr-3 font-medium">Terms</th>
                  <th className="py-2 pr-3 font-medium">Rating</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.vendors.map((v) => (
                  <tr key={v.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold">{v.code}</td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{v.name}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{v.taxId}</td>
                    <td className="py-2.5 pr-3 text-slate-600">Net {v.paymentTermsDays}</td>
                    <td className="py-2.5 pr-3 text-slate-700">{v.rating.toFixed(2)} / 5.0</td>
                    <td className="py-2.5">
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(v.status)}`}>
                        {v.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (mode === "approvals") {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-blue-600" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Approval Governance Queue</h3>
              <p className="text-xs text-slate-500">
                Enforces role approval limits ({formatUsd(workspace.currentUser.approvalLimitCents)}) and segregation of duties
              </p>
            </div>
          </div>
        </div>
        <div className="space-y-3">
          {workspace.approvals.map((apr) => (
            <div key={apr.id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-slate-900">{apr.entityCode}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(apr.status)}`}>
                    {apr.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Requested by {apr.requestedByName} | Amount:{" "}
                  <strong className="tabular-nums text-slate-900">{formatUsd(apr.amountCents)}</strong>
                </p>
                {apr.decisionNote && <p className="mt-0.5 text-[11px] text-slate-500">{apr.decisionNote}</p>}
              </div>
              {apr.status === "PENDING" && permissions.canApprove && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onDecideApproval(apr.id, "APPROVED")}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button
                    onClick={() => onDecideApproval(apr.id, "REJECTED")}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === "inventory") {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center gap-2">
            <Boxes className="h-5 w-5 text-blue-600" />
            <h3 className="text-sm font-semibold text-slate-900">Warehouse Stock Balances & Valuation</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">SKU</th>
                  <th className="py-2 pr-3 font-medium">Item</th>
                  <th className="py-2 pr-3 font-medium">Warehouse</th>
                  <th className="py-2 pr-3 font-medium">Method</th>
                  <th className="py-2 pr-3 text-right font-medium">On Hand</th>
                  <th className="py-2 pr-3 text-right font-medium">Reserved</th>
                  <th className="py-2 pr-3 text-right font-medium">Avg Cost</th>
                  <th className="py-2 text-right font-medium">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.stockBalances.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{b.sku}</td>
                    <td className="py-2.5 pr-3 text-slate-700">{b.itemName}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{b.warehouseName}</td>
                    <td className="py-2.5 pr-3 text-slate-500">{b.valuationMethod}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{b.qtyOnHand}</td>
                    <td className="py-2.5 pr-3 text-right text-amber-700 tabular-nums">{b.qtyReserved}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{formatUsd(b.avgCostCents)}</td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">{formatUsd(b.totalValueCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Immutable Stock Ledger Movements</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Movement</th>
                  <th className="py-2 pr-3 font-medium">SKU</th>
                  <th className="py-2 pr-3 font-medium">Reference</th>
                  <th className="py-2 pr-3 text-right font-medium">Qty Delta</th>
                  <th className="py-2 pr-3 text-right font-medium">Value Delta</th>
                  <th className="py-2 text-right font-medium">Balance After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.stockLedger.slice(0, 15).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-3">
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(l.movementType)}`}>
                        {l.movementType}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono font-semibold">{l.sku}</td>
                    <td className="py-2 pr-3 text-slate-600">{l.referenceId}</td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums">{l.qtyDelta > 0 ? `+${l.qtyDelta}` : l.qtyDelta}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatUsd(l.valueDeltaCents)}</td>
                    <td className="py-2 text-right tabular-nums">{l.balanceQtyAfter} units</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Procurement & Purchase Orders + Goods Receipt
  return (
    <div className="space-y-6">
      {permissions.canWritePo && (
        <form onSubmit={handlePoSubmit} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShoppingCart className="h-4 w-4 text-blue-600" />
            Create Purchase Order (Auto-Routes Approval Above User Limit)
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {workspace.vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {workspace.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
              {workspace.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.sku} — {i.name} ({formatUsd(i.unitCostCents)})
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                value={qtyOrdered}
                onChange={(e) => setQtyOrdered(Number(e.target.value))}
                className="w-24 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Submit PO
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center gap-2">
          <Truck className="h-4 w-4 text-slate-700" />
          <h3 className="text-sm font-semibold text-slate-900">Purchase Orders & Goods Receipts</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">PO #</th>
                <th className="py-2 pr-3 font-medium">Vendor</th>
                <th className="py-2 pr-3 font-medium">Items</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 text-right font-medium">Total</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {workspace.purchaseOrders.map((po) => (
                <tr key={po.id}>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{po.poNumber}</td>
                  <td className="py-2.5 pr-3 text-slate-700">{po.vendorName}</td>
                  <td className="py-2.5 pr-3 text-slate-600">
                    {po.lines.map((l) => `${l.sku} (${l.qtyReceived}/${l.qtyOrdered})`).join(", ")}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(po.status)}`}>
                      {po.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{formatUsd(po.totalCents)}</td>
                  <td className="py-2.5 text-right">
                    {(po.status === "APPROVED" || po.status === "PARTIALLY_RECEIVED") && permissions.canReceive && (
                      <button
                        onClick={() => onPostGrn(po.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                      >
                        <PackageCheck className="h-3.5 w-3.5" /> Post GRN
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
