import { revokeSessionToken } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { recordMetric } from "@/lib/erp/store";

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor, jti, exp } = await authenticateRequest(req);
    const body = await req.json().catch(() => ({}));
    const result = await revokeSessionToken(
      actor,
      jti,
      exp,
      typeof body?.refreshToken === "string" ? body.refreshToken : undefined
    );
    const res = jsonSuccess(result, requestId);
    res.cookies.delete("enterprisex_access_token");
    return res;
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
