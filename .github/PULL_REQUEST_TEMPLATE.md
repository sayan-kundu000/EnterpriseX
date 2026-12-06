## Summary
Describe the ERP module changes and business workflow impact.

## Domain & Schema Checklist (Assessment 10)
- [ ] Service boundaries preserved (no duplicated authoritative state)
- [ ] Input validated server-side with Zod / Pydantic
- [ ] Multi-step financial/inventory mutations wrapped in ACID transaction boundaries
- [ ] Idempotency key enforced where duplicate retries are possible
- [ ] Database migrations are forward-only, backward-compatible, and tested
- [ ] Unit, integration, and failure-path tests added and passing
- [ ] No secrets or `.env` files committed
