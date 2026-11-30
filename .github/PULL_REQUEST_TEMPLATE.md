## Summary
Describe the change and reference the linked issue/ticket.

## Assessment & Change Scope
- [ ] Frontend (`frontend/`)
- [ ] Backend API (`backend/`)
- [ ] Database Schema / Migration (`backend/prisma/`)
- [ ] Python Payroll Engine (`services/payroll-engine/`)
- [ ] Python Workforce Analytics (`services/workforce-analytics/`)
- [ ] DevOps / Infrastructure

## Mandatory Governance Checklist
- [ ] Server-side RBAC & resource-level authorization enforced (no frontend-only security).
- [ ] All monetary calculations use `Decimal` (no binary floats).
- [ ] Database migrations reviewed for non-destructive rollback safety & constraints.
- [ ] Automated tests added (success path, invalid input, authorization/IDOR, failure path).
- [ ] No hardcoded secrets, PII, or non-synthetic data committed.
