import {
  assertPermission,
  injectIncidentScenario,
  recoverIncidents,
  runIntegrityDiagnostics,
} from "@/lib/erp/engine";
import { authenticateRequest, getRequestId, jsonFailure, jsonSuccess } from "@/lib/erp/http";
import { loadState, recordMetric, resetStateToSeed } from "@/lib/erp/store";
import { incidentInjectSchema } from "@/lib/erp/validation";

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  recordMetric("requestsTotal");
  try {
    const { actor } = await authenticateRequest(req);
    assertPermission(actor, "incidents", "read");
    const state = await loadState();
    return jsonSuccess(
      {
        diagnostics: runIntegrityDiagnostics(state),
        incidentRuns: state.incidentRuns,
      },
      requestId
    );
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
    if (body?.action === "recover") {
      const result = await recoverIncidents(actor);
      return jsonSuccess(result, requestId);
    }
    if (body?.action === "reset_seed") {
      assertPermission(actor, "admin", "approve");
      await resetStateToSeed();
      return jsonSuccess({ reset: true }, requestId);
    }
    const parsed = incidentInjectSchema.parse(body);
    const result = await injectIncidentScenario(actor, parsed.scenario);
    return jsonSuccess(result, requestId, 201);
  } catch (err) {
    return jsonFailure(err, requestId);
  }
}
