import { toSafeUser } from "@/lib/erp/auth";
import { sanitizeStateForUser } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { getPersistenceMode, loadState, recordMetric } from "@/lib/erp/store";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const state = await loadState();
    return jsonSuccess(
      {
        ...sanitizeStateForUser(state, toSafeUser(actor.user)),
        persistenceMode: getPersistenceMode(),
      },
      requestId
    );
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
