import { loginUser } from "@/lib/erp/engine";
import { getClientIp, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { recordMetric } from "@/lib/erp/store";
import { loginSchema } from "@/lib/erp/validation";

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const body = loginSchema.parse(await req.json());
    const result = await loginUser(body.email, body.password, requestId, getClientIp(req));
    const res = jsonSuccess(result, requestId);
    res.cookies.set("enterprisex_access_token", result.accessToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: result.expiresInSeconds,
    });
    return res;
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
