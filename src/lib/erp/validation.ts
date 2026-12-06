import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

export const createVendorSchema = z.object({
  code: z.string().min(2).max(32),
  name: z.string().min(2).max(160),
  taxId: z.string().min(3).max(64),
  email: z.string().email(),
  paymentTermsDays: z.number().int().min(0).max(180).default(30),
  rating: z.number().min(1).max(5).default(4.5),
});

export const createAccountSchema = z.object({
  code: z.string().min(2).max(24),
  name: z.string().min(2).max(160),
  accountType: z.enum(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"]),
  normalBalance: z.enum(["DEBIT", "CREDIT"]),
});

export const createPurchaseOrderSchema = z.object({
  vendorId: z.string().min(1),
  warehouseId: z.string().min(1).default("wh-east"),
  departmentId: z.string().min(1).optional(),
  submitForApproval: z.boolean().default(true),
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1),
        qtyOrdered: z.number().int().positive(),
        unitCostCents: z.number().int().nonnegative().optional(),
      })
    )
    .min(1),
});

export const decideApprovalSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  note: z.string().max(400).default(""),
});

export const createGoodsReceiptSchema = z.object({
  poId: z.string().min(1),
  warehouseId: z.string().min(1).optional(),
  lines: z
    .array(
      z.object({
        poLineId: z.string().min(1),
        qtyReceived: z.number().int().positive(),
      })
    )
    .optional(),
});

export const createInvoiceSchema = z.object({
  direction: z.enum(["AP", "AR"]),
  poId: z.string().optional(),
  grnId: z.string().optional(),
  soId: z.string().optional(),
  invoiceNumber: z.string().min(3).max(40).optional(),
  billedSubtotalCents: z.number().int().nonnegative().optional(),
  billedTaxCents: z.number().int().nonnegative().optional(),
  dueDays: z.number().int().min(0).max(180).default(30),
});

export const createPaymentSchema = z.object({
  invoiceId: z.string().min(1),
  amountCents: z.number().int().positive().optional(),
  method: z.enum(["BANK_WIRE", "ACH", "CORPORATE_CARD"]).default("ACH"),
  referenceCode: z.string().min(3).max(80).optional(),
});

export const createSalesOrderSchema = z.object({
  customerId: z.string().min(1),
  warehouseId: z.string().min(1).default("wh-east"),
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1),
        qtyOrdered: z.number().int().positive(),
      })
    )
    .min(1),
});

export const createJournalEntrySchema = z.object({
  periodId: z.string().min(1).default("fp-2026-12"),
  description: z.string().min(3).max(240),
  sourceType: z.string().min(2).max(40).default("MANUAL"),
  sourceId: z.string().min(1).default("manual-entry"),
  lines: z
    .array(
      z.object({
        accountId: z.string().min(1),
        debitCents: z.number().int().nonnegative(),
        creditCents: z.number().int().nonnegative(),
        memo: z.string().max(240).default(""),
      })
    )
    .min(2),
});

export const p2pWorkflowSchema = z.object({
  vendorId: z.string().min(1),
  warehouseId: z.string().min(1).default("wh-east"),
  itemId: z.string().min(1),
  qty: z.number().int().positive().max(500),
  simulateFailureAt: z
    .enum(["NONE", "GOODS_RECEIPT", "INVOICE_MATCH", "PAYMENT"])
    .default("NONE"),
});

export const integrationDispatchSchema = z.object({
  channel: z.enum(["EMAIL", "DOCUMENT_STORAGE", "VENDOR_API", "ACCOUNTING_EXPORT"]),
  simulateTransientFailure: z.boolean().default(false),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export const incidentInjectSchema = z.object({
  scenario: z.enum([
    "LEDGER_IMBALANCE",
    "DUPLICATE_INVOICE",
    "STOCK_VALUATION_DRIFT",
    "PARTIAL_WORKFLOW",
    "CROSS_MODULE_MISMATCH",
  ]),
});
