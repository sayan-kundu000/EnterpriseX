import crypto from "node:crypto";
import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { verifyAccessToken } from "../../src/lib/erp/auth";
import {
  assertPermission,
  computeAnalyticsAndReports,
  createAccount,
  createGoodsReceipt,
  createInvoice,
  createPayment,
  createPurchaseOrder,
  createSalesOrder,
  createVendor,
  decideApproval,
  dispatchIntegration,
  ErpError,
  executePurchaseToPayCapstone,
  fulfillSalesOrder,
  injectIncidentScenario,
  loginUser,
  postManualJournal,
  recoverIncidents,
  refreshSession,
  RequestActor,
  retryIntegrationEvent,
  revokeSessionToken,
  runIntegrityDiagnostics,
} from "../../src/lib/erp/engine";
import { getMetricsSnapshot, getPersistenceMode, loadState, logStructured, recordMetric } from "../../src/lib/erp/store";
import {
  createAccountSchema,
  createGoodsReceiptSchema,
  createInvoiceSchema,
  createJournalEntrySchema,
  createPaymentSchema,
  createPurchaseOrderSchema,
  createSalesOrderSchema,
  createVendorSchema,
  decideApprovalSchema,
  incidentInjectSchema,
  integrationDispatchSchema,
  loginSchema,
  p2pWorkflowSchema,
  refreshSchema,
} from "../../src/lib/erp/validation";

interface ExpressWithActor extends Request {
  requestId?: string;
  actor?: RequestActor;
  tokenMeta?: { jti: string; exp: number };
}

async function authMiddleware(req: ExpressWithActor, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : null;
    if (!token) {
      throw new ErpError(401, "UNAUTHORIZED", "Bearer token required");
    }
    const claims = verifyAccessToken(token);
    if (!claims) {
      throw new ErpError(401, "INVALID_TOKEN", "Access token invalid or expired");
    }
    const state = await loadState();
    if (state.revokedTokens.some((t) => t.jti === claims.jti)) {
      throw new ErpError(401, "TOKEN_REVOKED", "Session token revoked");
    }
    const user = state.users.find((u) => u.id === claims.sub && u.isActive);
    if (!user) {
      throw new ErpError(401, "USER_NOT_FOUND", "User inactive or missing");
    }
    req.actor = {
      user,
      requestId: req.requestId || crypto.randomUUID(),
      ipAddress: req.ip || "127.0.0.1",
    };
    req.tokenMeta = { jti: claims.jti, exp: claims.exp };
    next();
  } catch (err) {
    next(err);
  }
}

export function createExpressApp() {
  const app = express();
  app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:3000", credentials: true }));
  app.use(express.json({ limit: "1mb" }));

  app.use((req: ExpressWithActor, res, next) => {
    const requestId = (req.headers["x-request-id"] as string) || crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader("x-request-id", requestId);
    recordMetric("requestsTotal");
    next();
  });

  app.get("/health", async (_req, res) => {
    const state = await loadState();
    res.json({
      status: "ok",
      service: "enterprisex-express-api",
      persistenceMode: getPersistenceMode(),
      journalCount: state.journalEntries.length,
      metrics: getMetricsSnapshot(),
    });
  });

  app.get("/ready", async (_req, res) => {
    const state = await loadState();
    res.status(state.organizations.length > 0 ? 200 : 503).json({ ready: state.organizations.length > 0 });
  });

  app.get("/metrics", async (_req, res) => {
    const m = getMetricsSnapshot();
    res.type("text/plain").send(
      `enterprisex_express_requests_total ${m.requestsTotal}\nenterprisex_express_errors_total ${m.errorsTotal}\n`
    );
  });

  const v1 = express.Router();

  v1.post("/auth/login", async (req: ExpressWithActor, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      const data = await loginUser(body.email, body.password, req.requestId!, req.ip || "127.0.0.1");
      res.json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/auth/refresh", async (req: ExpressWithActor, res, next) => {
    try {
      const body = refreshSchema.parse(req.body);
      const data = await refreshSession(body.refreshToken, req.requestId!, req.ip || "127.0.0.1");
      res.json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/auth/logout", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const data = await revokeSessionToken(
        req.actor!,
        req.tokenMeta!.jti,
        req.tokenMeta!.exp,
        req.body?.refreshToken
      );
      res.json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.get("/accounts", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      assertPermission(req.actor!, "chart_of_accounts", "read");
      const state = await loadState();
      res.json({ ok: true, version: "v1", requestId: req.requestId, data: { items: state.chartOfAccounts } });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/accounts", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = createAccountSchema.parse(req.body);
      const data = await createAccount(req.actor!, body);
      res.status(201).json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/journals", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = createJournalEntrySchema.parse(req.body);
      const { result, replayed } = await postManualJournal(
        req.actor!,
        body,
        req.headers["idempotency-key"] as string | undefined
      );
      res.status(replayed ? 200 : 201).json({ ok: true, version: "v1", requestId: req.requestId, data: result });
    } catch (err) {
      next(err);
    }
  });

  v1.get("/vendors", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      assertPermission(req.actor!, "vendors", "read");
      const state = await loadState();
      res.json({ ok: true, version: "v1", requestId: req.requestId, data: { items: state.vendors } });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/vendors", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = createVendorSchema.parse(req.body);
      const data = await createVendor(req.actor!, body);
      res.status(201).json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.get("/purchase-orders", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      assertPermission(req.actor!, "procurement", "read");
      const state = await loadState();
      res.json({ ok: true, version: "v1", requestId: req.requestId, data: { items: state.purchaseOrders } });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/purchase-orders", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = createPurchaseOrderSchema.parse(req.body);
      const { result, replayed } = await createPurchaseOrder(
        req.actor!,
        body,
        req.headers["idempotency-key"] as string | undefined
      );
      res.status(replayed ? 200 : 201).json({ ok: true, version: "v1", requestId: req.requestId, data: result });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/approvals/:id/decide", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = decideApprovalSchema.parse(req.body);
      const data = await decideApproval(req.actor!, String(req.params.id), body);
      res.json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/goods-receipts", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = createGoodsReceiptSchema.parse(req.body);
      const { result, replayed } = await createGoodsReceipt(
        req.actor!,
        body,
        req.headers["idempotency-key"] as string | undefined
      );
      res.status(replayed ? 200 : 201).json({ ok: true, version: "v1", requestId: req.requestId, data: result });
    } catch (err) {
      next(err);
    }
  });

  v1.get("/inventory", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      assertPermission(req.actor!, "inventory", "read");
      const state = await loadState();
      res.json({
        ok: true,
        version: "v1",
        requestId: req.requestId,
        data: { balances: state.stockBalances, ledger: state.stockLedger },
      });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/sales-orders", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = createSalesOrderSchema.parse(req.body);
      const data = await createSalesOrder(req.actor!, body);
      res.status(201).json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/sales-orders/:id/fulfill", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const data = await fulfillSalesOrder(req.actor!, String(req.params.id));
      res.json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/invoices", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = createInvoiceSchema.parse(req.body);
      const { result, replayed } = await createInvoice(
        req.actor!,
        body,
        req.headers["idempotency-key"] as string | undefined
      );
      res.status(replayed ? 200 : 201).json({ ok: true, version: "v1", requestId: req.requestId, data: result });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/payments", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = createPaymentSchema.parse(req.body);
      const { result, replayed } = await createPayment(
        req.actor!,
        body,
        req.headers["idempotency-key"] as string | undefined
      );
      res.status(replayed ? 200 : 201).json({ ok: true, version: "v1", requestId: req.requestId, data: result });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/workflows/purchase-to-pay", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      const body = p2pWorkflowSchema.parse(req.body);
      const data = await executePurchaseToPayCapstone(req.actor!, body);
      res.status(data.rolledBack ? 200 : 201).json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  v1.get("/reports", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      assertPermission(req.actor!, "reporting", "read");
      const state = await loadState();
      res.json({ ok: true, version: "v1", requestId: req.requestId, data: computeAnalyticsAndReports(state) });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/integrations", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      if (typeof req.body?.retryEventId === "string") {
        const data = await retryIntegrationEvent(req.actor!, req.body.retryEventId);
        return res.json({ ok: true, version: "v1", requestId: req.requestId, data });
      }
      const body = integrationDispatchSchema.parse(req.body);
      const { result } = await dispatchIntegration(
        req.actor!,
        body,
        req.headers["idempotency-key"] as string | undefined
      );
      res.status(201).json({ ok: true, version: "v1", requestId: req.requestId, data: result });
    } catch (err) {
      next(err);
    }
  });

  v1.get("/incidents", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      assertPermission(req.actor!, "incidents", "read");
      const state = await loadState();
      res.json({
        ok: true,
        version: "v1",
        requestId: req.requestId,
        data: { diagnostics: runIntegrityDiagnostics(state), incidentRuns: state.incidentRuns },
      });
    } catch (err) {
      next(err);
    }
  });

  v1.post("/incidents", authMiddleware, async (req: ExpressWithActor, res, next) => {
    try {
      if (req.body?.action === "recover") {
        const data = await recoverIncidents(req.actor!);
        return res.json({ ok: true, version: "v1", requestId: req.requestId, data });
      }
      const body = incidentInjectSchema.parse(req.body);
      const data = await injectIncidentScenario(req.actor!, body.scenario);
      res.status(201).json({ ok: true, version: "v1", requestId: req.requestId, data });
    } catch (err) {
      next(err);
    }
  });

  app.use("/api/v1", v1);

  app.use((err: unknown, req: ExpressWithActor, res: Response, _next: NextFunction) => {
    recordMetric("errorsTotal");
    const requestId = req.requestId || "unknown";
    if (err instanceof ErpError) {
      return res.status(err.status).json({
        ok: false,
        version: "v1",
        requestId,
        error: { code: err.code, message: err.message, details: err.details ?? null },
      });
    }
    if (err instanceof ZodError) {
      return res.status(400).json({
        ok: false,
        version: "v1",
        requestId,
        error: { code: "VALIDATION_ERROR", message: "Validation failed", details: err.issues },
      });
    }
    logStructured("error", "express.unhandled_error", {
      requestId,
      message: err instanceof Error ? err.message : "unknown",
    });
    return res.status(500).json({
      ok: false,
      version: "v1",
      requestId,
      error: { code: "INTERNAL_ERROR", message: "Unexpected server error" },
    });
  });

  return app;
}

if (process.argv[1] && process.argv[1].endsWith("server.ts")) {
  const port = Number(process.env.EXPRESS_PORT || 4000);
  const app = createExpressApp();
  const server = app.listen(port, () => {
    logStructured("info", "express.started", { port });
  });

  const shutdown = (signal: string) => {
    logStructured("info", "express.shutdown_initiated", { signal });
    server.close(() => {
      logStructured("info", "express.shutdown_complete", { signal });
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
