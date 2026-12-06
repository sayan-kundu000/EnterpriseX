import { assertPermission, createPurchaseOrder } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess, paginate } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";
import { createPurchaseOrderSchema } from "@/lib/erp/validation";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "procurement", "read");
    const state = await loadState();
    const status = new URL(req.url).searchParams.get("status");
    const items = status
      ? state.purchaseOrders.filter((p) => p.status === status)
      : state.purchaseOrders;
    return jsonSuccess(paginate(items, req.url), requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const body = createPurchaseOrderSchema.parse(await req.json());
    const idempotencyKey = req.headers.get("idempotency-key");
    const { result, replayed } = await createPurchaseOrder(actor, body, idempotencyKey);
    return jsonSuccess(result, requestId, replayed ? 200 : 201, {
      "x-idempotent-replay": String(replayed),
    });
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
