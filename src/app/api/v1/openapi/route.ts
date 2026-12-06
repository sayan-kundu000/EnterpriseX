import fs from "node:fs";
import path from "node:path";
import { load as parseYaml } from "js-yaml";
import { NextResponse } from "next/server";

export async function GET() {
  const specPath = path.resolve(process.cwd(), "docs", "api", "openapi.yaml");
  const raw = fs.readFileSync(specPath, "utf8");
  const parsed = parseYaml(raw);
  return NextResponse.json(parsed);
}
