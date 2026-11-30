export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'PeopleCore Enterprise HRMS API',
    version: '1.0.0',
    description:
      'REST API for PeopleCore Employee Lifecycle, Attendance, Leave, Payroll, Payslips, Performance, Documents, Audit, and Analytics.',
  },
  servers: [{ url: '/api/v1', description: 'API v1' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': {
      get: { summary: 'Liveness probe', tags: ['System'], responses: { '200': { description: 'OK' } } },
    },
    '/ready': {
      get: { summary: 'Readiness probe (DB & Redis)', tags: ['System'], responses: { '200': { description: 'Ready' } } },
    },
    '/auth/login': {
      post: { summary: 'Authenticate user and issue JWT + refresh token', tags: ['Auth'], responses: { '200': { description: 'Authenticated' } } },
    },
    '/auth/refresh': {
      post: { summary: 'Rotate refresh token (with family reuse detection)', tags: ['Auth'], responses: { '200': { description: 'Rotated' } } },
    },
    '/auth/logout': {
      post: { summary: 'Revoke refresh token family', tags: ['Auth'], responses: { '200': { description: 'Logged out' } } },
    },
    '/auth/me': {
      get: { summary: 'Get authenticated profile, roles, and permissions', tags: ['Auth'], responses: { '200': { description: 'Profile' } } },
    },
    '/employees': {
      get: { summary: 'List employees (scoped by RBAC & reporting hierarchy)', tags: ['Employees'], responses: { '200': { description: 'Employee list' } } },
      post: { summary: 'Create employee (HR Officer)', tags: ['Employees'], responses: { '201': { description: 'Created' } } },
    },
    '/employees/{id}': {
      get: { summary: 'Get employee details with salary field protection', tags: ['Employees'], responses: { '200': { description: 'Employee' } } },
      patch: { summary: 'Update employee (full for HR, personal fields for self)', tags: ['Employees'], responses: { '200': { description: 'Updated' } } },
    },
    '/employees/{id}/offboard': {
      post: { summary: 'Offboard/terminate employee and revoke access', tags: ['Employees'], responses: { '200': { description: 'Offboarded' } } },
    },
    '/departments': {
      get: { summary: 'List departments', tags: ['Organization'], responses: { '200': { description: 'List' } } },
      post: { summary: 'Create department', tags: ['Organization'], responses: { '201': { description: 'Created' } } },
    },
    '/designations': {
      get: { summary: 'List designations', tags: ['Organization'], responses: { '200': { description: 'List' } } },
      post: { summary: 'Create designation', tags: ['Organization'], responses: { '201': { description: 'Created' } } },
    },
    '/organization/chart': {
      get: { summary: 'Get reporting hierarchy tree', tags: ['Organization'], responses: { '200': { description: 'Chart' } } },
    },
    '/onboarding': {
      get: { summary: 'List employee onboarding progress', tags: ['Onboarding'], responses: { '200': { description: 'List' } } },
      post: { summary: 'Assign onboarding template', tags: ['Onboarding'], responses: { '201': { description: 'Assigned' } } },
    },
    '/attendance': {
      get: { summary: 'List attendance records (role-scoped)', tags: ['Attendance'], responses: { '200': { description: 'Records' } } },
    },
    '/attendance/clock-in': {
      post: { summary: 'Clock in with timezone & duplicate protection', tags: ['Attendance'], responses: { '201': { description: 'Clocked in' } } },
    },
    '/attendance/clock-out': {
      post: { summary: 'Clock out (supports overnight shifts)', tags: ['Attendance'], responses: { '200': { description: 'Clocked out' } } },
    },
    '/attendance/corrections': {
      get: { summary: 'List attendance correction requests', tags: ['Attendance'], responses: { '200': { description: 'List' } } },
      post: { summary: 'Submit attendance correction request', tags: ['Attendance'], responses: { '201': { description: 'Submitted' } } },
    },
    '/attendance/corrections/{id}/review': {
      post: { summary: 'Approve or reject attendance correction', tags: ['Attendance'], responses: { '200': { description: 'Reviewed' } } },
    },
    '/shifts': {
      get: { summary: 'List configured shifts (day, rotational, overnight)', tags: ['Shifts'], responses: { '200': { description: 'List' } } },
      post: { summary: 'Create shift', tags: ['Shifts'], responses: { '201': { description: 'Created' } } },
    },
    '/holidays': {
      get: { summary: 'List holiday calendars & holidays', tags: ['Holidays'], responses: { '200': { description: 'List' } } },
      post: { summary: 'Add holiday', tags: ['Holidays'], responses: { '201': { description: 'Created' } } },
    },
    '/leave/balances': {
      get: { summary: 'View leave balances', tags: ['Leave'], responses: { '200': { description: 'Balances' } } },
    },
    '/leave/requests': {
      get: { summary: 'List leave requests', tags: ['Leave'], responses: { '200': { description: 'Requests' } } },
      post: { summary: 'Apply for leave (transactional balance lock & overlap check)', tags: ['Leave'], responses: { '201': { description: 'Submitted' } } },
    },
    '/leave/requests/{id}/decide': {
      post: { summary: 'Approve or reject leave request', tags: ['Leave'], responses: { '200': { description: 'Decided' } } },
    },
    '/leave/requests/{id}/cancel': {
      post: { summary: 'Cancel leave request and restore balance', tags: ['Leave'], responses: { '200': { description: 'Cancelled' } } },
    },
    '/salary/structures': {
      get: { summary: 'List salary structures & components', tags: ['Payroll'], responses: { '200': { description: 'Structures' } } },
      post: { summary: 'Create salary structure', tags: ['Payroll'], responses: { '201': { description: 'Created' } } },
    },
    '/payroll/periods': {
      get: { summary: 'List payroll periods', tags: ['Payroll'], responses: { '200': { description: 'Periods' } } },
      post: { summary: 'Create payroll period', tags: ['Payroll'], responses: { '201': { description: 'Created' } } },
    },
    '/payroll/runs': {
      get: { summary: 'List payroll runs', tags: ['Payroll'], responses: { '200': { description: 'Runs' } } },
      post: { summary: 'Create idempotent payroll run', tags: ['Payroll'], responses: { '201': { description: 'Created' } } },
    },
    '/payroll/runs/{id}/calculate': {
      post: { summary: 'Calculate payroll via Python FastAPI engine', tags: ['Payroll'], responses: { '200': { description: 'Calculated' } } },
    },
    '/payroll/runs/{id}/transition': {
      post: { summary: 'Transition payroll status (UNDER_REVIEW -> APPROVED -> FINALIZED)', tags: ['Payroll'], responses: { '200': { description: 'Transitioned' } } },
    },
    '/payroll/runs/{id}/mock-bank-export': {
      post: { summary: 'Generate synthetic mock bank transfer CSV export', tags: ['Payroll'], responses: { '200': { description: 'Exported' } } },
    },
    '/payslips': {
      get: { summary: 'List authorized payslips', tags: ['Payslips'], responses: { '200': { description: 'Payslips' } } },
    },
    '/payslips/{id}': {
      get: { summary: 'View payslip details (IDOR-protected)', tags: ['Payslips'], responses: { '200': { description: 'Payslip' } } },
    },
    '/payslips/{id}/pdf': {
      get: { summary: 'Download PDF payslip', tags: ['Payslips'], responses: { '200': { description: 'PDF stream' } } },
    },
    '/performance/cycles': {
      get: { summary: 'List performance review cycles', tags: ['Performance'], responses: { '200': { description: 'Cycles' } } },
    },
    '/performance/reviews/self-assessment': {
      post: { summary: 'Submit employee self-assessment', tags: ['Performance'], responses: { '201': { description: 'Submitted' } } },
    },
    '/performance/reviews/{id}/manager-assessment': {
      post: { summary: 'Submit manager performance assessment', tags: ['Performance'], responses: { '200': { description: 'Completed' } } },
    },
    '/documents': {
      get: { summary: 'List authorized documents', tags: ['Documents'], responses: { '200': { description: 'Documents' } } },
      post: { summary: 'Upload protected employee document', tags: ['Documents'], responses: { '201': { description: 'Uploaded' } } },
    },
    '/documents/{id}/download': {
      get: { summary: 'Download document (RBAC & access logged)', tags: ['Documents'], responses: { '200': { description: 'File stream' } } },
    },
    '/analytics/dashboard': {
      get: { summary: 'Live dashboard metrics', tags: ['Analytics'], responses: { '200': { description: 'Metrics' } } },
    },
    '/analytics/workforce': {
      get: { summary: 'Workforce analytics proxied from FastAPI service', tags: ['Analytics'], responses: { '200': { description: 'Analytics' } } },
    },
    '/audit': {
      get: { summary: 'Query immutable audit log trail', tags: ['Admin'], responses: { '200': { description: 'Audit logs' } } },
    },
    '/jobs': {
      get: { summary: 'List background & scheduled jobs', tags: ['Admin'], responses: { '200': { description: 'Jobs' } } },
    },
    '/integrations/events': {
      get: { summary: 'List sandbox integration events', tags: ['Integrations'], responses: { '200': { description: 'Events' } } },
    },
  },
};
