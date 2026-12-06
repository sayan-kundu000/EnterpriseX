import Link from "next/link";

const ASSESSMENTS = [
  ["01", "ERP Frontend Architecture", "Next.js App Router, React 19, TypeScript, Tailwind CSS, TanStack Query, permission-aware sidebar"],
  ["02", "ERP Backend Architecture", "Express.js REST API (/api/v1) + Next.js BFF handlers with Zod validation & correlation IDs"],
  ["03", "ERP Database Design", "PostgreSQL 16 migrations, integer-cent BIGINT schema, check constraints, optimistic versioning"],
  ["04", "ERP Authorization", "6 RBAC roles, branch/warehouse scoping, approval dollar limits, JWT refresh rotation & revocation"],
  ["05", "Python Finance Processing", "FastAPI service validating double-entry journals, integer-bps tax engine, reconciliation & SHA-256 exports"],
  ["06", "FastAPI Business Reporting", "Consolidated KPIs, trial balance parity, vendor spend, AR/AP aging & query latency benchmarks"],
  ["07", "Cross-Module Workflow Engine", "Purchase-to-Pay & Order-to-Cash with 3-way match, stock ledger posting & ACID failure rollback"],
  ["08", "ERP Integrations", "Email remittance, document storage checksums, vendor webhooks with retry/dead-letter & CSV export"],
  ["09", "Docker ERP Infrastructure", "Multi-service Dockerfiles & Compose with PostgreSQL, Redis, FastAPI, Express, Next.js & healthchecks"],
  ["10", "Git & Domain Governance", "CODEOWNERS, PR checklist, migration discipline & forward-only schema rules"],
  ["11", "ERP CI/CD", "Dependency-aware GitHub Actions workflow testing TypeScript, pytest, PostgreSQL migrations & build"],
  ["12", "ERP End-to-End Testing", "Automated unit, API, integration, failure-path & Playwright E2E coverage"],
  ["13", "ERP API Documentation", "OpenAPI 3.1 YAML specification, interactive /api-docs viewer & Postman collection"],
  ["14", "ERP Deployment", "Netlify serverless deployment, backup/restore verification scripts, health/metrics endpoints"],
  ["15", "ERP Incident Simulation", "5 controlled failure injections (imbalance, duplicate invoice, drift, partial, mismatch) + auto-recovery"],
];

export default function ArchitecturePage() {
  return (
    <div className="min-h-screen bg-slate-50 p-8 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">EnterpriseX System Architecture &amp; Assessment Matrix</h1>
            <p className="mt-1 text-sm text-slate-600">
              Service boundaries, entity ownership, ACID transaction guarantees, and all 15 mandatory deliverables.
            </p>
          </div>
          <Link
            href="/"
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Back to ERP Dashboard
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-slate-900">Next.js 16 Frontend &amp; BFF</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Serves the modular ERP dashboard on port 3000 (and Netlify SSR), managing TanStack Query caches,
              interactive API docs, and authenticated /api/v1 endpoints backed by the shared domain core.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-slate-900">Express + BullMQ + Redis</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Standalone modular Node/Express REST server (port 4000) with graceful SIGTERM shutdown, Prometheus
              /metrics, and BullMQ worker retries for asynchronous email, document, and webhook events.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-bold text-slate-900">Python FastAPI + PostgreSQL</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Bounded Python 3.12 FastAPI microservice (port 8000) executing deterministic journal checks, tax
              computations, sub-ledger reconciliations, and consolidated operational reporting.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="mb-4 text-base font-bold text-slate-900">All 15 Mandatory Assessments Coverage</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">#</th>
                  <th className="py-2 pr-3 font-medium">Assessment</th>
                  <th className="py-2 font-medium">Implemented Evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ASSESSMENTS.map(([num, title, evidence]) => (
                  <tr key={num}>
                    <td className="py-2.5 pr-3 font-mono font-bold text-blue-600">{num}</td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-900">{title}</td>
                    <td className="py-2.5 text-slate-600">{evidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
