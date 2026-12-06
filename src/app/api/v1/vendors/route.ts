import { assertPermission, createVendor } from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess, paginate } from "@/lib/erp/http";
import { loadState, recordMetric } from "@/lib/erp/store";
import { createVendorSchema } from "@/lib/erp/validation";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "vendors", "read");
    const state = await loadState();
    const q = (new URL(req.url).searchParams.get("q") || "").toLowerCase();
    const filtered = q
      ? state.vendors.filter((v) => v.name.toLowerCase().includes(q) || v.code.toLowerCase().includes(q))
      : state.vendors;
    return jsonSuccess(paginate(filtered, req.url), requestId);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    const body = createVendorSchema.parse(await req.json());
    const vendor = await createVendor(actor, body);
    return jsonSuccess(vendor, requestId, 201);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
