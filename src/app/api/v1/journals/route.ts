import { assertPermission, postManualJournal } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess, paginate } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";
import { createJournalEntrySchema } from "@/lib/erp/validation";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "chart_of_accounts", "read");
    const state = await loadState();
    return jsonSuccess(paginate(state.journalEntries, req.url), requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const body = createJournalEntrySchema.parse(await req.json());
    const idempotencyKey = req.headers.get("idempotency-key");
    const { result, replayed } = await postManualJournal(actor, body, idempotencyKey);
    return jsonSuccess(result, requestId, replayed ? 200 : 201, {
      "x-idempotent-replay": String(replayed),
    });
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
