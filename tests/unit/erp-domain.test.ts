import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { verifyAccessToken } from "../../src/lib/erp/auth";
import {
  computeAnalyticsAndReports,
  createGoodsReceipt,
  createInvoice,
  createPurchaseOrder,
  decideApproval,
  ErpError,
  loginUser,
  postManualJournal,
  refreshSession,
  RequestActor,
  revokeSessionToken,
} from "../../src/lib/erp/engine";
import { createInitialSeedState } from "../../src/lib/erp/seed";
import { loadState, setMemoryStateForTest } from "../../src/lib/erp/store";

async function actorFor(email: string): Promise<RequestActor> {
  const state = await loadState();
  const user = state.users.find((u) => u.email === email)!;
  return { user, requestId: "test-req-1", ipAddress: "127.0.0.1" };
}

describe("EnterpriseX Auth, RBAC & Double-Entry Domain Rules", () => {
  beforeEach(() => {
    setMemoryStateForTest(createInitialSeedState());
  });

  it("issues JWT pair, rotates refresh token, and blocks revoked token reuse", async () => {
    const login = await loginUser("admin@enterprisex.local", "EnterpriseX!2026", "req-1", "127.0.0.1");
    assert.ok(login.accessToken);
    assert.ok(login.refreshToken);

    const rotated = await refreshSession(login.refreshToken, "req-2", "127.0.0.1");
    assert.ok(rotated.accessToken);

    // Reusing old refresh token must fail (TOKEN_REVOKED)
    await assert.rejects(
      () => refreshSession(login.refreshToken, "req-3", "127.0.0.1"),
      (err: unknown) => err instanceof ErpError && err.code === "TOKEN_REVOKED"
    );

    const claims = verifyAccessToken(rotated.accessToken)!;
    const actor = await actorFor("admin@enterprisex.local");
    await revokeSessionToken(actor, claims.jti, claims.exp, rotated.refreshToken);

    const state = await loadState();
    assert.ok(state.revokedTokens.some((t) => t.jti === claims.jti));
  });

  it("enforces server-side RBAC, approval limits, and segregation of duties", async () => {
    const procActor = await actorFor("procurement@enterprisex.local");
    const whActor = await actorFor("warehouse@enterprisex.local");
    const mgrActor = await actorFor("manager@enterprisex.local");

    // Warehouse operator cannot create Purchase Orders
    await assert.rejects(
      () =>
        createPurchaseOrder(whActor, {
          vendorId: "vnd-1",
          warehouseId: "wh-east",
          submitForApproval: true,
          lines: [{ itemId: "itm-1", qtyOrdered: 1 }],
        }),
      (err: unknown) => err instanceof ErpError && err.status === 403 && err.code === "FORBIDDEN_RBAC"
    );

    // Procurement officer creates high-value PO -> auto-routes to PENDING_APPROVAL
    const created = await createPurchaseOrder(procActor, {
      vendorId: "vnd-1",
      warehouseId: "wh-east",
      submitForApproval: true,
      lines: [{ itemId: "itm-1", qtyOrdered: 10 }],
    });
    assert.equal(created.result.purchaseOrder.status, "PENDING_APPROVAL");
    assert.ok(created.result.approval);

    // Procurement officer cannot approve (RBAC + segregation of duties)
    await assert.rejects(
      () =>
        decideApproval(procActor, created.result.approval!.id, {
          decision: "APPROVED",
          note: "Self approve attempt",
        }),
      (err: unknown) => err instanceof ErpError && err.status === 403
    );

    // Manager approves cleanly within limit ($250,000)
    const approved = await decideApproval(mgrActor, created.result.approval!.id, {
      decision: "APPROVED",
      note: "Approved within Q4 budget",
    });
    assert.equal(approved.purchaseOrder?.status, "APPROVED");
  });

  it("rejects unbalanced journals and closed financial periods", async () => {
    const finActor = await actorFor("finance@enterprisex.local");

    await assert.rejects(
      () =>
        postManualJournal(finActor, {
          periodId: "fp-2026-12",
          description: "Unbalanced test",
          sourceType: "MANUAL",
          sourceId: "m-1",
          lines: [
            { accountId: "coa-6100", debitCents: 10000, creditCents: 0, memo: "DR" },
            { accountId: "coa-1000", debitCents: 0, creditCents: 9000, memo: "CR" },
          ],
        }),
      (err: unknown) => err instanceof ErpError && err.code === "JOURNAL_UNBALANCED"
    );

    await assert.rejects(
      () =>
        postManualJournal(finActor, {
          periodId: "fp-2026-11",
          description: "Closed period attempt",
          sourceType: "MANUAL",
          sourceId: "m-2",
          lines: [
            { accountId: "coa-6100", debitCents: 5000, creditCents: 0, memo: "DR" },
            { accountId: "coa-1000", debitCents: 0, creditCents: 5000, memo: "CR" },
          ],
        }),
      (err: unknown) => err instanceof ErpError && err.code === "PERIOD_CLOSED"
    );
  });

  it("enforces idempotency replay and detects conflicting payload reuse", async () => {
    const finActor = await actorFor("finance@enterprisex.local");
    const payload = {
      periodId: "fp-2026-12",
      description: "Idempotent journal",
      sourceType: "MANUAL",
      sourceId: "m-idem",
      lines: [
        { accountId: "coa-6100", debitCents: 5000, creditCents: 0, memo: "DR" },
        { accountId: "coa-1000", debitCents: 0, creditCents: 5000, memo: "CR" },
      ],
    };

    const first = await postManualJournal(finActor, payload, "idem-je-100");
    assert.equal(first.replayed, false);

    const replay = await postManualJournal(finActor, payload, "idem-je-100");
    assert.equal(replay.replayed, true);
    assert.equal(replay.result.id, first.result.id);

    await assert.rejects(
      () =>
        postManualJournal(
          finActor,
          { ...payload, description: "Different payload!" },
          "idem-je-100"
        ),
      (err: unknown) => err instanceof ErpError && err.status === 409 && err.code === "IDEMPOTENCY_CONFLICT"
    );
  });

  it("blocks over-receipt on Goods Receipt and enforces 3-way match", async () => {
    const admin = await actorFor("admin@enterprisex.local");
    const poRes = await createPurchaseOrder(admin, {
      vendorId: "vnd-1",
      warehouseId: "wh-east",
      submitForApproval: false,
      lines: [{ itemId: "itm-2", qtyOrdered: 5 }],
    });
    const po = poRes.result.purchaseOrder;

    // Over-receipt attempt fails
    await assert.rejects(
      () =>
        createGoodsReceipt(admin, {
          poId: po.id,
          lines: [{ poLineId: po.lines[0].id, qtyReceived: 10 }],
        }),
      (err: unknown) => err instanceof ErpError && err.code === "OVER_RECEIPT_BLOCKED"
    );

    // Valid receipt succeeds and updates stock + balanced trial balance
    await createGoodsReceipt(admin, { poId: po.id });
    const inv = await createInvoice(admin, { direction: "AP", poId: po.id });
    assert.equal(inv.result.matchStatus, "THREE_WAY_MATCHED");

    const state = await loadState();
    const report = computeAnalyticsAndReports(state);
    assert.equal(report.trialBalance.isBalanced, true);
  });
});
