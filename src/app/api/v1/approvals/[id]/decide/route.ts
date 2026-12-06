import { decideApproval } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { recordMetric } from "@/lib/erp/store";
import { decideApprovalSchema } from "@/lib/erp/validation";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const { id } = await context.params;
    const body = decideApprovalSchema.parse(await req.json());
    const result = await decideApproval(actor, id, body);
    return jsonSuccess(result, requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
