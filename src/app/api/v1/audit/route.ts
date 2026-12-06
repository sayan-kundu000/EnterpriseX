import { assertPermission } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess, paginate } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "audit", "read");
    const state = await loadState();
    const mod = new URL(req.url).searchParams.get("module");
    const items = mod ? state.auditLogs.filter((a) => a.module === mod) : state.auditLogs;
    return jsonSuccess(paginate(items, req.url), requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
