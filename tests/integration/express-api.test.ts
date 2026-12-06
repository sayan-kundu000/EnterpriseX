import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import request from "supertest";
import { createExpressApp } from "../../backend/src/server";
import { createInitialSeedState } from "../../src/lib/erp/seed";
import { setMemoryStateForTest } from "../../src/lib/erp/store";

describe("Express.js REST API Integration & Contract Tests", () => {
  const app = createExpressApp();

  beforeEach(() => {
    setMemoryStateForTest(createInitialSeedState());
  });

  it("serves health, readiness, and metrics endpoints", async () => {
    const health = await request(app).get("/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.status, "ok");

    const ready = await request(app).get("/ready");
    assert.equal(ready.status, 200);
    assert.equal(ready.body.ready, true);

    const metrics = await request(app).get("/metrics");
    assert.equal(metrics.status, 200);
    assert.match(metrics.text, /enterprisex_express_requests_total/);
  });

  it("rejects unauthenticated access and malformed login payloads without leaking stack traces", async () => {
    const unauth = await request(app).get("/api/v1/purchase-orders");
    assert.equal(unauth.status, 401);
    assert.equal(unauth.body.ok, false);
    assert.equal(unauth.body.error.code, "UNAUTHORIZED");
    assert.equal(unauth.body.stack, undefined);

    const invalid = await request(app).post("/api/v1/auth/login").send({ email: "bad", password: "12" });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.error.code, "VALIDATION_ERROR");
  });

  it("authenticates, creates PO with Idempotency-Key, and blocks unauthorized role mutations", async () => {
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "admin@enterprisex.local", password: "EnterpriseX!2026" });
    assert.equal(loginRes.status, 200);
    const token = loginRes.body.data.accessToken as string;

    const poRes = await request(app)
      .post("/api/v1/purchase-orders")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "express-po-1")
      .send({
        vendorId: "vnd-1",
        warehouseId: "wh-east",
        submitForApproval: true,
        lines: [{ itemId: "itm-1", qtyOrdered: 2 }],
      });
    assert.equal(poRes.status, 201);
    assert.ok(poRes.body.data.purchaseOrder.poNumber);

    // Replay with same key returns 200 with same PO
    const replayRes = await request(app)
      .post("/api/v1/purchase-orders")
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "express-po-1")
      .send({
        vendorId: "vnd-1",
        warehouseId: "wh-east",
        submitForApproval: true,
        lines: [{ itemId: "itm-1", qtyOrdered: 2 }],
      });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.data.purchaseOrder.id, poRes.body.data.purchaseOrder.id);

    // Warehouse role denied from creating PO
    const whLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "warehouse@enterprisex.local", password: "EnterpriseX!2026" });
    const whToken = whLogin.body.data.accessToken as string;

    const forbidden = await request(app)
      .post("/api/v1/purchase-orders")
      .set("Authorization", `Bearer ${whToken}`)
      .send({
        vendorId: "vnd-1",
        warehouseId: "wh-east",
        lines: [{ itemId: "itm-1", qtyOrdered: 1 }],
      });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.error.code, "FORBIDDEN_RBAC");
  });
});
