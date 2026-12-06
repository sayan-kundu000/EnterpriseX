import { executePurchaseToPayCapstone } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { recordMetric } from "@/lib/erp/store";
import { p2pWorkflowSchema } from "@/lib/erp/validation";

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const body = p2pWorkflowSchema.parse(await req.json());
    const result = await executePurchaseToPayCapstone(actor, body);
    return jsonSuccess(result, requestId, result.rolledBack ? 200 : 201);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
