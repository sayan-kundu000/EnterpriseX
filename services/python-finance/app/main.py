"""
EnterpriseX Python Finance Processing & Consolidated Analytics Service (Assessments 05 & 06)
Provides deterministic journal validation, integer-cent tax computation, sub-ledger
reconciliation, deterministic financial exports, and consolidated operational KPIs.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import time
from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, field_validator


app = FastAPI(
    title="EnterpriseX Finance & Analytics Service",
    version="1.0.0",
    description="Bounded Python/FastAPI service for journal validation, tax engine, reconciliation, and consolidated reporting.",
)


class JournalLineIn(BaseModel):
    accountId: str
    accountCode: str = ""
    accountName: str = ""
    debitCents: int = Field(ge=0)
    creditCents: int = Field(ge=0)
    memo: str = ""

    @field_validator("creditCents")
    @classmethod
    def check_single_side(cls, v: int, info):
        debit = info.data.get("debitCents", 0)
        if debit > 0 and v > 0:
            raise ValueError("A journal line cannot carry both positive debit and credit")
        if debit == 0 and v == 0:
            raise ValueError("A journal line must carry a non-zero debit or credit")
        return v


class JournalEntryIn(BaseModel):
    id: str
    entryNumber: str
    periodId: str = "fp-2026-12"
    status: Literal["DRAFT", "POSTED", "REVERSED"] = "POSTED"
    lines: list[JournalLineIn] = Field(min_length=2)


class TaxLineRequest(BaseModel):
    sku: str
    quantity: int = Field(gt=0)
    unitPriceCents: int = Field(ge=0)
    taxRateBps: int = Field(ge=0, le=5000)


class TaxCalculationRequest(BaseModel):
    currency: str = "USD"
    region: str = "US-EAST"
    lines: list[TaxLineRequest] = Field(min_length=1)


class ReconciliationRequest(BaseModel):
    journalEntries: list[JournalEntryIn] = Field(default_factory=list)
    stockBalances: list[dict] = Field(default_factory=list)
    stockLedger: list[dict] = Field(default_factory=list)
    invoices: list[dict] = Field(default_factory=list)
    payments: list[dict] = Field(default_factory=list)


class ConsolidatedAnalyticsRequest(BaseModel):
    journalEntries: list[dict] = Field(default_factory=list)
    purchaseOrders: list[dict] = Field(default_factory=list)
    salesOrders: list[dict] = Field(default_factory=list)
    stockBalances: list[dict] = Field(default_factory=list)
    invoices: list[dict] = Field(default_factory=list)


@app.get("/health")
def health():
    return {"status": "ok", "service": "enterprisex-python-finance", "version": "1.0.0"}


@app.get("/ready")
def ready():
    return {"ready": True}


@app.post("/api/v1/finance/validate-journals")
def validate_journals(entries: list[JournalEntryIn]):
    started = time.perf_counter()
    results = []
    unbalanced_ids = []
    seen_numbers = set()
    duplicate_numbers = []

    for entry in entries:
        if entry.entryNumber in seen_numbers:
            duplicate_numbers.append(entry.entryNumber)
        seen_numbers.add(entry.entryNumber)

        total_debit = sum(l.debitCents for l in entry.lines)
        total_credit = sum(l.creditCents for l in entry.lines)
        balanced = total_debit == total_credit and total_debit > 0
        if not balanced:
            unbalanced_ids.append(entry.entryNumber)
        results.append(
            {
                "entryNumber": entry.entryNumber,
                "totalDebitCents": total_debit,
                "totalCreditCents": total_credit,
                "balanced": balanced,
            }
        )

    elapsed_ms = round((time.perf_counter() - started) * 1000, 3)
    return {
        "valid": len(unbalanced_ids) == 0 and len(duplicate_numbers) == 0,
        "entryCount": len(entries),
        "unbalancedEntries": unbalanced_ids,
        "duplicateNumbers": duplicate_numbers,
        "details": results,
        "processingTimeMs": elapsed_ms,
    }


@app.post("/api/v1/finance/calculate-tax")
def calculate_tax(req: TaxCalculationRequest):
    computed_lines = []
    subtotal = 0
    total_tax = 0
    for line in req.lines:
        line_sub = line.quantity * line.unitPriceCents
        line_tax = round((line_sub * line.taxRateBps) / 10000)
        subtotal += line_sub
        total_tax += line_tax
        computed_lines.append(
            {
                "sku": line.sku,
                "subtotalCents": line_sub,
                "taxRateBps": line.taxRateBps,
                "taxCents": line_tax,
                "totalCents": line_sub + line_tax,
            }
        )

    return {
        "currency": req.currency,
        "region": req.region,
        "subtotalCents": subtotal,
        "taxCents": total_tax,
        "grandTotalCents": subtotal + total_tax,
        "lines": computed_lines,
    }


@app.post("/api/v1/finance/reconcile")
def reconcile_subledgers(req: ReconciliationRequest):
    discrepancies = []

    # 1. Trial balance parity
    gl_debits = sum(l.debitCents for je in req.journalEntries if je.status != "DRAFT" for l in je.lines)
    gl_credits = sum(l.creditCents for je in req.journalEntries if je.status != "DRAFT" for l in je.lines)
    if gl_debits != gl_credits:
        discrepancies.append(
            {
                "domain": "GENERAL_LEDGER",
                "code": "GL_TRIAL_IMBALANCE",
                "detail": f"Debits ({gl_debits}) != Credits ({gl_credits})",
            }
        )

    # 2. Stock balance vs stock ledger parity
    for bal in req.stockBalances:
        wh = bal.get("warehouseId")
        item = bal.get("itemId")
        matching = [l for l in req.stockLedger if l.get("warehouseId") == wh and l.get("itemId") == item]
        if matching:
            l_qty = sum(int(l.get("qtyDelta", 0)) for l in matching)
            l_val = sum(int(l.get("valueDeltaCents", 0)) for l in matching)
            if l_qty != int(bal.get("qtyOnHand", 0)) or l_val != int(bal.get("totalValueCents", 0)):
                discrepancies.append(
                    {
                        "domain": "INVENTORY",
                        "code": "STOCK_LEDGER_DRIFT",
                        "detail": f"SKU {bal.get('sku')} balance={bal.get('qtyOnHand')} ledger={l_qty}",
                    }
                )

    # 3. Payment totals vs Invoice paidCents
    paid_by_invoice: dict[str, int] = {}
    for p in req.payments:
        if p.get("status") == "COMPLETED":
            inv_id = str(p.get("invoiceId"))
            paid_by_invoice[inv_id] = paid_by_invoice.get(inv_id, 0) + int(p.get("amountCents", 0))
    for inv in req.invoices:
        inv_id = str(inv.get("id"))
        recorded_paid = int(inv.get("paidCents", 0))
        summed_paid = paid_by_invoice.get(inv_id, 0)
        if recorded_paid != summed_paid:
            discrepancies.append(
                {
                    "domain": "PAYMENTS",
                    "code": "INVOICE_PAYMENT_MISMATCH",
                    "detail": f"Invoice {inv.get('invoiceNumber')} paidCents={recorded_paid} vs payments={summed_paid}",
                }
            )

    return {
        "reconciled": len(discrepancies) == 0,
        "discrepancyCount": len(discrepancies),
        "discrepancies": discrepancies,
        "glDebitsCents": gl_debits,
        "glCreditsCents": gl_credits,
    }


@app.post("/api/v1/finance/export")
def export_deterministic_ledger(entries: list[JournalEntryIn]):
    # Sort deterministically by entryNumber then accountCode for reproducible checksums
    sorted_entries = sorted(entries, key=lambda e: e.entryNumber)
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(["entryNumber", "periodId", "status", "accountCode", "accountName", "debitCents", "creditCents", "memo"])
    for je in sorted_entries:
        for line in sorted(je.lines, key=lambda l: (l.accountCode, l.accountId, l.debitCents)):
            writer.writerow([je.entryNumber, je.periodId, je.status, line.accountCode, line.accountName, line.debitCents, line.creditCents, line.memo])
    csv_text = buf.getvalue()
    sha256 = hashlib.sha256(csv_text.encode("utf-8")).hexdigest()
    return {
        "format": "csv",
        "rowCount": sum(len(e.lines) for e in sorted_entries),
        "sha256": sha256,
        "content": csv_text,
    }


@app.post("/api/v1/analytics/consolidated")
def consolidated_analytics(req: ConsolidatedAnalyticsRequest):
    started = time.perf_counter()
    if req.purchaseOrders is None:
        raise HTTPException(status_code=400, detail="purchaseOrders missing")

    total_po_spend = sum(
        int(p.get("totalCents", 0))
        for p in req.purchaseOrders
        if p.get("status") not in ("CANCELLED", "ROLLED_BACK")
    )
    total_sales = sum(
        int(s.get("totalCents", 0))
        for s in req.salesOrders
        if s.get("status") != "CANCELLED"
    )
    total_inventory_val = sum(int(b.get("totalValueCents", 0)) for b in req.stockBalances)
    total_units_on_hand = sum(int(b.get("qtyOnHand", 0)) for b in req.stockBalances)

    ap_open = sum(
        int(i.get("totalCents", 0)) - int(i.get("paidCents", 0))
        for i in req.invoices
        if i.get("direction") == "AP" and i.get("status") != "VOIDED"
    )
    ar_open = sum(
        int(i.get("totalCents", 0)) - int(i.get("paidCents", 0))
        for i in req.invoices
        if i.get("direction") == "AR" and i.get("status") != "VOIDED"
    )

    gl_debits = 0
    gl_credits = 0
    for je in req.journalEntries:
        if je.get("status") == "DRAFT":
            continue
        for line in je.get("lines", []):
            gl_debits += int(line.get("debitCents", 0))
            gl_credits += int(line.get("creditCents", 0))

    summary_payload = {
        "finance": {
            "glDebitsCents": gl_debits,
            "glCreditsCents": gl_credits,
            "trialBalanceHealthy": gl_debits == gl_credits,
            "apOutstandingCents": ap_open,
            "arOutstandingCents": ar_open,
        },
        "procurement": {
            "activePurchaseOrders": len(req.purchaseOrders),
            "totalCommittedSpendCents": total_po_spend,
        },
        "inventory": {
            "totalUnitsOnHand": total_units_on_hand,
            "totalInventoryValueCents": total_inventory_val,
        },
        "sales": {
            "activeSalesOrders": len(req.salesOrders),
            "totalOrderBookCents": total_sales,
        },
    }
    digest = hashlib.sha256(json.dumps(summary_payload, sort_keys=True).encode("utf-8")).hexdigest()
    elapsed_ms = round((time.perf_counter() - started) * 1000, 3)

    return {
        "service": "enterprisex-python-finance",
        "deterministicHash": digest,
        "queryDurationMs": elapsed_ms,
        **summary_payload,
    }
