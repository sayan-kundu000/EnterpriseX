# EnterpriseX — Integrated Finance, Procurement, Inventory & Sales ERP

**Project 08 · Modular Enterprise Resource Planning Platform**

EnterpriseX connects purchasing, vendor management, multi-level approval governance, warehouse goods receipt, weighted-average/FIFO stock ledgers, sales order fulfillment, 3-way AP/AR invoicing, double-entry general ledger accounting, financial reporting, external integrations, and automated incident recovery.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend UI & BFF** | React 19, Next.js 16 App Router, TypeScript, Tailwind CSS v4, TanStack Query, Zod |
| **Core REST API** | Node.js 22, Express 5, Zod, Correlation Request IDs, Structured JSON Logging, Prometheus `/metrics` |
| **Python Finance Service** | Python 3.12, FastAPI, Pydantic v2, `pytest`, `httpx` |
| **Database & Storage** | PostgreSQL 16 (`database/migrations/*.sql`), Integer-Cent `BIGINT` Schema, `@netlify/blobs` & ACID local fallback |
| **Async Jobs & Caching** | Redis 7, BullMQ retry/dead-letter worker (`backend/src/worker.ts`) |
| **DevOps & Governance** | Docker, Docker Compose, GitHub Actions CI/CD, `CODEOWNERS`, Netlify Deployment (`netlify.toml`) |
| **API Documentation** | OpenAPI 3.1 (`docs/api/openapi.yaml`), Interactive `/api-docs`, Postman Collection |

---

## Local Development Quick Start (Port 3000)

```bash
# 1. Install dependencies
npm install

# 2. Copy safe environment template (never commit .env!)
cp .env.example .env

# 3. Run the Next.js ERP application on http://localhost:3000
npm run dev
```

### Local Links (`http://localhost:3000`)
- **ERP Workspace Dashboard:** `http://localhost:3000/`
- **Interactive OpenAPI / Swagger Docs:** `http://localhost:3000/api-docs`
- **Architecture & 15 Assessments Matrix:** `http://localhost:3000/architecture`
- **Health Check:** `http://localhost:3000/api/health`
- **Readiness Probe:** `http://localhost:3000/api/ready`
- **Prometheus Metrics:** `http://localhost:3000/api/metrics`
- **OpenAPI JSON Spec:** `http://localhost:3000/api/v1/openapi`

### Synthetic Demo Credentials (All 6 Roles)
Password for all synthetic demo personas: **`EnterpriseX!2026`**
- `admin@enterprisex.local` (`erp_admin`, Limit: $1,000,000)
- `manager@enterprisex.local` (`department_manager`, Limit: $250,000)
- `procurement@enterprisex.local` (`procurement_officer`, Limit: $5,000)
- `warehouse@enterprisex.local` (`warehouse_operator`, Limit: $0)
- `sales@enterprisex.local` (`sales_user`, Limit: $20,000)
- `finance@enterprisex.local` (`finance_officer`, Limit: $500,000)

---

## Optional Multi-Service & Docker Mode

Run the full containerized stack (PostgreSQL 16, Redis 7, Python FastAPI, Express API, BullMQ Worker, Next.js):
```bash
docker compose up --build
```
Run the Python FastAPI service standalone:
```bash
cd services/python-finance
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```
Run PostgreSQL migrations & seed data:
```bash
DATABASE_URL=postgresql://enterprisex:enterprisex_dev_password@localhost:5432/enterprisex npm run db:migrate
```

---

## Verification & Test Suites

```bash
# TypeScript static typecheck
npm run typecheck

# Unit, Cross-Module Workflow, Capstone Rollback, Incident Recovery & Express Supertest Suite
npm test

# Python FastAPI Finance & Consolidated Reporting Tests
npm run test:python

# Production Next.js build
npm run build

# Backup & restore integrity check
./deploy/backup-and-restore.sh
```

---

## Architecture, Trade-offs & Documentation
- [Architecture, ER Diagram & Data-Flow Diagrams](docs/architecture/ARCHITECTURE.md)
- [Database Query Layer & Concurrency Decisions](database/README.md)
- [All 15 Mandatory Assessments Evidence](docs/assessments/ASSESSMENTS_EVIDENCE.md)
- [OpenAPI 3.1 Specification](docs/api/openapi.yaml)
- [Postman Collection](docs/api/EnterpriseX.postman_collection.json)
- [EnterpriseX 37-Page Comprehensive Documentation PDF](docs/EnterpriseX-37-Page-Documentation.pdf)
- [EnterpriseX Website Tour & Explanation Video](docs/EnterpriseX-Website-Tour.mp4)
