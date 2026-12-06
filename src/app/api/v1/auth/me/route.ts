import { getRolePermissions, toSafeUser } from "@/lib/erp/auth";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { recordMetric } from "@/lib/erp/store";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    return jsonSuccess(
      {
        user: toSafeUser(actor.user),
        permissions: getRolePermissions(actor.user.role),
      },
      requestId
    );
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
