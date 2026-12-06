import { assertPermission, createInvoice } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess, paginate } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";
import { createInvoiceSchema } from "@/lib/erp/validation";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "invoices", "read");
    const state = await loadState();
    const direction = new URL(req.url).searchParams.get("direction");
    const items = direction
      ? state.invoices.filter((i) => i.direction === direction)
      : state.invoices;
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
    const body = createInvoiceSchema.parse(await req.json());
    const idempotencyKey = req.headers.get("idempotency-key");
    const { result, replayed } = await createInvoice(actor, body, idempotencyKey);
    return jsonSuccess(result, requestId, replayed ? 200 : 201, {
      "x-idempotent-replay": String(replayed),
    });
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
