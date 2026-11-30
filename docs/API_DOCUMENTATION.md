# PeopleCore HRMS — API Documentation

## 1. Base URLs & Interactive Swagger UI

- **Express REST API v1**: `http://localhost:4000/api/v1`
- **Swagger / OpenAPI UI**: `http://localhost:4000/api/docs`
- **OpenAPI JSON Spec**: `http://localhost:4000/api/v1/openapi.json`
- **Python Payroll Engine (Internal)**: `http://127.0.0.1:8001/api/v1/payroll`
- **Python Workforce Analytics (Internal)**: `http://127.0.0.1:8002/api/v1/analytics`

## 2. Standard Response Envelopes

**Success**:
```json
{
  "success": true,
  "message": "Operation completed",
  "data": {},
  "meta": { "page": 1, "limit": 20, "total": 8, "totalPages": 1 },
  "requestId": "5d292d2c-..."
}
```

**Error**:
```json
{
  "success": false,
  "message": "Validation failed",
  "code": "VALIDATION_ERROR",
  "errors": [{ "path": "email", "message": "Invalid email" }],
  "requestId": "5d292d2c-..."
}
```

## 3. Core Endpoints, Permissions & Error Codes

| Module | Method & Path | Permission(s) | Common Error Codes |
|---|---|---|---|
| **Health** | `GET /health`, `GET /api/v1/ready` | Public | `503` (DB/Redis unavailable) |
| **Auth** | `POST /auth/login` | Public (Rate Limited) | `401 INVALID_CREDENTIALS`, `423 ACCOUNT_LOCKED` |
| **Auth** | `POST /auth/refresh` | Refresh Token | `401 TOKEN_REUSE_DETECTED`, `401 INVALID_REFRESH_TOKEN` |
| **Auth** | `POST /auth/logout`, `POST /auth/revoke-sessions` | Authenticated | `401 UNAUTHORIZED` |
| **Auth** | `GET /auth/me` | Authenticated | `401 UNAUTHORIZED` |
| **Employees** | `GET /employees` | `employee:read_self/team/all` | `403 INSUFFICIENT_PERMISSIONS` |
| **Employees** | `GET /employees/:id` | Resource-scoped | `403 FORBIDDEN`, `404 NOT_FOUND` |
| **Employees** | `POST /employees`, `POST /employees/:id/offboard` | `employee:create/offboard` | `409 UNIQUE_CONSTRAINT_VIOLATION`, `422 VALIDATION_ERROR` |
| **Organization** | `GET/POST /departments`, `/designations`, `/organization/teams`, `/organization/chart` | `organization:read/manage` | `409 CONFLICT` (reporting cycle) |
| **Onboarding** | `GET /onboarding`, `POST /onboarding/assign`, `PATCH /onboarding/tasks/:id` | `onboarding:manage` or Self | `403 FORBIDDEN`, `404 NOT_FOUND` |
| **Attendance** | `POST /attendance/clock-in`, `clock-out`, `break-start`, `break-end` | `attendance:clock` | `409 DUPLICATE_ATTENDANCE_EVENT`, `422 VALIDATION_ERROR` |
| **Attendance** | `POST /attendance/corrections`, `POST /attendance/corrections/:id/review` | `attendance:request_correction` / `approve_correction` | `409 CONFLICT`, `403 FORBIDDEN` |
| **Shifts/Holidays** | `GET/POST /shifts`, `GET/POST /shifts/assignments`, `GET/POST /holidays` | `shift:read_self/manage`, `holiday:manage` | `422 VALIDATION_ERROR` |
| **Leave** | `GET /leave/balances`, `GET/POST /leave/requests`, `POST /leave/requests/:id/decide`, `cancel` | `leave:*` + team check | `409 LEAVE_OVERLAP`, `409 INSUFFICIENT_LEAVE_BALANCE` |
| **Payroll** | `GET/POST /salary/structures`, `GET/POST /salary/assignments` | `salary:read_all/manage` | `403 INSUFFICIENT_PERMISSIONS` |
| **Payroll** | `GET/POST /payroll/periods`, `GET/POST /payroll/runs` | `payroll:read/create` | `409 DUPLICATE_PAYROLL_RUN` |
| **Payroll** | `POST /payroll/runs/:id/calculate`, `/transition`, `/adjustments`, `/mock-bank-export` | `payroll:calculate/review/approve/finalize/export` | `409 PAYROLL_IMMUTABLE`, `409 INVALID_PAYROLL_TRANSITION`, `502 PAYROLL_ENGINE_ERROR` |
| **Payslips** | `GET /payslips`, `GET /payslips/:id`, `GET /payslips/:id/pdf` | `payslip:read_self/all` + IDOR check | `403 FORBIDDEN` |
| **Performance** | `GET/POST /performance/cycles`, `/goals`, `/reviews/self-assessment`, `/reviews/:id/manager-assessment` | `performance:*` | `403 FORBIDDEN` |
| **Documents** | `GET/POST /documents`, `GET /documents/:id/download`, `GET /documents/:id/access-logs` | `document:*` + accessScope | `403 FORBIDDEN`, `422 VALIDATION_ERROR` |
| **Analytics** | `GET /analytics/dashboard`, `GET /analytics/workforce` | `analytics:*` | `422 VALIDATION_ERROR`, `502 ANALYTICS_SERVICE_ERROR` |
| **Admin** | `GET/POST /users`, `GET /audit`, `GET/POST /jobs`, `GET/POST /integrations/*` | `user:manage`, `audit:read`, `job:manage`, `integration:manage` | `401 INVALID_WEBHOOK_SIGNATURE` |

## 4. Postman Collection

Import [`PeopleCore.postman_collection.json`](file:///C:/Users/chinn/Downloads/peoplecore/docs/postman/PeopleCore.postman_collection.json) into Postman or Newman (`baseUrl` = `http://localhost:4000/api/v1`).
