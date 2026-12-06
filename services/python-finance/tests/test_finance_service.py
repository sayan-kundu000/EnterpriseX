import time
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_readiness():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
    assert client.get("/ready").json()["ready"] is True


def test_journal_validation_success_and_unbalanced_failure():
    ok_res = client.post(
        "/api/v1/finance/validate-journals",
        json=[
            {
                "id": "je-1",
                "entryNumber": "JE-001",
                "periodId": "fp-2026-12",
                "status": "POSTED",
                "lines": [
                    {"accountId": "coa-1400", "accountCode": "1400", "debitCents": 10000, "creditCents": 0},
                    {"accountId": "coa-2100", "accountCode": "2100", "debitCents": 0, "creditCents": 10000},
                ],
            }
        ],
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["valid"] is True

    bad_res = client.post(
        "/api/v1/finance/validate-journals",
        json=[
            {
                "id": "je-2",
                "entryNumber": "JE-002",
                "periodId": "fp-2026-12",
                "status": "POSTED",
                "lines": [
                    {"accountId": "coa-1400", "accountCode": "1400", "debitCents": 10000, "creditCents": 0},
                    {"accountId": "coa-2100", "accountCode": "2100", "debitCents": 0, "creditCents": 9000},
                ],
            }
        ],
    )
    assert bad_res.status_code == 200
    assert bad_res.json()["valid"] is False
    assert "JE-002" in bad_res.json()["unbalancedEntries"]


def test_journal_line_rejects_both_sides_positive():
    res = client.post(
        "/api/v1/finance/validate-journals",
        json=[
            {
                "id": "je-bad",
                "entryNumber": "JE-BAD",
                "lines": [
                    {"accountId": "coa-1000", "debitCents": 100, "creditCents": 100},
                    {"accountId": "coa-2000", "debitCents": 0, "creditCents": 100},
                ],
            }
        ],
    )
    assert res.status_code == 422


def test_tax_calculation_precision():
    res = client.post(
        "/api/v1/finance/calculate-tax",
        json={
            "currency": "USD",
            "region": "US-EAST",
            "lines": [
                {"sku": "SKU-SRV-100", "quantity": 3, "unitPriceCents": 185000, "taxRateBps": 1000},
                {"sku": "SKU-UPS-3K", "quantity": 2, "unitPriceCents": 95000, "taxRateBps": 500},
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["subtotalCents"] == 745000
    assert body["taxCents"] == 65000
    assert body["grandTotalCents"] == 810000


def test_reconciliation_detects_stock_and_payment_drift():
    res = client.post(
        "/api/v1/finance/reconcile",
        json={
            "journalEntries": [],
            "stockBalances": [{"warehouseId": "wh-east", "itemId": "itm-1", "sku": "SKU-1", "qtyOnHand": 25, "totalValueCents": 25000}],
            "stockLedger": [{"warehouseId": "wh-east", "itemId": "itm-1", "qtyDelta": 20, "valueDeltaCents": 20000}],
            "invoices": [{"id": "inv-1", "invoiceNumber": "INV-1", "paidCents": 5000}],
            "payments": [{"invoiceId": "inv-1", "status": "COMPLETED", "amountCents": 3000}],
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["reconciled"] is False
    assert data["discrepancyCount"] == 2


def test_deterministic_export_and_analytics_benchmark():
    entries = [
        {
            "id": f"je-{i}",
            "entryNumber": f"JE-{1000 + i}",
            "lines": [
                {"accountId": "coa-1000", "accountCode": "1000", "debitCents": 5000, "creditCents": 0},
                {"accountId": "coa-4000", "accountCode": "4000", "debitCents": 0, "creditCents": 5000},
            ],
        }
        for i in range(200)
    ]
    exp1 = client.post("/api/v1/finance/export", json=entries)
    exp2 = client.post("/api/v1/finance/export", json=list(reversed(entries)))
    assert exp1.status_code == 200
    assert exp1.json()["sha256"] == exp2.json()["sha256"]

    t0 = time.perf_counter()
    analytics = client.post(
        "/api/v1/analytics/consolidated",
        json={
            "journalEntries": entries,
            "purchaseOrders": [{"status": "APPROVED", "totalCents": 120000}],
            "salesOrders": [{"status": "CONFIRMED", "totalCents": 250000}],
            "stockBalances": [{"qtyOnHand": 10, "totalValueCents": 50000}],
            "invoices": [{"direction": "AR", "status": "POSTED", "totalCents": 250000, "paidCents": 50000}],
        },
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert analytics.status_code == 200
    assert analytics.json()["finance"]["trialBalanceHealthy"] is True
    assert analytics.json()["finance"]["arOutstandingCents"] == 200000
    assert elapsed_ms < 500
