import crypto from "node:crypto";
import {
  hasModulePermission,
  issueTokenPair,
  toSafeUser,
  verifyPassword,
  verifyRefreshToken,
} from "./auth";
import { logStructured, recordMetric, runInTransaction } from "./store";
import {
  Approval,
  AuditLog,
  ChartOfAccount,
  ErpDatabaseState,
  ErpModule,
  GoodsReceipt,
  IncidentRun,
  IncidentScenario,
  IntegrationEvent,
  Invoice,
  JournalEntry,
  JournalLine,
  Payment,
  PermissionAction,
  PurchaseOrder,
  SafeUser,
  SalesOrder,
  StockLedgerEntry,
  User,
  Vendor,
} from "./types";

export class ErpError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface RequestActor {
  user: User;
  requestId: string;
  ipAddress: string;
}

function hashPayload(payload: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(payload ?? {})).digest("hex");
}

function nextCode(draft: ErpDatabaseState, seqKey: keyof ErpDatabaseState["sequences"], prefix: string): string {
  draft.sequences[seqKey] += 1;
  const num = String(draft.sequences[seqKey]).padStart(4, "0");
  return `${prefix}-${num}`;
}

export function appendAudit(
  draft: ErpDatabaseState,
  actor: RequestActor | { user: { id: string; orgId: string; role: User["role"] }; requestId: string; ipAddress: string },
  action: string,
  module: ErpModule | "system",
  entityType: string,
  entityId: string,
  beforeJson?: unknown,
  afterJson?: unknown
) {
  draft.sequences.aud += 1;
  const log: AuditLog = {
    id: `aud-${draft.sequences.aud}`,
    orgId: actor.user.orgId,
    requestId: actor.requestId,
    actorId: actor.user.id,
    actorRole: actor.user.role,
    action,
    module,
    entityType,
    entityId,
    beforeJson: beforeJson ?? null,
    afterJson: afterJson ?? null,
    ipAddress: actor.ipAddress,
    createdAt: new Date().toISOString(),
  };
  draft.auditLogs.unshift(log);
  if (draft.auditLogs.length > 500) {
    draft.auditLogs.length = 500;
  }
}

export function assertPermission(
  actor: RequestActor,
  module: ErpModule,
  action: PermissionAction,
  resourceOrgId?: string,
  resourceBranchId?: string
) {
  if (!actor.user.isActive) {
    throw new ErpError(403, "USER_INACTIVE", "User account is deactivated");
  }
  if (!hasModulePermission(actor.user.role, module, action)) {
    throw new ErpError(
      403,
      "FORBIDDEN_RBAC",
      `Role '${actor.user.role}' does not have '${action}' permission on module '${module}'`
    );
  }
  if (resourceOrgId && resourceOrgId !== actor.user.orgId) {
    throw new ErpError(403, "FORBIDDEN_ORG_SCOPE", "Cross-organization access denied");
  }
  if (
    resourceBranchId &&
    actor.user.role !== "erp_admin" &&
    actor.user.role !== "finance_officer" &&
    resourceBranchId !== actor.user.branchId
  ) {
    throw new ErpError(403, "FORBIDDEN_BRANCH_SCOPE", "Resource belongs to another branch");
  }
}

function getActiveOpenPeriod(draft: ErpDatabaseState, periodId?: string) {
  const period = periodId
    ? draft.financialPeriods.find((p) => p.id === periodId)
    : draft.financialPeriods.find((p) => p.status === "OPEN");
  if (!period) {
    throw new ErpError(422, "NO_OPEN_PERIOD", "No open financial period is available for posting");
  }
  if (period.status !== "OPEN") {
    throw new ErpError(422, "PERIOD_CLOSED", `Financial period ${period.code} is ${period.status}`);
  }
  return period;
}

export function buildAndValidateJournal(
  draft: ErpDatabaseState,
  params: {
    periodId?: string;
    sourceType: string;
    sourceId: string;
    description: string;
    postedBy: string;
    idempotencyKey?: string | null;
    lines: Array<{ accountId: string; debitCents: number; creditCents: number; memo?: string }>;
  }
): JournalEntry {
  const period = getActiveOpenPeriod(draft, params.periodId);
  if (params.lines.length < 2) {
    throw new ErpError(422, "JOURNAL_TOO_FEW_LINES", "Journal entry requires at least 2 lines");
  }

  let totalDebit = 0;
  let totalCredit = 0;
  const resolvedLines: JournalLine[] = params.lines.map((line, idx) => {
    const account = draft.chartOfAccounts.find((a) => a.id === line.accountId && a.isActive);
    if (!account) {
      throw new ErpError(404, "ACCOUNT_NOT_FOUND", `Active account ${line.accountId} not found`);
    }
    if (line.debitCents < 0 || line.creditCents < 0) {
      throw new ErpError(422, "NEGATIVE_AMOUNT", "Journal amounts cannot be negative");
    }
    if (line.debitCents > 0 && line.creditCents > 0) {
      throw new ErpError(422, "INVALID_JOURNAL_LINE", "A line cannot have both debit and credit > 0");
    }
    if (line.debitCents === 0 && line.creditCents === 0) {
      throw new ErpError(422, "ZERO_JOURNAL_LINE", "Journal line must have a non-zero debit or credit");
    }
    totalDebit += line.debitCents;
    totalCredit += line.creditCents;
    return {
      id: `jl-${draft.sequences.je + 1}-${idx + 1}`,
      accountId: account.id,
      accountCode: account.code,
      accountName: account.name,
      debitCents: line.debitCents,
      creditCents: line.creditCents,
      memo: line.memo || params.description,
    };
  });

  if (totalDebit !== totalCredit || totalDebit <= 0) {
    throw new ErpError(
      422,
      "JOURNAL_UNBALANCED",
      `Journal entry is unbalanced: debits=${totalDebit} vs credits=${totalCredit}`
    );
  }

  const entryNumber = nextCode(draft, "je", "JE-2026");
  const entry: JournalEntry = {
    id: `je-${draft.sequences.je}`,
    orgId: "org-1",
    periodId: period.id,
    entryNumber,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    description: params.description,
    status: "POSTED",
    idempotencyKey: params.idempotencyKey || null,
    postedBy: params.postedBy,
    postedAt: new Date().toISOString(),
    lines: resolvedLines,
  };
  draft.journalEntries.unshift(entry);
  return entry;
}

async function runIdempotent<T>(
  draft: ErpDatabaseState,
  scope: string,
  idempotencyKey: string | undefined | null,
  payload: unknown,
  handler: () => T
): Promise<{ result: T; replayed: boolean }> {
  if (!idempotencyKey) {
    return { result: handler(), replayed: false };
  }
  const compositeKey = `${scope}:${idempotencyKey}`;
  const reqHash = hashPayload(payload);
  const existing = draft.idempotencyKeys[compositeKey];
  if (existing) {
    if (existing.requestHash !== reqHash) {
      throw new ErpError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency-Key was already used with a different request payload"
      );
    }
    recordMetric("idempotentReplays");
    return { result: existing.responseJson as T, replayed: true };
  }
  const result = handler();
  draft.idempotencyKeys[compositeKey] = {
    key: compositeKey,
    scope,
    requestHash: reqHash,
    statusCode: 200,
    responseJson: result,
    createdAt: new Date().toISOString(),
  };
  return { result, replayed: false };
}

export async function loginUser(email: string, password: string, requestId: string, ipAddress: string) {
  return runInTransaction((draft) => {
    const user = draft.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new ErpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }
    if (!user.isActive) {
      throw new ErpError(403, "USER_INACTIVE", "Account is disabled");
    }
    const tokens = issueTokenPair(user);
    appendAudit(
      draft,
      { user, requestId, ipAddress },
      "USER_LOGIN",
      "admin",
      "USER",
      user.id,
      null,
      { role: user.role }
    );
    logStructured("info", "auth.login", { requestId, userId: user.id, role: user.role });
    return { user: toSafeUser(user), ...tokens };
  });
}

export async function refreshSession(refreshToken: string, requestId: string, ipAddress: string) {
  const claims = verifyRefreshToken(refreshToken);
  if (!claims) {
    throw new ErpError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid or expired");
  }
  return runInTransaction((draft) => {
    if (draft.revokedTokens.some((t) => t.jti === claims.jti)) {
      throw new ErpError(401, "TOKEN_REVOKED", "Refresh token has been revoked");
    }
    const user = draft.users.find((u) => u.id === claims.sub && u.isActive);
    if (!user) {
      throw new ErpError(401, "USER_NOT_FOUND", "User not found or inactive");
    }
    // Rotate refresh token: revoke old jti
    draft.revokedTokens.push({
      jti: claims.jti,
      userId: user.id,
      revokedAt: new Date().toISOString(),
      expiresAt: new Date(claims.exp * 1000).toISOString(),
    });
    const tokens = issueTokenPair(user);
    appendAudit(draft, { user, requestId, ipAddress }, "TOKEN_REFRESHED", "admin", "SESSION", claims.jti);
    return { user: toSafeUser(user), ...tokens };
  });
}

export async function revokeSessionToken(
  actor: RequestActor,
  jti: string,
  expUnix: number,
  refreshToken?: string
) {
  return runInTransaction((draft) => {
    const nowIso = new Date().toISOString();
    draft.revokedTokens.push({
      jti,
      userId: actor.user.id,
      revokedAt: nowIso,
      expiresAt: new Date(expUnix * 1000).toISOString(),
    });
    if (refreshToken) {
      const refClaims = verifyRefreshToken(refreshToken);
      if (refClaims) {
        draft.revokedTokens.push({
          jti: refClaims.jti,
          userId: actor.user.id,
          revokedAt: nowIso,
          expiresAt: new Date(refClaims.exp * 1000).toISOString(),
        });
      }
    }
    appendAudit(draft, actor, "USER_LOGOUT_REVOKED", "admin", "SESSION", jti);
    return { revoked: true };
  });
}

export async function createAccount(
  actor: RequestActor,
  input: { code: string; name: string; accountType: ChartOfAccount["accountType"]; normalBalance: ChartOfAccount["normalBalance"] }
) {
  assertPermission(actor, "chart_of_accounts", "write");
  return runInTransaction((draft) => {
    if (draft.chartOfAccounts.some((a) => a.code === input.code)) {
      throw new ErpError(409, "DUPLICATE_ACCOUNT_CODE", `Account code ${input.code} already exists`);
    }
    const account: ChartOfAccount = {
      id: `coa-${input.code}-${Date.now().toString(36)}`,
      orgId: actor.user.orgId,
      code: input.code,
      name: input.name,
      accountType: input.accountType,
      normalBalance: input.normalBalance,
      isActive: true,
    };
    draft.chartOfAccounts.push(account);
    appendAudit(draft, actor, "ACCOUNT_CREATED", "chart_of_accounts", "ACCOUNT", account.id, null, account);
    return account;
  });
}

export async function createVendor(
  actor: RequestActor,
  input: { code: string; name: string; taxId: string; email: string; paymentTermsDays: number; rating: number }
) {
  assertPermission(actor, "vendors", "write");
  return runInTransaction((draft) => {
    if (draft.vendors.some((v) => v.code.toUpperCase() === input.code.toUpperCase())) {
      throw new ErpError(409, "DUPLICATE_VENDOR_CODE", `Vendor code ${input.code} already exists`);
    }
    const vendor: Vendor = {
      id: `vnd-${Date.now().toString(36)}`,
      orgId: actor.user.orgId,
      code: input.code.toUpperCase(),
      name: input.name,
      taxId: input.taxId,
      email: input.email,
      paymentTermsDays: input.paymentTermsDays,
      status: "ACTIVE",
      rating: input.rating,
      createdAt: new Date().toISOString(),
    };
    draft.vendors.unshift(vendor);
    appendAudit(draft, actor, "VENDOR_CREATED", "vendors", "VENDOR", vendor.id, null, vendor);
    return vendor;
  });
}

export async function createPurchaseOrder(
  actor: RequestActor,
  input: {
    vendorId: string;
    warehouseId: string;
    departmentId?: string;
    submitForApproval: boolean;
    lines: Array<{ itemId: string; qtyOrdered: number; unitCostCents?: number }>;
  },
  idempotencyKey?: string | null
) {
  assertPermission(actor, "procurement", "write");
  return runInTransaction((draft) =>
    runIdempotent(draft, "create_po", idempotencyKey, input, () => {
      const vendor = draft.vendors.find((v) => v.id === input.vendorId);
      if (!vendor) throw new ErpError(404, "VENDOR_NOT_FOUND", "Vendor not found");
      if (vendor.status !== "ACTIVE") {
        throw new ErpError(422, "VENDOR_NOT_ACTIVE", `Vendor ${vendor.name} is ${vendor.status}`);
      }
      const warehouse = draft.warehouses.find((w) => w.id === input.warehouseId && w.isActive);
      if (!warehouse) throw new ErpError(404, "WAREHOUSE_NOT_FOUND", "Active warehouse not found");

      let subtotalCents = 0;
      let taxCents = 0;
      const poLines = input.lines.map((line, idx) => {
        const item = draft.items.find((i) => i.id === line.itemId);
        if (!item) throw new ErpError(404, "ITEM_NOT_FOUND", `Item ${line.itemId} not found`);
        const unitCost = line.unitCostCents ?? item.unitCostCents;
        const taxRule = draft.taxRules.find((t) => t.code === item.taxCode) || draft.taxRules[0];
        const lineSub = unitCost * line.qtyOrdered;
        const lineTax = Math.round((lineSub * taxRule.rateBps) / 10000);
        subtotalCents += lineSub;
        taxCents += lineTax;
        return {
          id: `pol-${draft.sequences.po + 1}-${idx + 1}`,
          itemId: item.id,
          sku: item.sku,
          itemName: item.name,
          qtyOrdered: line.qtyOrdered,
          qtyReceived: 0,
          unitCostCents: unitCost,
          taxBps: taxRule.rateBps,
          lineTotalCents: lineSub,
        };
      });

      const totalCents = subtotalCents + taxCents;
      const needsApproval =
        input.submitForApproval &&
        (totalCents > actor.user.approvalLimitCents || actor.user.role === "procurement_officer");

      const poNumber = nextCode(draft, "po", "PO-2026");
      const po: PurchaseOrder = {
        id: `po-${draft.sequences.po}`,
        orgId: actor.user.orgId,
        branchId: actor.user.branchId,
        departmentId: input.departmentId || actor.user.departmentId,
        warehouseId: warehouse.id,
        poNumber,
        vendorId: vendor.id,
        vendorName: vendor.name,
        status: needsApproval ? "PENDING_APPROVAL" : "APPROVED",
        subtotalCents,
        taxCents,
        totalCents,
        currency: "USD",
        createdBy: actor.user.id,
        approvedBy: needsApproval ? null : actor.user.id,
        approvedAt: needsApproval ? null : new Date().toISOString(),
        idempotencyKey: idempotencyKey || null,
        version: 1,
        createdAt: new Date().toISOString(),
        lines: poLines,
      };
      draft.purchaseOrders.unshift(po);

      let approval: Approval | null = null;
      if (needsApproval) {
        const aprCode = nextCode(draft, "apr", "APR-2026");
        approval = {
          id: `apr-${draft.sequences.apr}`,
          orgId: actor.user.orgId,
          entityType: "PURCHASE_ORDER",
          entityId: po.id,
          entityCode: po.poNumber,
          requestedBy: actor.user.id,
          requestedByName: actor.user.fullName,
          approverId: null,
          approverName: null,
          amountCents: totalCents,
          requiredLimitCents: actor.user.approvalLimitCents,
          status: "PENDING",
          decisionNote: `Auto-routed (${aprCode}): exceeds creator limit ($${(actor.user.approvalLimitCents / 100).toFixed(2)})`,
          decidedAt: null,
          createdAt: new Date().toISOString(),
        };
        draft.approvals.unshift(approval);
      }

      appendAudit(draft, actor, "PURCHASE_ORDER_CREATED", "procurement", "PURCHASE_ORDER", po.id, null, po);
      return { purchaseOrder: po, approval };
    })
  );
}

export async function decideApproval(
  actor: RequestActor,
  approvalId: string,
  input: { decision: "APPROVED" | "REJECTED"; note: string }
) {
  assertPermission(actor, "approvals", "approve");
  return runInTransaction((draft) => {
    const approval = draft.approvals.find((a) => a.id === approvalId);
    if (!approval) throw new ErpError(404, "APPROVAL_NOT_FOUND", "Approval request not found");
    if (approval.status !== "PENDING") {
      throw new ErpError(409, "APPROVAL_ALREADY_DECIDED", `Approval is already ${approval.status}`);
    }
    if (actor.user.approvalLimitCents < approval.amountCents && input.decision === "APPROVED") {
      throw new ErpError(
        403,
        "APPROVAL_LIMIT_EXCEEDED",
        `Your approval limit ($${(actor.user.approvalLimitCents / 100).toFixed(2)}) is below the required $${(approval.amountCents / 100).toFixed(2)}`
      );
    }
    if (approval.requestedBy === actor.user.id && actor.user.role !== "erp_admin") {
      throw new ErpError(403, "SEGREGATION_OF_DUTIES", "Requester cannot self-approve their own purchase order");
    }

    const before = { ...approval };
    approval.status = input.decision;
    approval.approverId = actor.user.id;
    approval.approverName = actor.user.fullName;
    approval.decisionNote = input.note || (input.decision === "APPROVED" ? "Approved" : "Rejected");
    approval.decidedAt = new Date().toISOString();

    const po = draft.purchaseOrders.find((p) => p.id === approval.entityId);
    if (po) {
      po.status = input.decision === "APPROVED" ? "APPROVED" : "CANCELLED";
      po.approvedBy = input.decision === "APPROVED" ? actor.user.id : null;
      po.approvedAt = input.decision === "APPROVED" ? approval.decidedAt : null;
      po.version += 1;
    }

    draft.sequences.intg += 1;
    draft.integrationEvents.unshift({
      id: `intg-${draft.sequences.intg}`,
      channel: "EMAIL",
      status: "DELIVERED",
      attempts: 1,
      payload: {
        to: po ? draft.vendors.find((v) => v.id === po.vendorId)?.email : "procurement@enterprisex.local",
        subject: `${approval.entityCode} ${input.decision}`,
        note: approval.decisionNote,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    appendAudit(draft, actor, `APPROVAL_${input.decision}`, "approvals", "APPROVAL", approval.id, before, approval);
    return { approval, purchaseOrder: po || null };
  });
}

function receiveAgainstPoInDraft(
  draft: ErpDatabaseState,
  actor: RequestActor,
  input: { poId: string; warehouseId?: string; lines?: Array<{ poLineId: string; qtyReceived: number }> },
  idempotencyKey?: string | null
) {
  const po = draft.purchaseOrders.find((p) => p.id === input.poId);
  if (!po) throw new ErpError(404, "PO_NOT_FOUND", "Purchase order not found");
  if (po.status !== "APPROVED" && po.status !== "PARTIALLY_RECEIVED") {
    throw new ErpError(422, "PO_NOT_RECEIVABLE", `PO ${po.poNumber} must be APPROVED before receipt (current: ${po.status})`);
  }

  const targetWhId = input.warehouseId || po.warehouseId;
  if (
    actor.user.role === "warehouse_operator" &&
    actor.user.warehouseId &&
    actor.user.warehouseId !== targetWhId
  ) {
    throw new ErpError(403, "FORBIDDEN_WAREHOUSE_SCOPE", "Operator is not assigned to target warehouse");
  }

  const linesToReceive =
    input.lines && input.lines.length > 0
      ? input.lines
      : po.lines
          .filter((l) => l.qtyOrdered - l.qtyReceived > 0)
          .map((l) => ({ poLineId: l.id, qtyReceived: l.qtyOrdered - l.qtyReceived }));

  if (linesToReceive.length === 0) {
    throw new ErpError(422, "NOTHING_TO_RECEIVE", "All lines on this PO are already received");
  }

  const grnNumber = nextCode(draft, "grn", "GRN-2026");
  const grnId = `grn-${draft.sequences.grn}`;
  let totalReceiptValueCents = 0;

  const grnLines = linesToReceive.map((reqLine, idx) => {
    const poLine = po.lines.find((l) => l.id === reqLine.poLineId);
    if (!poLine) throw new ErpError(404, "PO_LINE_NOT_FOUND", `PO line ${reqLine.poLineId} not found`);
    const remaining = poLine.qtyOrdered - poLine.qtyReceived;
    if (reqLine.qtyReceived > remaining) {
      throw new ErpError(
        422,
        "OVER_RECEIPT_BLOCKED",
        `Cannot receive ${reqLine.qtyReceived} of ${poLine.sku}; only ${remaining} remaining`
      );
    }

    poLine.qtyReceived += reqLine.qtyReceived;
    const lineValue = reqLine.qtyReceived * poLine.unitCostCents;
    totalReceiptValueCents += lineValue;

    let stockBal = draft.stockBalances.find(
      (s) => s.warehouseId === targetWhId && s.itemId === poLine.itemId
    );
    const warehouse = draft.warehouses.find((w) => w.id === targetWhId);
    const item = draft.items.find((i) => i.id === poLine.itemId);
    if (!stockBal) {
      stockBal = {
        id: `sb-${targetWhId}-${poLine.itemId}`,
        warehouseId: targetWhId,
        warehouseName: warehouse?.name || targetWhId,
        itemId: poLine.itemId,
        sku: poLine.sku,
        itemName: poLine.itemName,
        qtyOnHand: 0,
        qtyReserved: 0,
        avgCostCents: poLine.unitCostCents,
        totalValueCents: 0,
        reorderPoint: item?.reorderPoint ?? 10,
        valuationMethod: item?.valuationMethod ?? "WEIGHTED_AVG",
        version: 1,
      };
      draft.stockBalances.push(stockBal);
    }

    const newQty = stockBal.qtyOnHand + reqLine.qtyReceived;
    const newTotalVal = stockBal.totalValueCents + lineValue;
    stockBal.qtyOnHand = newQty;
    stockBal.totalValueCents = newTotalVal;
    stockBal.avgCostCents = newQty > 0 ? Math.round(newTotalVal / newQty) : poLine.unitCostCents;
    stockBal.version += 1;

    const ledgerRow: StockLedgerEntry = {
      id: `sl-${Date.now().toString(36)}-${idx}`,
      orgId: po.orgId,
      warehouseId: targetWhId,
      itemId: poLine.itemId,
      sku: poLine.sku,
      movementType: "RECEIPT",
      qtyDelta: reqLine.qtyReceived,
      unitCostCents: poLine.unitCostCents,
      valueDeltaCents: lineValue,
      balanceQtyAfter: newQty,
      balanceValueAfter: newTotalVal,
      referenceType: "GOODS_RECEIPT",
      referenceId: grnNumber,
      createdBy: actor.user.id,
      createdAt: new Date().toISOString(),
    };
    draft.stockLedger.unshift(ledgerRow);

    return {
      id: `grnl-${draft.sequences.grn}-${idx + 1}`,
      poLineId: poLine.id,
      itemId: poLine.itemId,
      sku: poLine.sku,
      itemName: poLine.itemName,
      qtyReceived: reqLine.qtyReceived,
      unitCostCents: poLine.unitCostCents,
    };
  });

  const allReceived = po.lines.every((l) => l.qtyReceived === l.qtyOrdered);
  po.status = allReceived ? "RECEIVED" : "PARTIALLY_RECEIVED";
  po.version += 1;

  const journal = buildAndValidateJournal(draft, {
    sourceType: "GOODS_RECEIPT",
    sourceId: grnNumber,
    description: `Goods receipt ${grnNumber} against ${po.poNumber}`,
    postedBy: actor.user.id,
    idempotencyKey: idempotencyKey ? `${idempotencyKey}-je` : null,
    lines: [
      {
        accountId: "coa-1400",
        debitCents: totalReceiptValueCents,
        creditCents: 0,
        memo: `Inventory receipt ${grnNumber}`,
      },
      {
        accountId: "coa-2100",
        debitCents: 0,
        creditCents: totalReceiptValueCents,
        memo: `GRN clearing accrual for ${po.poNumber}`,
      },
    ],
  });

  const grn: GoodsReceipt = {
    id: grnId,
    orgId: po.orgId,
    warehouseId: targetWhId,
    grnNumber,
    poId: po.id,
    poNumber: po.poNumber,
    status: "POSTED",
    receivedBy: actor.user.id,
    receivedAt: new Date().toISOString(),
    journalEntryId: journal.id,
    idempotencyKey: idempotencyKey || null,
    lines: grnLines,
  };
  draft.goodsReceipts.unshift(grn);
  appendAudit(draft, actor, "GOODS_RECEIPT_POSTED", "goods_receipts", "GOODS_RECEIPT", grn.id, null, grn);
  return { goodsReceipt: grn, journalEntry: journal, purchaseOrder: po };
}

export async function createGoodsReceipt(
  actor: RequestActor,
  input: { poId: string; warehouseId?: string; lines?: Array<{ poLineId: string; qtyReceived: number }> },
  idempotencyKey?: string | null
) {
  assertPermission(actor, "goods_receipts", "write");
  return runInTransaction((draft) =>
    runIdempotent(draft, "create_grn", idempotencyKey, input, () =>
      receiveAgainstPoInDraft(draft, actor, input, idempotencyKey)
    )
  );
}

function createInvoiceInDraft(
  draft: ErpDatabaseState,
  actor: RequestActor,
  input: {
    direction: "AP" | "AR";
    poId?: string;
    grnId?: string;
    soId?: string;
    invoiceNumber?: string;
    billedSubtotalCents?: number;
    billedTaxCents?: number;
    dueDays?: number;
  },
  idempotencyKey?: string | null
) {
  const dueDate = new Date(Date.now() + (input.dueDays ?? 30) * 86400000).toISOString().slice(0, 10);

  if (input.direction === "AP") {
    const po = draft.purchaseOrders.find((p) => p.id === input.poId);
    if (!po) throw new ErpError(404, "PO_NOT_FOUND", "Purchase order is required for AP invoice");
    const grn =
      (input.grnId && draft.goodsReceipts.find((g) => g.id === input.grnId)) ||
      draft.goodsReceipts.find((g) => g.poId === po.id && g.status === "POSTED");
    if (!grn) {
      throw new ErpError(422, "THREE_WAY_MATCH_MISSING_GRN", `No posted goods receipt found for ${po.poNumber}`);
    }

    const existingDuplicate = draft.invoices.find(
      (inv) =>
        inv.direction === "AP" &&
        inv.poId === po.id &&
        inv.status !== "VOIDED" &&
        (!input.invoiceNumber || inv.invoiceNumber === input.invoiceNumber)
    );
    if (existingDuplicate) {
      throw new ErpError(
        409,
        "DUPLICATE_INVOICE_POSTING",
        `An active AP invoice (${existingDuplicate.invoiceNumber}) already exists for ${po.poNumber}`
      );
    }

    const grnSubtotal = grn.lines.reduce((acc, l) => acc + l.qtyReceived * l.unitCostCents, 0);
    const billedSubtotal = input.billedSubtotalCents ?? grnSubtotal;
    const billedTax = input.billedTaxCents ?? po.taxCents;
    const billedTotal = billedSubtotal + billedTax;
    const variance = Math.abs(billedSubtotal - grnSubtotal);
    const invNumber = input.invoiceNumber || nextCode(draft, "inv", "INV-AP-2026");

    const isMatched = variance <= 100 && billedSubtotal <= po.subtotalCents + 100;
    let journalEntryId: string | null = null;

    if (isMatched) {
      const jeLines: Array<{ accountId: string; debitCents: number; creditCents: number; memo: string }> = [
        { accountId: "coa-2100", debitCents: billedSubtotal, creditCents: 0, memo: `Clear ${grn.grnNumber}` },
        { accountId: "coa-2000", debitCents: 0, creditCents: billedTotal, memo: `AP payable ${invNumber}` },
      ];
      if (billedTax > 0) {
        jeLines.splice(1, 0, {
          accountId: "coa-1500",
          debitCents: billedTax,
          creditCents: 0,
          memo: `Input VAT ${invNumber}`,
        });
      }
      const je = buildAndValidateJournal(draft, {
        sourceType: "AP_INVOICE",
        sourceId: invNumber,
        description: `3-way matched AP invoice ${invNumber} for ${po.poNumber}`,
        postedBy: actor.user.id,
        idempotencyKey: idempotencyKey ? `${idempotencyKey}-je` : null,
        lines: jeLines,
      });
      journalEntryId = je.id;
      po.status = "INVOICED";
      po.version += 1;
    }

    const invoice: Invoice = {
      id: `inv-${draft.sequences.inv}`,
      orgId: po.orgId,
      invoiceNumber: invNumber,
      direction: "AP",
      vendorId: po.vendorId,
      customerId: null,
      counterpartyName: po.vendorName,
      poId: po.id,
      grnId: grn.id,
      soId: null,
      status: isMatched ? "POSTED" : "DRAFT",
      matchStatus: isMatched ? "THREE_WAY_MATCHED" : "VARIANCE_HOLD",
      subtotalCents: billedSubtotal,
      taxCents: billedTax,
      totalCents: billedTotal,
      paidCents: 0,
      dueDate,
      journalEntryId,
      idempotencyKey: idempotencyKey || null,
      version: 1,
      createdAt: new Date().toISOString(),
    };
    draft.invoices.unshift(invoice);
    appendAudit(draft, actor, "AP_INVOICE_CREATED", "invoices", "INVOICE", invoice.id, null, invoice);
    return invoice;
  }

  // AR Invoice from Sales Order
  const so = draft.salesOrders.find((s) => s.id === input.soId);
  if (!so) throw new ErpError(404, "SO_NOT_FOUND", "Sales order is required for AR invoice");
  if (so.status !== "FULFILLED") {
    throw new ErpError(422, "SO_NOT_FULFILLED", `Sales order ${so.soNumber} must be FULFILLED before AR invoicing`);
  }
  const invNumber = input.invoiceNumber || nextCode(draft, "inv", "INV-AR-2026");
  const arLines: Array<{ accountId: string; debitCents: number; creditCents: number; memo: string }> = [
    { accountId: "coa-1200", debitCents: so.totalCents, creditCents: 0, memo: `AR receivable ${invNumber}` },
    { accountId: "coa-4000", debitCents: 0, creditCents: so.subtotalCents, memo: `Sales revenue ${so.soNumber}` },
  ];
  if (so.taxCents > 0) {
    arLines.push({
      accountId: "coa-2200",
      debitCents: 0,
      creditCents: so.taxCents,
      memo: `Output VAT ${invNumber}`,
    });
  }
  const je = buildAndValidateJournal(draft, {
    sourceType: "AR_INVOICE",
    sourceId: invNumber,
    description: `AR sales invoice ${invNumber} for ${so.soNumber}`,
    postedBy: actor.user.id,
    idempotencyKey: idempotencyKey ? `${idempotencyKey}-je` : null,
    lines: arLines,
  });

  const invoice: Invoice = {
    id: `inv-${draft.sequences.inv}`,
    orgId: so.orgId,
    invoiceNumber: invNumber,
    direction: "AR",
    vendorId: null,
    customerId: so.customerId,
    counterpartyName: so.customerName,
    poId: null,
    grnId: null,
    soId: so.id,
    status: "POSTED",
    matchStatus: "NOT_APPLICABLE",
    subtotalCents: so.subtotalCents,
    taxCents: so.taxCents,
    totalCents: so.totalCents,
    paidCents: 0,
    dueDate,
    journalEntryId: je.id,
    idempotencyKey: idempotencyKey || null,
    version: 1,
    createdAt: new Date().toISOString(),
  };
  so.status = "INVOICED";
  so.version += 1;
  draft.invoices.unshift(invoice);
  appendAudit(draft, actor, "AR_INVOICE_CREATED", "invoices", "INVOICE", invoice.id, null, invoice);
  return invoice;
}

export async function createInvoice(
  actor: RequestActor,
  input: Parameters<typeof createInvoiceInDraft>[2],
  idempotencyKey?: string | null
) {
  assertPermission(actor, "invoices", "write");
  return runInTransaction((draft) =>
    runIdempotent(draft, "create_invoice", idempotencyKey, input, () =>
      createInvoiceInDraft(draft, actor, input, idempotencyKey)
    )
  );
}

function createPaymentInDraft(
  draft: ErpDatabaseState,
  actor: RequestActor,
  input: { invoiceId: string; amountCents?: number; method: Payment["method"]; referenceCode?: string },
  idempotencyKey?: string | null
) {
  const invoice = draft.invoices.find((i) => i.id === input.invoiceId);
  if (!invoice) throw new ErpError(404, "INVOICE_NOT_FOUND", "Invoice not found");
  if (invoice.matchStatus === "VARIANCE_HOLD" || invoice.status === "DRAFT" || invoice.status === "VOIDED") {
    throw new ErpError(
      422,
      "INVOICE_NOT_PAYABLE",
      `Invoice ${invoice.invoiceNumber} is ${invoice.status} (${invoice.matchStatus}) and cannot be settled`
    );
  }
  const remaining = invoice.totalCents - invoice.paidCents;
  if (remaining <= 0 || invoice.status === "PAID") {
    throw new ErpError(409, "INVOICE_ALREADY_PAID", `Invoice ${invoice.invoiceNumber} is already fully paid`);
  }
  const payAmount = input.amountCents ?? remaining;
  if (payAmount > remaining) {
    throw new ErpError(
      422,
      "OVERPAYMENT_BLOCKED",
      `Payment ${payAmount} exceeds remaining balance ${remaining}`
    );
  }

  const payNumber = nextCode(draft, "pay", "PAY-2026");
  const direction: Payment["direction"] = invoice.direction === "AP" ? "OUTBOUND" : "INBOUND";
  const je = buildAndValidateJournal(draft, {
    sourceType: direction === "OUTBOUND" ? "AP_PAYMENT" : "AR_RECEIPT",
    sourceId: payNumber,
    description: `${direction === "OUTBOUND" ? "Vendor payment" : "Customer receipt"} ${payNumber} for ${invoice.invoiceNumber}`,
    postedBy: actor.user.id,
    idempotencyKey: idempotencyKey ? `${idempotencyKey}-je` : null,
    lines:
      direction === "OUTBOUND"
        ? [
            { accountId: "coa-2000", debitCents: payAmount, creditCents: 0, memo: `Settle AP ${invoice.invoiceNumber}` },
            { accountId: "coa-1000", debitCents: 0, creditCents: payAmount, memo: `Cash disbursement ${payNumber}` },
          ]
        : [
            { accountId: "coa-1000", debitCents: payAmount, creditCents: 0, memo: `Customer deposit ${payNumber}` },
            { accountId: "coa-1200", debitCents: 0, creditCents: payAmount, memo: `Settle AR ${invoice.invoiceNumber}` },
          ],
  });

  invoice.paidCents += payAmount;
  invoice.status = invoice.paidCents >= invoice.totalCents ? "PAID" : "PARTIALLY_PAID";
  invoice.version += 1;

  if (invoice.status === "PAID" && invoice.poId) {
    const po = draft.purchaseOrders.find((p) => p.id === invoice.poId);
    if (po) {
      po.status = "PAID";
      po.version += 1;
    }
  }
  if (invoice.status === "PAID" && invoice.soId) {
    const so = draft.salesOrders.find((s) => s.id === invoice.soId);
    if (so) {
      so.status = "PAID";
      so.version += 1;
    }
  }

  const payment: Payment = {
    id: `pay-${draft.sequences.pay}`,
    orgId: invoice.orgId,
    paymentNumber: payNumber,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    direction,
    method: input.method,
    amountCents: payAmount,
    status: "COMPLETED",
    referenceCode: input.referenceCode || `REF-${payNumber}`,
    journalEntryId: je.id,
    idempotencyKey: idempotencyKey || null,
    processedBy: actor.user.id,
    paidAt: new Date().toISOString(),
  };
  draft.payments.unshift(payment);

  draft.sequences.intg += 1;
  draft.integrationEvents.unshift({
    id: `intg-${draft.sequences.intg}`,
    channel: "EMAIL",
    status: "DELIVERED",
    attempts: 1,
    payload: {
      subject: `Payment Confirmation ${payNumber}`,
      invoiceNumber: invoice.invoiceNumber,
      amountCents: payAmount,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  appendAudit(draft, actor, "PAYMENT_COMPLETED", "payments", "PAYMENT", payment.id, null, payment);
  return { payment, invoice, journalEntry: je };
}

export async function createPayment(
  actor: RequestActor,
  input: { invoiceId: string; amountCents?: number; method: Payment["method"]; referenceCode?: string },
  idempotencyKey?: string | null
) {
  assertPermission(actor, "payments", "write");
  return runInTransaction((draft) =>
    runIdempotent(draft, "create_payment", idempotencyKey, input, () =>
      createPaymentInDraft(draft, actor, input, idempotencyKey)
    )
  );
}

export async function createSalesOrder(
  actor: RequestActor,
  input: { customerId: string; warehouseId: string; lines: Array<{ itemId: string; qtyOrdered: number }> }
) {
  assertPermission(actor, "sales", "write");
  return runInTransaction((draft) => {
    const customer = draft.customers.find((c) => c.id === input.customerId);
    if (!customer) throw new ErpError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
    if (customer.status !== "ACTIVE") {
      throw new ErpError(422, "CUSTOMER_INACTIVE", `Customer ${customer.name} is ${customer.status}`);
    }

    let subtotalCents = 0;
    let taxCents = 0;
    const soLines = input.lines.map((line, idx) => {
      const item = draft.items.find((i) => i.id === line.itemId);
      if (!item) throw new ErpError(404, "ITEM_NOT_FOUND", `Item ${line.itemId} not found`);
      const bal = draft.stockBalances.find(
        (s) => s.warehouseId === input.warehouseId && s.itemId === item.id
      );
      const available = bal ? bal.qtyOnHand - bal.qtyReserved : 0;
      if (!bal || available < line.qtyOrdered) {
        throw new ErpError(
          422,
          "INSUFFICIENT_STOCK",
          `Insufficient available stock for ${item.sku}: requested ${line.qtyOrdered}, available ${available}`
        );
      }

      bal.qtyReserved += line.qtyOrdered;
      bal.version += 1;

      const taxRule = draft.taxRules.find((t) => t.code === item.taxCode) || draft.taxRules[0];
      const lineSub = item.unitPriceCents * line.qtyOrdered;
      const lineTax = Math.round((lineSub * taxRule.rateBps) / 10000);
      subtotalCents += lineSub;
      taxCents += lineTax;

      return {
        id: `sol-${draft.sequences.so + 1}-${idx + 1}`,
        itemId: item.id,
        sku: item.sku,
        itemName: item.name,
        qtyOrdered: line.qtyOrdered,
        qtyAllocated: line.qtyOrdered,
        unitPriceCents: item.unitPriceCents,
        taxBps: taxRule.rateBps,
        lineTotalCents: lineSub,
      };
    });

    const totalCents = subtotalCents + taxCents;
    if (totalCents > customer.creditLimitCents) {
      throw new ErpError(
        422,
        "CREDIT_LIMIT_EXCEEDED",
        `Order total exceeds customer credit limit (${customer.creditLimitCents} cents)`
      );
    }

    const soNumber = nextCode(draft, "so", "SO-2026");
    const so: SalesOrder = {
      id: `so-${draft.sequences.so}`,
      orgId: actor.user.orgId,
      branchId: actor.user.branchId,
      warehouseId: input.warehouseId,
      soNumber,
      customerId: customer.id,
      customerName: customer.name,
      status: "ALLOCATED",
      subtotalCents,
      taxCents,
      totalCents,
      createdBy: actor.user.id,
      version: 1,
      createdAt: new Date().toISOString(),
      lines: soLines,
    };

    for (const line of soLines) {
      const bal = draft.stockBalances.find(
        (s) => s.warehouseId === input.warehouseId && s.itemId === line.itemId
      )!;
      draft.stockLedger.unshift({
        id: `sl-res-${Date.now().toString(36)}-${line.itemId}`,
        orgId: actor.user.orgId,
        warehouseId: input.warehouseId,
        itemId: line.itemId,
        sku: line.sku,
        movementType: "RESERVE",
        qtyDelta: 0,
        unitCostCents: bal.avgCostCents,
        valueDeltaCents: 0,
        balanceQtyAfter: bal.qtyOnHand,
        balanceValueAfter: bal.totalValueCents,
        referenceType: "SALES_ORDER",
        referenceId: soNumber,
        createdBy: actor.user.id,
        createdAt: new Date().toISOString(),
      });
    }

    draft.salesOrders.unshift(so);
    appendAudit(draft, actor, "SALES_ORDER_ALLOCATED", "sales", "SALES_ORDER", so.id, null, so);
    return so;
  });
}

export async function fulfillSalesOrder(actor: RequestActor, soId: string) {
  assertPermission(actor, "sales", "write");
  return runInTransaction((draft) => {
    const so = draft.salesOrders.find((s) => s.id === soId);
    if (!so) throw new ErpError(404, "SO_NOT_FOUND", "Sales order not found");
    if (so.status !== "CONFIRMED" && so.status !== "ALLOCATED") {
      throw new ErpError(422, "SO_CANNOT_FULFILL", `Sales order ${so.soNumber} is ${so.status}`);
    }

    let totalCogsCents = 0;
    for (const line of so.lines) {
      const bal = draft.stockBalances.find(
        (s) => s.warehouseId === so.warehouseId && s.itemId === line.itemId
      );
      if (!bal || bal.qtyOnHand < line.qtyOrdered) {
        throw new ErpError(422, "INSUFFICIENT_STOCK", `Stock missing for ${line.sku}`);
      }
      const unallocatedNeed = line.qtyOrdered - line.qtyAllocated;
      if (unallocatedNeed > 0 && bal.qtyOnHand - bal.qtyReserved < unallocatedNeed) {
        throw new ErpError(422, "INSUFFICIENT_FREE_STOCK", `Free stock insufficient for ${line.sku}`);
      }
      const issueValue = line.qtyOrdered * bal.avgCostCents;
      totalCogsCents += issueValue;
      bal.qtyOnHand -= line.qtyOrdered;
      bal.qtyReserved = Math.max(0, bal.qtyReserved - line.qtyAllocated);
      bal.totalValueCents = Math.max(0, bal.totalValueCents - issueValue);
      bal.version += 1;
      line.qtyAllocated = line.qtyOrdered;

      draft.stockLedger.unshift({
        id: `sl-iss-${Date.now().toString(36)}-${line.itemId}`,
        orgId: so.orgId,
        warehouseId: so.warehouseId,
        itemId: line.itemId,
        sku: line.sku,
        movementType: "ISSUE",
        qtyDelta: -line.qtyOrdered,
        unitCostCents: bal.avgCostCents,
        valueDeltaCents: -issueValue,
        balanceQtyAfter: bal.qtyOnHand,
        balanceValueAfter: bal.totalValueCents,
        referenceType: "SALES_FULFILLMENT",
        referenceId: so.soNumber,
        createdBy: actor.user.id,
        createdAt: new Date().toISOString(),
      });
    }

    const je = buildAndValidateJournal(draft, {
      sourceType: "SALES_FULFILLMENT",
      sourceId: so.soNumber,
      description: `COGS recognition for ${so.soNumber}`,
      postedBy: actor.user.id,
      lines: [
        { accountId: "coa-5000", debitCents: totalCogsCents, creditCents: 0, memo: `COGS ${so.soNumber}` },
        { accountId: "coa-1400", debitCents: 0, creditCents: totalCogsCents, memo: `Inventory issue ${so.soNumber}` },
      ],
    });

    so.status = "FULFILLED";
    so.version += 1;
    appendAudit(draft, actor, "SALES_ORDER_FULFILLED", "sales", "SALES_ORDER", so.id, null, { so, jeId: je.id });
    return { salesOrder: so, journalEntry: je };
  });
}

export async function postManualJournal(
  actor: RequestActor,
  input: {
    periodId: string;
    description: string;
    sourceType: string;
    sourceId: string;
    lines: Array<{ accountId: string; debitCents: number; creditCents: number; memo: string }>;
  },
  idempotencyKey?: string | null
) {
  assertPermission(actor, "chart_of_accounts", "write");
  return runInTransaction((draft) =>
    runIdempotent(draft, "manual_journal", idempotencyKey, input, () => {
      const je = buildAndValidateJournal(draft, {
        ...input,
        postedBy: actor.user.id,
        idempotencyKey,
      });
      appendAudit(draft, actor, "JOURNAL_POSTED", "chart_of_accounts", "JOURNAL_ENTRY", je.id, null, je);
      return je;
    })
  );
}

/**
 * Capstone Challenge (Assessment 07 + Section 7):
 * Executes end-to-end Purchase-to-Pay workflow, or injects controlled failure mid-flight
 * and verifies ACID rollback / compensating reversal keeps inventory and ledger consistent.
 */
export async function executePurchaseToPayCapstone(
  actor: RequestActor,
  input: {
    vendorId: string;
    warehouseId: string;
    itemId: string;
    qty: number;
    simulateFailureAt: "NONE" | "GOODS_RECEIPT" | "INVOICE_MATCH" | "PAYMENT";
  }
) {
  assertPermission(actor, "procurement", "write");
  const steps: Array<{ step: string; status: "OK" | "FAILED" | "COMPENSATED"; detail: string }> = [];

  if (input.simulateFailureAt === "NONE") {
    return runInTransaction((draft) => {
      const vendor = draft.vendors.find((v) => v.id === input.vendorId);
      const item = draft.items.find((i) => i.id === input.itemId);
      const wh = draft.warehouses.find((w) => w.id === input.warehouseId);
      if (!vendor || !item || !wh) {
        throw new ErpError(404, "CAPSTONE_RESOURCE_MISSING", "Vendor, item, or warehouse not found");
      }
      const taxRule = draft.taxRules.find((t) => t.code === item.taxCode) || draft.taxRules[0];
      const sub = item.unitCostCents * input.qty;
      const tax = Math.round((sub * taxRule.rateBps) / 10000);
      const total = sub + tax;
      const poNumber = nextCode(draft, "po", "PO-2026");

      const po: PurchaseOrder = {
        id: `po-${draft.sequences.po}`,
        orgId: actor.user.orgId,
        branchId: actor.user.branchId,
        departmentId: actor.user.departmentId,
        warehouseId: wh.id,
        poNumber,
        vendorId: vendor.id,
        vendorName: vendor.name,
        status: "APPROVED",
        subtotalCents: sub,
        taxCents: tax,
        totalCents: total,
        currency: "USD",
        createdBy: actor.user.id,
        approvedBy: "usr-admin",
        approvedAt: new Date().toISOString(),
        version: 1,
        createdAt: new Date().toISOString(),
        lines: [
          {
            id: `pol-${draft.sequences.po}-1`,
            itemId: item.id,
            sku: item.sku,
            itemName: item.name,
            qtyOrdered: input.qty,
            qtyReceived: 0,
            unitCostCents: item.unitCostCents,
            taxBps: taxRule.rateBps,
            lineTotalCents: sub,
          },
        ],
      };
      draft.purchaseOrders.unshift(po);
      steps.push({ step: "1. Purchase Order & Approval", status: "OK", detail: `${poNumber} approved for $${(total / 100).toFixed(2)}` });

      const grnRes = receiveAgainstPoInDraft(draft, actor, { poId: po.id, warehouseId: wh.id });
      steps.push({
        step: "2. Goods Receipt & Stock Ledger",
        status: "OK",
        detail: `${grnRes.goodsReceipt.grnNumber} posted (+${input.qty} ${item.sku}) + ${grnRes.journalEntry.entryNumber}`,
      });

      const inv = createInvoiceInDraft(draft, actor, {
        direction: "AP",
        poId: po.id,
        grnId: grnRes.goodsReceipt.id,
      });
      steps.push({
        step: "3. 3-Way Match AP Invoice",
        status: "OK",
        detail: `${inv.invoiceNumber} matched (${inv.matchStatus})`,
      });

      const payRes = createPaymentInDraft(draft, actor, {
        invoiceId: inv.id,
        method: "ACH",
      });
      steps.push({
        step: "4. Payment Settlement & GL Clearing",
        status: "OK",
        detail: `${payRes.payment.paymentNumber} settled via ${payRes.journalEntry.entryNumber}`,
      });

      appendAudit(draft, actor, "CAPSTONE_P2P_COMPLETED", "procurement", "PURCHASE_ORDER", po.id, null, { steps });
      return {
        outcome: "COMMITTED",
        rolledBack: false,
        steps,
        poNumber,
        grnNumber: grnRes.goodsReceipt.grnNumber,
        invoiceNumber: inv.invoiceNumber,
        paymentNumber: payRes.payment.paymentNumber,
      };
    });
  }

  // Simulated mid-workflow failure -> proves atomic transaction rollback!
  try {
    await runInTransaction((draft) => {
      const vendor = draft.vendors.find((v) => v.id === input.vendorId);
      const item = draft.items.find((i) => i.id === input.itemId);
      if (!vendor || !item) throw new ErpError(404, "CAPSTONE_RESOURCE_MISSING", "Vendor or item missing");

      const poNumber = nextCode(draft, "po", "PO-2026");
      const sub = item.unitCostCents * input.qty;
      const tax = Math.round((sub * 1000) / 10000);
      const po: PurchaseOrder = {
        id: `po-${draft.sequences.po}`,
        orgId: actor.user.orgId,
        branchId: actor.user.branchId,
        departmentId: actor.user.departmentId,
        warehouseId: input.warehouseId,
        poNumber,
        vendorId: vendor.id,
        vendorName: vendor.name,
        status: "APPROVED",
        subtotalCents: sub,
        taxCents: tax,
        totalCents: sub + tax,
        currency: "USD",
        createdBy: actor.user.id,
        approvedBy: "usr-admin",
        approvedAt: new Date().toISOString(),
        version: 1,
        createdAt: new Date().toISOString(),
        lines: [
          {
            id: `pol-${draft.sequences.po}-1`,
            itemId: item.id,
            sku: item.sku,
            itemName: item.name,
            qtyOrdered: input.qty,
            qtyReceived: 0,
            unitCostCents: item.unitCostCents,
            taxBps: 1000,
            lineTotalCents: sub,
          },
        ],
      };
      draft.purchaseOrders.unshift(po);
      steps.push({ step: "1. Purchase Order & Approval", status: "OK", detail: `${poNumber} staged in transaction` });

      if (input.simulateFailureAt === "GOODS_RECEIPT") {
        throw new ErpError(500, "SIMULATED_GRN_FAILURE", "Simulated warehouse scanner timeout during Goods Receipt");
      }

      const grnRes = receiveAgainstPoInDraft(draft, actor, { poId: po.id, warehouseId: input.warehouseId });
      steps.push({ step: "2. Goods Receipt & Stock Ledger", status: "OK", detail: `${grnRes.goodsReceipt.grnNumber} staged` });

      if (input.simulateFailureAt === "INVOICE_MATCH") {
        throw new ErpError(422, "SIMULATED_INVOICE_MISMATCH", "Simulated 3-way match price variance failure");
      }

      const inv = createInvoiceInDraft(draft, actor, {
        direction: "AP",
        poId: po.id,
        grnId: grnRes.goodsReceipt.id,
      });
      steps.push({ step: "3. 3-Way Match AP Invoice", status: "OK", detail: `${inv.invoiceNumber} staged` });

      if (input.simulateFailureAt === "PAYMENT") {
        throw new ErpError(502, "SIMULATED_BANK_GATEWAY_DOWN", "Simulated payment gateway failure after invoice posting");
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Simulated workflow error";
    steps.push({ step: `Failure at ${input.simulateFailureAt}`, status: "FAILED", detail: msg });
    steps.push({
      step: "ACID Transaction Rollback",
      status: "COMPENSATED",
      detail: "All staged PO, stock balance, stock ledger, invoice, and GL journal mutations rolled back atomically.",
    });
    await runInTransaction((draft) => {
      appendAudit(draft, actor, "CAPSTONE_P2P_ROLLED_BACK", "procurement", "WORKFLOW", input.simulateFailureAt, null, {
        error: msg,
        steps,
      });
    });
    return {
      outcome: "ROLLED_BACK_SAFELY",
      rolledBack: true,
      steps,
      error: msg,
    };
  }
  return { outcome: "ROLLED_BACK_SAFELY", rolledBack: true, steps };
}

export async function dispatchIntegration(
  actor: RequestActor,
  input: { channel: IntegrationEvent["channel"]; simulateTransientFailure: boolean; payload: Record<string, unknown> },
  idempotencyKey?: string | null
) {
  assertPermission(actor, "integrations", "write");
  return runInTransaction((draft) =>
    runIdempotent(draft, "dispatch_integration", idempotencyKey, input, () => {
      draft.sequences.intg += 1;
      const evt: IntegrationEvent = {
        id: `intg-${draft.sequences.intg}`,
        channel: input.channel,
        status: input.simulateTransientFailure ? "RETRYING" : "DELIVERED",
        attempts: 1,
        payload:
          input.channel === "ACCOUNTING_EXPORT"
            ? {
                ...input.payload,
                exportedJournals: draft.journalEntries.length,
                format: "CSV_GL_BATCH",
              }
            : input.payload,
        lastError: input.simulateTransientFailure ? "Simulated upstream HTTP 503 timeout; queued for retry" : null,
        idempotencyKey: idempotencyKey || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      draft.integrationEvents.unshift(evt);
      appendAudit(draft, actor, "INTEGRATION_DISPATCHED", "integrations", "INTEGRATION_EVENT", evt.id, null, evt);
      return evt;
    })
  );
}

export async function retryIntegrationEvent(actor: RequestActor, eventId: string) {
  assertPermission(actor, "integrations", "write");
  return runInTransaction((draft) => {
    const evt = draft.integrationEvents.find((e) => e.id === eventId);
    if (!evt) throw new ErpError(404, "INTEGRATION_EVENT_NOT_FOUND", "Integration event not found");
    evt.attempts += 1;
    evt.status = evt.attempts > 4 ? "DEAD_LETTER" : "DELIVERED";
    evt.lastError = evt.status === "DELIVERED" ? null : "Max retries exceeded";
    evt.updatedAt = new Date().toISOString();
    appendAudit(draft, actor, "INTEGRATION_RETRIED", "integrations", "INTEGRATION_EVENT", evt.id, null, evt);
    return evt;
  });
}

export function computeAnalyticsAndReports(state: ErpDatabaseState) {
  const accountTotals: Record<string, { accountId: string; code: string; name: string; type: string; debitCents: number; creditCents: number; netCents: number }> = {};
  for (const acc of state.chartOfAccounts) {
    accountTotals[acc.id] = {
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      type: acc.accountType,
      debitCents: 0,
      creditCents: 0,
      netCents: 0,
    };
  }

  let totalDebitsCents = 0;
  let totalCreditsCents = 0;
  for (const je of state.journalEntries) {
    if (je.status === "DRAFT") continue;
    for (const line of je.lines) {
      totalDebitsCents += line.debitCents;
      totalCreditsCents += line.creditCents;
      if (accountTotals[line.accountId]) {
        accountTotals[line.accountId].debitCents += line.debitCents;
        accountTotals[line.accountId].creditCents += line.creditCents;
        accountTotals[line.accountId].netCents =
          accountTotals[line.accountId].debitCents - accountTotals[line.accountId].creditCents;
      }
    }
  }

  const trialBalance = Object.values(accountTotals).sort((a, b) => a.code.localeCompare(b.code));
  const revenueCents = trialBalance
    .filter((a) => a.type === "REVENUE")
    .reduce((sum, a) => sum + (a.creditCents - a.debitCents), 0);
  const expenseCents = trialBalance
    .filter((a) => a.type === "EXPENSE")
    .reduce((sum, a) => sum + (a.debitCents - a.creditCents), 0);
  const cashCents = trialBalance.find((a) => a.code === "1000")?.netCents ?? 0;
  const inventoryValueCents = state.stockBalances.reduce((sum, s) => sum + s.totalValueCents, 0);
  const lowStockAlerts = state.stockBalances.filter((s) => s.qtyOnHand - s.qtyReserved <= s.reorderPoint);

  const totalProcurementSpendCents = state.purchaseOrders
    .filter((p) => p.status !== "CANCELLED" && p.status !== "ROLLED_BACK")
    .reduce((sum, p) => sum + p.totalCents, 0);
  const totalSalesRevenueOrdersCents = state.salesOrders
    .filter((s) => s.status !== "CANCELLED")
    .reduce((sum, s) => sum + s.totalCents, 0);

  const apOutstandingCents = state.invoices
    .filter((i) => i.direction === "AP" && i.status !== "VOIDED")
    .reduce((sum, i) => sum + (i.totalCents - i.paidCents), 0);
  const arOutstandingCents = state.invoices
    .filter((i) => i.direction === "AR" && i.status !== "VOIDED")
    .reduce((sum, i) => sum + (i.totalCents - i.paidCents), 0);

  const vendorSpend = state.vendors.map((v) => ({
    vendorId: v.id,
    vendorName: v.name,
    poCount: state.purchaseOrders.filter((p) => p.vendorId === v.id).length,
    spendCents: state.purchaseOrders
      .filter((p) => p.vendorId === v.id && p.status !== "CANCELLED" && p.status !== "ROLLED_BACK")
      .reduce((s, p) => s + p.totalCents, 0),
  }));

  return {
    generatedAt: new Date().toISOString(),
    kpis: {
      cashCents,
      inventoryValueCents,
      totalProcurementSpendCents,
      totalSalesRevenueOrdersCents,
      revenueCents,
      expenseCents,
      netIncomeCents: revenueCents - expenseCents,
      apOutstandingCents,
      arOutstandingCents,
      pendingApprovalsCount: state.approvals.filter((a) => a.status === "PENDING").length,
      lowStockCount: lowStockAlerts.length,
    },
    trialBalance: {
      isBalanced: totalDebitsCents === totalCreditsCents,
      totalDebitsCents,
      totalCreditsCents,
      imbalanceCents: totalDebitsCents - totalCreditsCents,
      accounts: trialBalance,
    },
    lowStockAlerts,
    vendorSpend,
  };
}

export function runIntegrityDiagnostics(state: ErpDatabaseState) {
  const issues: Array<{ code: string; severity: "CRITICAL" | "HIGH" | "MEDIUM"; entityId: string; detail: string }> = [];

  // 1. Check Journal Balance
  for (const je of state.journalEntries) {
    const debits = je.lines.reduce((s, l) => s + l.debitCents, 0);
    const credits = je.lines.reduce((s, l) => s + l.creditCents, 0);
    if (debits !== credits) {
      issues.push({
        code: "LEDGER_IMBALANCE",
        severity: "CRITICAL",
        entityId: je.id,
        detail: `${je.entryNumber} is unbalanced: debits=${debits}, credits=${credits}`,
      });
    }
  }

  // 2. Check Duplicate Active AP Invoices for same PO
  const apByPo = new Map<string, Invoice[]>();
  for (const inv of state.invoices) {
    if (inv.direction === "AP" && inv.poId && inv.status !== "VOIDED") {
      const list = apByPo.get(inv.poId) || [];
      list.push(inv);
      apByPo.set(inv.poId, list);
    }
  }
  for (const [poId, list] of apByPo.entries()) {
    if (list.length > 1) {
      issues.push({
        code: "DUPLICATE_INVOICE",
        severity: "HIGH",
        entityId: list[0].id,
        detail: `PO ${poId} has ${list.length} active AP invoices (${list.map((i) => i.invoiceNumber).join(", ")})`,
      });
    }
  }

  // 3. Check Stock Balance vs Stock Ledger sum
  for (const bal of state.stockBalances) {
    const ledgerEntries = state.stockLedger.filter(
      (l) => l.warehouseId === bal.warehouseId && l.itemId === bal.itemId
    );
    const ledgerQty = ledgerEntries.reduce((s, l) => s + l.qtyDelta, 0);
    const ledgerVal = ledgerEntries.reduce((s, l) => s + l.valueDeltaCents, 0);
    if (ledgerEntries.length > 0 && (ledgerQty !== bal.qtyOnHand || ledgerVal !== bal.totalValueCents)) {
      issues.push({
        code: "STOCK_VALUATION_DRIFT",
        severity: "HIGH",
        entityId: bal.id,
        detail: `${bal.sku} balance (${bal.qtyOnHand} / $${(bal.totalValueCents / 100).toFixed(2)}) drifts from ledger (${ledgerQty} / $${(ledgerVal / 100).toFixed(2)})`,
      });
    }
  }

  // 4. Check Partial Workflow (GRN posted on CANCELLED PO or Invoice missing GRN)
  for (const grn of state.goodsReceipts) {
    const po = state.purchaseOrders.find((p) => p.id === grn.poId);
    if (po && po.status === "CANCELLED" && grn.status === "POSTED") {
      issues.push({
        code: "PARTIAL_WORKFLOW",
        severity: "HIGH",
        entityId: grn.id,
        detail: `${grn.grnNumber} remains POSTED while parent ${po.poNumber} is CANCELLED`,
      });
    }
  }

  // 5. Cross-Module Mismatch (AP Invoice paid while PO still PENDING_APPROVAL)
  for (const inv of state.invoices) {
    if (inv.poId && inv.status === "PAID") {
      const po = state.purchaseOrders.find((p) => p.id === inv.poId);
      if (po && po.status === "PENDING_APPROVAL") {
        issues.push({
          code: "CROSS_MODULE_MISMATCH",
          severity: "CRITICAL",
          entityId: inv.id,
          detail: `${inv.invoiceNumber} is PAID while ${po.poNumber} is still PENDING_APPROVAL`,
        });
      }
    }
  }

  return {
    healthy: issues.length === 0,
    issueCount: issues.length,
    issues,
  };
}

export async function injectIncidentScenario(actor: RequestActor, scenario: IncidentScenario) {
  assertPermission(actor, "incidents", "write");
  return runInTransaction((draft) => {
    draft.sequences.inc += 1;
    const id = `inc-${draft.sequences.inc}`;
    let summary = "";

    if (scenario === "LEDGER_IMBALANCE") {
      const jeNumber = nextCode(draft, "je", "JE-2026-INC");
      draft.journalEntries.unshift({
        id: `je-inc-${draft.sequences.inc}`,
        orgId: "org-1",
        periodId: "fp-2026-12",
        entryNumber: jeNumber,
        sourceType: "INCIDENT_SIMULATION",
        sourceId: id,
        description: "Simulated corrupted batch post missing credit leg",
        status: "POSTED",
        postedBy: actor.user.id,
        postedAt: new Date().toISOString(),
        lines: [
          {
            id: `jl-inc-${draft.sequences.inc}`,
            accountId: "coa-6100",
            accountCode: "6100",
            accountName: "Procurement & Freight Expense",
            debitCents: 25000,
            creditCents: 0,
            memo: "Corrupted unbalanced line",
          },
        ],
      });
      summary = `Injected unbalanced journal ${jeNumber} (+$250.00 DR without CR)`;
    } else if (scenario === "DUPLICATE_INVOICE") {
      const po = draft.purchaseOrders[0];
      const dupNum = nextCode(draft, "inv", "INV-DUP-2026");
      draft.invoices.unshift({
        id: `inv-inc-${draft.sequences.inc}`,
        orgId: "org-1",
        invoiceNumber: dupNum,
        direction: "AP",
        vendorId: po.vendorId,
        customerId: null,
        counterpartyName: po.vendorName,
        poId: po.id,
        grnId: null,
        soId: null,
        status: "POSTED",
        matchStatus: "UNMATCHED",
        subtotalCents: 100000,
        taxCents: 10000,
        totalCents: 110000,
        paidCents: 0,
        dueDate: "2027-01-15",
        version: 1,
        createdAt: new Date().toISOString(),
      });
      summary = `Injected duplicate AP invoice ${dupNum} bypassing idempotency on ${po.poNumber}`;
    } else if (scenario === "STOCK_VALUATION_DRIFT") {
      const bal = draft.stockBalances[0];
      bal.totalValueCents += 175000;
      bal.avgCostCents = Math.round(bal.totalValueCents / Math.max(1, bal.qtyOnHand));
      summary = `Injected valuation drift (+$1,750.00) on ${bal.sku} without stock ledger row`;
    } else if (scenario === "PARTIAL_WORKFLOW") {
      const poNum = nextCode(draft, "po", "PO-2026-INC");
      const grnNum = nextCode(draft, "grn", "GRN-2026-INC");
      const poId = `po-inc-${draft.sequences.inc}`;
      draft.purchaseOrders.unshift({
        id: poId,
        orgId: "org-1",
        branchId: "br-nyc",
        departmentId: "dept-proc",
        warehouseId: "wh-east",
        poNumber: poNum,
        vendorId: "vnd-1",
        vendorName: "Apex Industrial Components Ltd",
        status: "CANCELLED",
        subtotalCents: 45000,
        taxCents: 4500,
        totalCents: 49500,
        currency: "USD",
        createdBy: actor.user.id,
        version: 1,
        createdAt: new Date().toISOString(),
        lines: [],
      });
      draft.goodsReceipts.unshift({
        id: `grn-inc-${draft.sequences.inc}`,
        orgId: "org-1",
        warehouseId: "wh-east",
        grnNumber: grnNum,
        poId,
        poNumber: poNum,
        status: "POSTED",
        receivedBy: actor.user.id,
        receivedAt: new Date().toISOString(),
        lines: [],
      });
      summary = `Injected orphaned ${grnNum} POSTED against CANCELLED ${poNum}`;
    } else {
      const poNum = nextCode(draft, "po", "PO-2026-INC");
      const poId = `po-cm-${draft.sequences.inc}`;
      const invNum = nextCode(draft, "inv", "INV-CM-2026");
      draft.purchaseOrders.unshift({
        id: poId,
        orgId: "org-1",
        branchId: "br-nyc",
        departmentId: "dept-proc",
        warehouseId: "wh-east",
        poNumber: poNum,
        vendorId: "vnd-2",
        vendorName: "Nova Semiconductor Supply",
        status: "PENDING_APPROVAL",
        subtotalCents: 50000,
        taxCents: 5000,
        totalCents: 55000,
        currency: "USD",
        createdBy: actor.user.id,
        version: 1,
        createdAt: new Date().toISOString(),
        lines: [],
      });
      draft.invoices.unshift({
        id: `inv-cm-${draft.sequences.inc}`,
        orgId: "org-1",
        invoiceNumber: invNum,
        direction: "AP",
        vendorId: "vnd-2",
        customerId: null,
        counterpartyName: "Nova Semiconductor Supply",
        poId,
        grnId: null,
        soId: null,
        status: "PAID",
        matchStatus: "UNMATCHED",
        subtotalCents: 50000,
        taxCents: 5000,
        totalCents: 55000,
        paidCents: 55000,
        dueDate: "2027-01-15",
        version: 1,
        createdAt: new Date().toISOString(),
      });
      summary = `Injected cross-module mismatch: ${invNum} PAID while ${poNum} is PENDING_APPROVAL`;
    }

    const run: IncidentRun = {
      id,
      scenario,
      status: "INJECTED",
      diagnosisSummary: summary,
      compensationActions: [],
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    draft.incidentRuns.unshift(run);
    appendAudit(draft, actor, "INCIDENT_INJECTED", "incidents", "INCIDENT", id, null, run);
    return { incident: run, diagnostics: runIntegrityDiagnostics(draft) };
  });
}

export async function recoverIncidents(actor: RequestActor) {
  assertPermission(actor, "incidents", "write");
  return runInTransaction((draft) => {
    const actions: string[] = [];

    // 1. Fix unbalanced journals by adding compensating balancing reversal
    for (const je of draft.journalEntries) {
      if (je.status === "REVERSED") continue;
      const debits = je.lines.reduce((s, l) => s + l.debitCents, 0);
      const credits = je.lines.reduce((s, l) => s + l.creditCents, 0);
      if (debits !== credits) {
        const diff = debits - credits;
        je.lines.push({
          id: `${je.id}-fix`,
          accountId: "coa-6100",
          accountCode: "6100",
          accountName: "Procurement & Freight Expense",
          debitCents: diff < 0 ? Math.abs(diff) : 0,
          creditCents: diff > 0 ? diff : 0,
          memo: "Automated incident balancing offset",
        });
        je.status = "REVERSED";
        actions.push(`Balanced & reversed corrupted journal ${je.entryNumber} (offset ${Math.abs(diff)} cents)`);
      }
    }

    // 2. Void duplicate un-matched AP invoices
    const seenPo = new Set<string>();
    for (const inv of [...draft.invoices].reverse()) {
      if (inv.direction === "AP" && inv.poId && inv.status !== "VOIDED") {
        if (seenPo.has(inv.poId)) {
          inv.status = "VOIDED";
          actions.push(`Voided duplicate AP invoice ${inv.invoiceNumber} on PO ${inv.poId}`);
        } else {
          seenPo.add(inv.poId);
        }
      }
    }

    // 3. Reconcile stock balances from immutable stock ledger
    for (const bal of draft.stockBalances) {
      const ledgerEntries = draft.stockLedger.filter(
        (l) => l.warehouseId === bal.warehouseId && l.itemId === bal.itemId
      );
      if (ledgerEntries.length === 0) continue;
      const ledgerQty = ledgerEntries.reduce((s, l) => s + l.qtyDelta, 0);
      const ledgerVal = ledgerEntries.reduce((s, l) => s + l.valueDeltaCents, 0);
      if (ledgerQty !== bal.qtyOnHand || ledgerVal !== bal.totalValueCents) {
        bal.qtyOnHand = ledgerQty;
        bal.totalValueCents = ledgerVal;
        bal.avgCostCents = ledgerQty > 0 ? Math.round(ledgerVal / ledgerQty) : 0;
        bal.version += 1;
        actions.push(`Recalculated ${bal.sku} valuation from stock ledger -> ${ledgerQty} units / $${(ledgerVal / 100).toFixed(2)}`);
      }
    }

    // 4. Reverse orphaned GRNs on CANCELLED POs
    for (const grn of draft.goodsReceipts) {
      const po = draft.purchaseOrders.find((p) => p.id === grn.poId);
      if (po && po.status === "CANCELLED" && grn.status === "POSTED") {
        grn.status = "REVERSED";
        actions.push(`Reversed orphaned ${grn.grnNumber} attached to cancelled ${po.poNumber}`);
      }
    }

    // 5. Fix cross-module mismatch (void unauthorized paid invoice / flag escalation)
    for (const inv of draft.invoices) {
      if (inv.poId && inv.status === "PAID") {
        const po = draft.purchaseOrders.find((p) => p.id === inv.poId);
        if (po && po.status === "PENDING_APPROVAL") {
          inv.status = "VOIDED";
          inv.matchStatus = "VARIANCE_HOLD";
          actions.push(`Quarantined & voided ${inv.invoiceNumber} settled before ${po.poNumber} approval`);
        }
      }
    }

    for (const run of draft.incidentRuns) {
      if (run.status !== "RECOVERED") {
        run.status = "RECOVERED";
        run.compensationActions = actions;
        run.resolvedAt = new Date().toISOString();
      }
    }

    appendAudit(draft, actor, "INCIDENTS_RECOVERED", "incidents", "SYSTEM", "integrity-scan", null, { actions });
    return {
      actionsApplied: actions,
      diagnostics: runIntegrityDiagnostics(draft),
    };
  });
}

export function sanitizeStateForUser(state: ErpDatabaseState, user: SafeUser) {
  return {
    currentUser: user,
    organizations: state.organizations,
    branches: state.branches,
    departments: state.departments,
    warehouses: state.warehouses,
    users: state.users.map(toSafeUser),
    financialPeriods: state.financialPeriods,
    chartOfAccounts: state.chartOfAccounts,
    taxRules: state.taxRules,
    journalEntries: state.journalEntries,
    vendors: state.vendors,
    customers: state.customers,
    items: state.items,
    purchaseOrders: state.purchaseOrders,
    goodsReceipts: state.goodsReceipts,
    stockBalances: state.stockBalances,
    stockLedger: state.stockLedger,
    salesOrders: state.salesOrders,
    invoices: state.invoices,
    payments: state.payments,
    approvals: state.approvals,
    auditLogs: state.auditLogs,
    integrationEvents: state.integrationEvents,
    incidentRuns: state.incidentRuns,
    analytics: computeAnalyticsAndReports(state),
    diagnostics: runIntegrityDiagnostics(state),
  };
}
