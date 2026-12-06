import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  computeAnalyticsAndReports,
  createInvoice,
  createPayment,
  createSalesOrder,
  ErpError,
  executePurchaseToPayCapstone,
  fulfillSalesOrder,
  injectIncidentScenario,
  recoverIncidents,
  RequestActor,
  runIntegrityDiagnostics,
} from "../../src/lib/erp/engine";
import { createInitialSeedState } from "../../src/lib/erp/seed";
import { loadState, setMemoryStateForTest } from "../../src/lib/erp/store";
import { IncidentScenario } from "../../src/lib/erp/types";

async function adminActor(): Promise<RequestActor> {
  const state = await loadState();
  return {
    user: state.users.find((u) => u.role === "erp_admin")!,
    requestId: "wf-test-req",
    ipAddress: "127.0.0.1",
  };
}

describe("EnterpriseX End-to-End Workflows, Rollback & Incident Recovery", () => {
  beforeEach(() => {
    setMemoryStateForTest(createInitialSeedState());
  });

  it("executes Purchase-to-Pay Capstone end-to-end and keeps trial balance balanced", async () => {
    const actor = await adminActor();
    const beforeState = await loadState();
    const beforeQty = beforeState.stockBalances.find((s) => s.itemId === "itm-2")!.qtyOnHand;

    const result = await executePurchaseToPayCapstone(actor, {
      vendorId: "vnd-1",
      warehouseId: "wh-east",
      itemId: "itm-2",
      qty: 6,
      simulateFailureAt: "NONE",
    });

    assert.equal(result.outcome, "COMMITTED");
    assert.equal(result.rolledBack, false);

    const afterState = await loadState();
    const afterQty = afterState.stockBalances.find((s) => s.itemId === "itm-2")!.qtyOnHand;
    assert.equal(afterQty, beforeQty + 6);

    const report = computeAnalyticsAndReports(afterState);
    assert.equal(report.trialBalance.isBalanced, true);
    assert.equal(runIntegrityDiagnostics(afterState).healthy, true);
  });

  it("safely rolls back all inventory, PO, invoice, and journal changes on mid-workflow failure", async () => {
    const actor = await adminActor();
    const beforeState = await loadState();
    const beforePoCount = beforeState.purchaseOrders.length;
    const beforeJeCount = beforeState.journalEntries.length;
    const beforeQty = beforeState.stockBalances.find((s) => s.itemId === "itm-1")!.qtyOnHand;

    for (const point of ["GOODS_RECEIPT", "INVOICE_MATCH", "PAYMENT"] as const) {
      const res = await executePurchaseToPayCapstone(actor, {
        vendorId: "vnd-1",
        warehouseId: "wh-east",
        itemId: "itm-1",
        qty: 5,
        simulateFailureAt: point,
      });
      assert.equal(res.rolledBack, true);
      assert.equal(res.outcome, "ROLLED_BACK_SAFELY");
    }

    const afterState = await loadState();
    assert.equal(afterState.purchaseOrders.length, beforePoCount);
    assert.equal(afterState.journalEntries.length, beforeJeCount);
    assert.equal(afterState.stockBalances.find((s) => s.itemId === "itm-1")!.qtyOnHand, beforeQty);
    assert.equal(runIntegrityDiagnostics(afterState).healthy, true);
  });

  it("completes Order-to-Cash (Sales Allocation -> Fulfillment -> AR Invoice -> Receipt)", async () => {
    const actor = await adminActor();
    const so = await createSalesOrder(actor, {
      customerId: "cust-2",
      warehouseId: "wh-east",
      lines: [{ itemId: "itm-1", qtyOrdered: 3 }],
    });
    assert.equal(so.status, "ALLOCATED");

    const fulfilled = await fulfillSalesOrder(actor, so.id);
    assert.equal(fulfilled.salesOrder.status, "FULFILLED");

    const arInv = await createInvoice(actor, { direction: "AR", soId: so.id });
    assert.equal(arInv.result.direction, "AR");
    assert.equal(arInv.result.status, "POSTED");

    const pay = await createPayment(actor, { invoiceId: arInv.result.id, method: "BANK_WIRE" });
    assert.equal(pay.result.invoice.status, "PAID");

    const state = await loadState();
    assert.equal(computeAnalyticsAndReports(state).trialBalance.isBalanced, true);
  });

  it("blocks insufficient stock sales order and duplicate AP invoice posting", async () => {
    const actor = await adminActor();
    await assert.rejects(
      () =>
        createSalesOrder(actor, {
          customerId: "cust-1",
          warehouseId: "wh-east",
          lines: [{ itemId: "itm-1", qtyOrdered: 999 }],
        }),
      (err: unknown) => err instanceof ErpError && err.code === "INSUFFICIENT_STOCK"
    );

    // po-1 already has an active AP invoice (inv-1)
    await assert.rejects(
      () => createInvoice(actor, { direction: "AP", poId: "po-1" }),
      (err: unknown) => err instanceof ErpError && err.code === "DUPLICATE_INVOICE_POSTING"
    );
  });

  it("injects, diagnoses, and auto-recovers all 5 ERP incident scenarios", async () => {
    const actor = await adminActor();
    const scenarios: IncidentScenario[] = [
      "LEDGER_IMBALANCE",
      "DUPLICATE_INVOICE",
      "STOCK_VALUATION_DRIFT",
      "PARTIAL_WORKFLOW",
      "CROSS_MODULE_MISMATCH",
    ];

    for (const sc of scenarios) {
      const injected = await injectIncidentScenario(actor, sc);
      assert.equal(injected.diagnostics.healthy, false);
      assert.ok(injected.diagnostics.issues.some((i) => i.code === sc));
    }

    const recovered = await recoverIncidents(actor);
    assert.equal(recovered.diagnostics.healthy, true);
    assert.equal(recovered.diagnostics.issueCount, 0);
    assert.ok(recovered.actionsApplied.length >= 5);
  });
});
