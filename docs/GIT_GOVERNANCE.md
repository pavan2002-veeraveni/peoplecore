# PeopleCore HRMS — Git & Payroll Code Governance

## 1. Branch Protection Strategy (`main` & `release/*`)

Configure the following GitHub branch protection rules for `main`:
1. **Require a pull request before merging**: Minimum 2 approving reviews for changes touching `services/payroll-engine/`, `backend/src/modules/payroll/`, or `backend/prisma/migrations/`.
2. **Require review from Code Owners**: Enforced via `.github/CODEOWNERS` (`@payroll-domain-owners`, `@database-architects`, `@security-owners`, `@devops-owners`).
3. **Require status checks to pass before merging**:
   - `payroll-engine-tests`
   - `workforce-analytics-tests`
   - `backend-tests-and-migrations`
   - `frontend-tests-and-build`
   - `governance-checks`
4. **Prevent force-push and branch deletion** on `main` and `release/*`.
5. **Require signed/traceable commits** using Conventional Commits (`feat(payroll): ...`, `fix(leave): ...`, `sec(auth): ...`).

## 2. Pull Request & Peer Review Workflow

- Every PR uses `.github/PULL_REQUEST_TEMPLATE.md` confirming:
  - Server-side RBAC & resource-level IDOR verification.
  - `Decimal` arithmetic only in financial calculations.
  - Non-destructive Prisma migration review.
  - Success, validation, authorization, and failure-path test coverage.
- `.github/workflows/pr-validation.yml` blocks any PR containing committed `.env` secrets and flags payroll/migration changes for domain review.
- `.github/workflows/deploy.yml` enforces approval-gated production deployment (`environment: production`) and only executes after CI succeeds.

## 3. Release Notes Convention

Releases are tagged semantically (`v1.0.0`) with release notes enumerating:
1. Schema migrations applied.
2. Payroll formula or policy changes.
3. Security fixes and regression test coverage.
