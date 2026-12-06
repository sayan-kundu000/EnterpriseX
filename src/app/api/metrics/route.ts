import { NextResponse } from "next/server";
import { getMetricsSnapshot, loadState } from "@/lib/erp/store";

export async function GET() {
  const m = getMetricsSnapshot();
  const state = await loadState();
  const lines = [
    "# HELP enterprisex_requests_total Total API requests handled",
    "# TYPE enterprisex_requests_total counter",
    `enterprisex_requests_total ${m.requestsTotal}`,
    "# HELP enterprisex_errors_total Total API errors returned",
    "# TYPE enterprisex_errors_total counter",
    `enterprisex_errors_total ${m.errorsTotal}`,
    "# HELP enterprisex_transactions_committed_total Committed ACID ERP transactions",
    "# TYPE enterprisex_transactions_committed_total counter",
    `enterprisex_transactions_committed_total ${m.transactionsCommitted}`,
    "# HELP enterprisex_transactions_rolled_back_total Rolled-back ERP transactions",
    "# TYPE enterprisex_transactions_rolled_back_total counter",
    `enterprisex_transactions_rolled_back_total ${m.transactionsRolledBack}`,
    "# HELP enterprisex_idempotent_replays_total Replayed idempotent requests",
    "# TYPE enterprisex_idempotent_replays_total counter",
    `enterprisex_idempotent_replays_total ${m.idempotentReplays}`,
    "# HELP enterprisex_journal_entries_count Active posted journal entries",
    "# TYPE enterprisex_journal_entries_count gauge",
    `enterprisex_journal_entries_count ${state.journalEntries.length}`,
  ];
  return new NextResponse(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" },
  });
}
