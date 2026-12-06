import { assertPermission, createSalesOrder } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess, paginate } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";
import { createSalesOrderSchema } from "@/lib/erp/validation";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "sales", "read");
    const state = await loadState();
    return jsonSuccess(paginate(state.salesOrders, req.url), requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const body = createSalesOrderSchema.parse(await req.json());
    const so = await createSalesOrder(actor, body);
    return jsonSuccess(so, requestId, 201);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
