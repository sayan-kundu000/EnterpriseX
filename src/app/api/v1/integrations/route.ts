import { assertPermission, dispatchIntegration, retryIntegrationEvent } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess, paginate } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";
import { integrationDispatchSchema } from "@/lib/erp/validation";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "integrations", "read");
    const state = await loadState();
    return jsonSuccess(paginate(state.integrationEvents, req.url), requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const body = await req.json();
    if (typeof body?.retryEventId === "string") {
      const updated = await retryIntegrationEvent(actor, body.retryEventId);
      return jsonSuccess(updated, requestId);
    }
    const parsed = integrationDispatchSchema.parse(body);
    const idempotencyKey = req.headers.get("idempotency-key");
    const { result, replayed } = await dispatchIntegration(actor, parsed, idempotencyKey);
    return jsonSuccess(result, requestId, replayed ? 200 : 201);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
