import { assertPermission, createAccount } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess, paginate } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";
import { createAccountSchema } from "@/lib/erp/validation";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "chart_of_accounts", "read");
    const state = await loadState();
    const typeFilter = new URL(req.url).searchParams.get("accountType");
    const items = typeFilter
      ? state.chartOfAccounts.filter((a) => a.accountType === typeFilter)
      : state.chartOfAccounts;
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
    const body = createAccountSchema.parse(await req.json());
    const account = await createAccount(actor, body);
    return jsonSuccess(account, requestId, 201);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
