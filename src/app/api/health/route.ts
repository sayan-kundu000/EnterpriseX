import { NextResponse } from "next/server";
import { getBlobDiag, getMetricsSnapshot, getPersistenceMode, loadState } from "@/lib/erp/store";

export async function GET() {
  const state = await loadState();
  return NextResponse.json({
    status: "ok",
    service: "enterprisex-nextjs",
    version: "1.0.0",
    persistenceMode: getPersistenceMode(),
    blobDiag: getBlobDiag(),
    counts: {
      accounts: state.chartOfAccounts.length,
      vendors: state.vendors.length,
      purchaseOrders: state.purchaseOrders.length,
      salesOrders: state.salesOrders.length,
      journalEntries: state.journalEntries.length,
    },
    metrics: getMetricsSnapshot(),
    timestamp: new Date().toISOString(),
  });
}
