import { fulfillSalesOrder } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { recordMetric } from "@/lib/erp/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const { id } = await context.params;
    const result = await fulfillSalesOrder(actor, id);
    return jsonSuccess(result, requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
