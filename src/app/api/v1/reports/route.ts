import { NextResponse } from "next/server";
import { assertPermission, computeAnalyticsAndReports } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "reporting", "read");
    const state = await loadState();
    const format = new URL(req.url).searchParams.get("format");
    const report = computeAnalyticsAndReports(state);

    // Optional live delegation to Python FastAPI analytics service when running
    let pythonAnalytics: unknown = null;
    const pyUrl = process.env.PYTHON_SERVICE_URL;
    if (pyUrl && format !== "csv") {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1500);
        const pyRes = await fetch(`${pyUrl}/api/v1/analytics/consolidated`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-request-id": requestId },
          body: JSON.stringify({
            journalEntries: state.journalEntries,
            purchaseOrders: state.purchaseOrders,
            salesOrders: state.salesOrders,
            stockBalances: state.stockBalances,
            invoices: state.invoices,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (pyRes.ok) {
          pythonAnalytics = await pyRes.json();
        }
      } catch {
        // graceful fallback to deterministic TypeScript report engine
      }
    }

    if (format === "csv") {
      const rows = [
        ["AccountCode", "AccountName", "Type", "DebitUSD", "CreditUSD", "NetUSD"],
        ...report.trialBalance.accounts.map((a) => [
          a.code,
          `"${a.name.replaceAll('"', '""')}"`,
          a.type,
          (a.debitCents / 100).toFixed(2),
          (a.creditCents / 100).toFixed(2),
          (a.netCents / 100).toFixed(2),
        ]),
      ];
      return new NextResponse(rows.map((r) => r.join(",")).join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="enterprisex-trial-balance.csv"',
          "x-request-id": requestId,
        },
      });
    }

    return jsonSuccess({ ...report, pythonAnalytics }, requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
