# PeopleCore HRMS — Security Architecture & Threat Model

## 1. Threat Model & Trust Boundaries

1. **Public Client Boundary**: Next.js frontend and REST clients communicate over HTTPS/TLS via Nginx reverse proxy (`infra/nginx/nginx.conf`). No direct database connectivity from browsers.
2. **Application API Boundary**: Express API validates all inputs with Zod schemas, enforces short-lived JWT authentication, applies RBAC + resource-level IDOR checks, and logs security events without exposing internal stack traces.
3. **Internal Service Boundary**: FastAPI `payroll-engine` (`:8001`) and `workforce-analytics` (`:8002`) reject unauthenticated requests; Express signs internal calls using `X-Internal-Service-Token` + timestamped HMAC-SHA256 `X-Internal-Signature`.
4. **Database Boundary**: PostgreSQL is bound to private internal networks (`peoplecore_private` in Docker; `127.0.0.1` locally). `workforce-analytics` connects using least-privilege `peoplecore_readonly` restricted exclusively to sanitized views.

## 2. Authentication & Session Security

- **Password Hashing**: Argon2id (`memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`). Plaintext passwords are never stored or logged.
- **Account Lockout & Rate Limiting**: 5 consecutive failed logins lock the account for 15 minutes; `/api/v1/auth/*` enforces strict Express rate limits (`authRateLimiter`).
- **Refresh Token Rotation + Reuse Detection**: Refresh tokens are stored hashed (SHA-256) in `refresh_tokens` grouped by `familyId`. Consuming a revoked token revokes the entire `familyId` immediately and writes an `AUTH_REFRESH_TOKEN_REUSE_DETECTED` audit record.
- **Session Revocation**: Users can revoke all active sessions via `POST /api/v1/auth/revoke-sessions`; administrators can revoke any user's sessions or deactivate accounts (automatically revoking active refresh tokens).

## 3. RBAC, Separation of Duties & Salary Privacy

- **EMPLOYEE**: Self-service profile, attendance clock-in/out, leave application/cancellation, own payslips, own self-assessment, own documents.
- **MANAGER**: Assigned direct reports (`reporting_relationships` with `effectiveTo IS NULL`) for directory, attendance, leave approvals, and performance reviews. **Never** receives unrestricted salary assignments or bank account details of team members.
- **HR_OFFICER**: Full employee lifecycle, departments, designations, onboarding/offboarding, shifts, holidays, leave policies, attendance corrections, HR documents, performance cycles. **Separated** from payroll approval/finalization and unrestricted compensation changes by default.
- **PAYROLL_SPECIALIST**: Salary structures/components, payroll periods/runs, Python payroll calculation, review/approve/finalize, payslip generation, mock bank export.
- **ADMINISTRATOR**: User/role/permission management, organization settings, audit trail, integration recovery, background jobs.

## 4. Document Security

- Files are stored outside web-accessible directories (`DOCUMENT_STORAGE_PATH`) using UUID storage keys and verified SHA-256 checksums.
- Strict MIME allowlist and 5 MB upload ceiling enforced via `multer`.
- Downloads enforce `DocumentAccessScope` (`PRIVATE_OWNER_AND_HR`, `HR_ONLY`, `PUBLIC_ORG`) and append rows to `document_access_logs`.

## 5. Audit Logging & Secret Management

- Sensitive reads (payslip view, PDF download, document download) and all state mutations write immutable `audit_logs` records with `requestId`, `actorRole`, `beforeState`, `afterState`, and `outcome` (`SUCCESS`/`FAILURE`/`DENIED`).
- `sanitizeAuditPayload` and Pino `redact` strip `password`, `passwordHash`, `accessToken`, `refreshToken`, and encrypted bank secrets before logging.
- `.gitignore` excludes `.env`, `.local/`, `backups/*.enc`, and private keys.
