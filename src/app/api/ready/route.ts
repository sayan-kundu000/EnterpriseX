import { NextResponse } from "next/server";
import { getPersistenceMode, loadState } from "@/lib/erp/store";

export async function GET() {
  try {
    const state = await loadState();
    return NextResponse.json({
      ready: state.organizations.length > 0,
      persistenceMode: getPersistenceMode(),
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({ ready: false }, { status: 503 });
  }
}
