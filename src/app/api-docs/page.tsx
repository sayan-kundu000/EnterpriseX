import fs from "node:fs";
import path from "node:path";
import { load as parseYaml } from "js-yaml";
import Link from "next/link";

export default function ApiDocsPage() {
  const specPath = path.resolve(process.cwd(), "docs", "api", "openapi.yaml");
  const rawYaml = fs.readFileSync(specPath, "utf8");
  const spec = parseYaml(rawYaml) as {
    info: { title: string; version: string; description: string };
    servers: Array<{ url: string; description: string }>;
    paths: Record<string, Record<string, { summary?: string; responses?: Record<string, { description: string }> }>>;
  };

  return (
    <div className="min-h-screen bg-slate-50 p-8 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">{spec.info.title} (v{spec.info.version})</h1>
            <p className="mt-1 text-sm text-slate-600">{spec.info.description}</p>
          </div>
          <div className="flex gap-2">
            <a
              href="/api/v1/openapi"
              target="_blank"
              className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Raw OpenAPI JSON
            </a>
            <Link
              href="/"
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Back to ERP Dashboard
            </Link>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">Server Base URLs &amp; Observability</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {spec.servers.map((s) => (
              <div key={s.url} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <p className="font-mono font-semibold text-slate-900">{s.url}</p>
                <p className="mt-0.5 text-slate-600">{s.description}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-xs font-mono">
            <a href="/api/health" className="text-blue-600 underline">/api/health</a>
            <a href="/api/ready" className="text-blue-600 underline">/api/ready</a>
            <a href="/api/metrics" className="text-blue-600 underline">/api/metrics</a>
          </div>
        </div>

        <div className="space-y-3">
          {Object.entries(spec.paths).map(([route, methods]) => (
            <div key={route} className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="font-mono text-sm font-bold text-slate-900">{route}</p>
              <div className="mt-3 space-y-2">
                {Object.entries(methods).map(([method, op]) => (
                  <div key={method} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-white">
                        {method}
                      </span>
                      <span className="font-medium text-slate-800">{op.summary}</span>
                    </div>
                    <div className="flex gap-1.5 font-mono text-[11px] text-slate-500">
                      {Object.keys(op.responses || {}).map((code) => (
                        <span key={code} className="rounded border border-slate-200 bg-white px-1.5 py-0.5">
                          {code}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
