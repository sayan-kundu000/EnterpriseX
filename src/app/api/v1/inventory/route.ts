import { assertPermission } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "inventory", "read");
    const state = await loadState();
    const warehouseId = new URL(req.url).searchParams.get("warehouseId");
    const balances = warehouseId
      ? state.stockBalances.filter((s) => s.warehouseId === warehouseId)
      : state.stockBalances;
    const ledger = warehouseId
      ? state.stockLedger.filter((l) => l.warehouseId === warehouseId)
      : state.stockLedger;
    return jsonSuccess({ balances, ledger }, requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
