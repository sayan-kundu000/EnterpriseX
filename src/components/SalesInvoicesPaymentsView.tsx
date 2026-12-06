"use client";

import { useState } from "react";
import { CreditCard, FileText, PackageCheck, Receipt } from "lucide-react";
import { formatUsd, statusBadgeClass, WorkspacePayload } from "./erpTypes";

interface Props {
  workspace: WorkspacePayload;
  mode: "sales" | "invoices";
  permissions: {
    canWriteSales: boolean;
    canWriteInvoices: boolean;
    canWritePayments: boolean;
  };
  onCreateSalesOrder: (payload: { customerId: string; warehouseId: string; itemId: string; qtyOrdered: number }) => Promise<void>;
  onFulfillSalesOrder: (soId: string) => Promise<void>;
  onCreateInvoice: (payload: { direction: "AP" | "AR"; poId?: string; soId?: string }) => Promise<void>;
  onPayInvoice: (invoiceId: string) => Promise<void>;
}

export function SalesInvoicesPaymentsView({
  workspace,
  mode,
  permissions,
  onCreateSalesOrder,
  onFulfillSalesOrder,
  onCreateInvoice,
  onPayInvoice,
}: Props) {
  const [customerId, setCustomerId] = useState(workspace.customers[0]?.id || "cust-1");
  const [itemId, setItemId] = useState(workspace.items[0]?.id || "itm-1");
  const [qty, setQty] = useState(2);
  const [busy, setBusy] = useState(false);

  async function handleSoSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onCreateSalesOrder({ customerId, warehouseId: "wh-east", itemId, qtyOrdered: Number(qty) });
    } finally {
      setBusy(false);
    }
  }

  if (mode === "sales") {
    return (
      <div className="space-y-6">
        {permissions.canWriteSales && (
          <form onSubmit={handleSoSubmit} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Create Sales Order (Auto Stock Reservation + Credit Check)</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">
                {workspace.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select value={itemId} onChange={(e) => setItemId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2">
                {workspace.items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.sku} — {i.name} ({formatUsd(i.unitPriceCents)})
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <input type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} className="w-20 rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <button disabled={busy} type="submit" className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
                  Allocate SO
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">Sales Orders & Order-to-Cash Fulfillment</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">SO #</th>
                  <th className="py-2 pr-3 font-medium">Customer</th>
                  <th className="py-2 pr-3 font-medium">Lines</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 text-right font-medium">Total</th>
                  <th className="py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {workspace.salesOrders.map((so) => (
                  <tr key={so.id}>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{so.soNumber}</td>
                    <td className="py-2.5 pr-3 text-slate-700">{so.customerName}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{so.lines.map((l) => `${l.sku} x${l.qtyOrdered}`).join(", ")}</td>
                    <td className="py-2.5 pr-3">
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(so.status)}`}>
                        {so.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{formatUsd(so.totalCents)}</td>
                    <td className="py-2.5 text-right space-x-2">
                      {(so.status === "CONFIRMED" || so.status === "ALLOCATED") && permissions.canWriteSales && (
                        <button
                          onClick={() => onFulfillSalesOrder(so.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                        >
                          <PackageCheck className="h-3.5 w-3.5" /> Fulfill & Post COGS
                        </button>
                      )}
                      {so.status === "FULFILLED" && permissions.canWriteInvoices && (
                        <button
                          onClick={() => onCreateInvoice({ direction: "AR", soId: so.id })}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <FileText className="h-3.5 w-3.5" /> Issue AR Invoice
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

  // Invoices & Payments view
  const receivedPosWithoutInvoice = workspace.purchaseOrders.filter(
    (p) =>
      p.status === "RECEIVED" &&
      !workspace.invoices.some((i) => i.direction === "AP" && i.poId === p.id && i.status !== "VOIDED")
  );

  return (
    <div className="space-y-6">
      {permissions.canWriteInvoices && receivedPosWithoutInvoice.length > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
          <p className="text-xs font-semibold text-blue-900">Ready for 3-Way AP Invoice Matching (PO = GRN = Invoice):</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {receivedPosWithoutInvoice.map((po) => (
              <button
                key={po.id}
                onClick={() => onCreateInvoice({ direction: "AP", poId: po.id })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Receipt className="h-3.5 w-3.5" /> Match & Post AP Invoice for {po.poNumber} ({formatUsd(po.totalCents)})
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">Accounts Payable (AP) & Accounts Receivable (AR) Invoices</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Invoice #</th>
                <th className="py-2 pr-3 font-medium">Type</th>
                <th className="py-2 pr-3 font-medium">Counterparty</th>
                <th className="py-2 pr-3 font-medium">3-Way Match</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 text-right font-medium">Total</th>
                <th className="py-2 pr-3 text-right font-medium">Paid</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {workspace.invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">{inv.invoiceNumber}</td>
                  <td className="py-2.5 pr-3 font-semibold text-slate-700">{inv.direction}</td>
                  <td className="py-2.5 pr-3 text-slate-700">{inv.counterpartyName}</td>
                  <td className="py-2.5 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(inv.matchStatus)}`}>
                      {inv.matchStatus}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(inv.status)}`}>
                      {inv.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{formatUsd(inv.totalCents)}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">{formatUsd(inv.paidCents)}</td>
                  <td className="py-2.5 text-right">
                    {(inv.status === "POSTED" || inv.status === "PARTIALLY_PAID") && permissions.canWritePayments && (
                      <button
                        onClick={() => onPayInvoice(inv.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Settle Payment
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">Payment Settlement Ledger</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Payment #</th>
                <th className="py-2 pr-3 font-medium">Invoice</th>
                <th className="py-2 pr-3 font-medium">Direction</th>
                <th className="py-2 pr-3 font-medium">Method</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {workspace.payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3 font-mono font-semibold text-slate-900">{p.paymentNumber}</td>
                  <td className="py-2 pr-3 text-slate-700">{p.invoiceNumber}</td>
                  <td className="py-2 pr-3 text-slate-600">{p.direction}</td>
                  <td className="py-2 pr-3 text-slate-600">{p.method}</td>
                  <td className="py-2 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass(p.status)}`}>
                      {p.status}
                    </span>
                  </td>
                  <td className="py-2 text-right font-semibold tabular-nums">{formatUsd(p.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
