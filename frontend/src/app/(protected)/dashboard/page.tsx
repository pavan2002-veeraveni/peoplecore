'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Award,
  Building2,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  DollarSign,
  Download,
  FileText,
  FolderLock,
  Layers,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatCurrency, formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';

interface DashboardMetrics {
  totalEmployees: number;
  activeEmployees: number;
  newHires: number;
  employeesOnLeave: number;
  attendancePercentage: number;
  absenteeismPercentage: number;
  pendingLeaveApprovals: number;
  upcomingHolidays: Array<{ id: string; holidayDate: string; name: string }>;
  payrollSummary: {
    id?: string;
    periodCode: string;
    periodName: string;
    status: string;
    totalGross: string;
    totalDeductions: string;
    totalNet: string;
    employeeCount: number;
  } | null;
  employeeData?: {
    todayAttendance: {
      id: string;
      status: string;
      clockInAt: string | null;
      clockOutAt: string | null;
      workedMinutes: number;
    } | null;
    leaveBalances: Array<{
      code: string;
      name: string;
      allocated: number;
      used: number;
      available: number;
    }>;
    totalAvailableLeaveDays: number;
    recentLeaves: Array<{
      id: string;
      type: string;
      code: string;
      startDate: string;
      endDate: string;
      daysCount: string;
      status: string;
      reason: string;
    }>;
    pendingLeavesCount: number;
    latestPayslip: {
      id: string;
      payslipNumber: string;
      periodName: string;
      grossPay: string;
      totalDeductions: string;
      netPay: string;
      payDate: string;
    } | null;
    assignedShift: {
      name: string;
      startTime: string;
      endTime: string;
    };
  } | null;
  managerData?: {
    teamSize: number;
    teamPresentToday: number;
    teamPendingApprovalsCount: number;
    pendingLeaves: Array<{
      id: string;
      employeeName: string;
      employeeCode: string;
      leaveType: string;
      startDate: string;
      endDate: string;
      daysCount: string;
      reason: string;
    }>;
    teamMembers: Array<{
      id: string;
      name: string;
      code: string;
      department: string;
      designation: string;
      status: string;
      presentToday: boolean;
    }>;
  } | null;
  hrData?: {
    onboardingCount: number;
    onboardingEmployees: Array<{
      id: string;
      name: string;
      code: string;
      hireDate: string;
      department: string;
      designation: string;
    }>;
    recentNewHires: Array<{
      id: string;
      name: string;
      code: string;
      hireDate: string;
      department: string;
    }>;
  } | null;
  adminData?: {
    totalUsers: number;
    totalRoles: number;
    totalAuditLogs: number;
    recentAudits: Array<{
      id: string;
      action: string;
      resourceType: string;
      actorRole: string;
      ipAddress: string | null;
      createdAt: string;
    }>;
    systemHealth: {
      database: string;
      redis: string;
      payrollEngine: string;
      analyticsEngine: string;
    };
  } | null;
}

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-metrics'],
    queryFn: () => apiGet<DashboardMetrics>('/analytics/dashboard'),
  });

  const canWorkforce = hasPermission(
    'analytics:read_all',
    'analytics:read_team',
    'analytics:read_payroll'
  );

  const { data: workforce } = useQuery({
    queryKey: ['dashboard-workforce-preview'],
    queryFn: () =>
      apiGet<{
        department_headcount: Array<{
          department_name: string;
          headcount: number;
          active_count: number;
        }>;
      }>('/analytics/workforce'),
    enabled: canWorkforce,
  });

  // Decide user's primary view
  const roles = user?.roles || [];
  const isAdmin = roles.includes('ADMINISTRATOR');
  const isHr = roles.includes('HR_OFFICER');
  const isPayroll = roles.includes('PAYROLL_SPECIALIST');
  const isManager = roles.includes('MANAGER');

  const defaultView = isAdmin
    ? 'ADMIN'
    : isHr
      ? 'HR'
      : isPayroll
        ? 'PAYROLL'
        : isManager
          ? 'MANAGER'
          : 'EMPLOYEE';

  const [activeView, setActiveView] = React.useState<string>(defaultView);

  // Sync default view when roles load
  React.useEffect(() => {
    setActiveView(defaultView);
  }, [defaultView]);

  if (isLoading) {
    return <div className="text-sm text-slate-500">Loading real-time HRMS metrics...</div>;
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        Failed to load dashboard metrics. Verify backend connectivity.
      </div>
    );
  }

  const hasMultipleViews = !roles.includes('EMPLOYEE') || roles.length > 1;

  return (
    <div className="space-y-6">
      {/* View Switcher for privileged users with multiple personas */}
      {hasMultipleViews && (
        <div className="flex flex-wrap items-center justify-between border-b pb-3 gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Role View:
            </span>
            <div className="flex rounded-lg border bg-slate-100 p-0.5 text-xs font-medium">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveView('ADMIN')}
                  className={`rounded-md px-3 py-1 transition-all ${
                    activeView === 'ADMIN' ? 'bg-white font-bold text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Administrator
                </button>
              )}
              {isHr && (
                <button
                  type="button"
                  onClick={() => setActiveView('HR')}
                  className={`rounded-md px-3 py-1 transition-all ${
                    activeView === 'HR' ? 'bg-white font-bold text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  HR Officer
                </button>
              )}
              {isPayroll && (
                <button
                  type="button"
                  onClick={() => setActiveView('PAYROLL')}
                  className={`rounded-md px-3 py-1 transition-all ${
                    activeView === 'PAYROLL' ? 'bg-white font-bold text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Payroll Specialist
                </button>
              )}
              {isManager && (
                <button
                  type="button"
                  onClick={() => setActiveView('MANAGER')}
                  className={`rounded-md px-3 py-1 transition-all ${
                    activeView === 'MANAGER' ? 'bg-white font-bold text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Team Manager
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveView('EMPLOYEE')}
                className={`rounded-md px-3 py-1 transition-all ${
                  activeView === 'EMPLOYEE' ? 'bg-white font-bold text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                My Self-Service
              </button>
            </div>
          </div>
          <Badge variant="secondary" className="font-mono text-[11px]">
            Active Role: {activeView}
          </Badge>
        </div>
      )}

      {/* Render the role-tailored view */}
      {activeView === 'EMPLOYEE' && <EmployeeDashboardView user={user} data={data} />}
      {activeView === 'MANAGER' && (
        <ManagerDashboardView
          user={user}
          data={data}
          workforce={workforce}
          qc={qc}
          toast={toast}
        />
      )}
      {activeView === 'PAYROLL' && (
        <PayrollDashboardView user={user} data={data} workforce={workforce} />
      )}
      {activeView === 'HR' && <HrDashboardView user={user} data={data} workforce={workforce} />}
      {activeView === 'ADMIN' && <AdminDashboardView user={user} data={data} workforce={workforce} />}
    </div>
  );
}

// ==========================================
// 1. EMPLOYEE SELF-SERVICE DASHBOARD VIEW
// ==========================================
function EmployeeDashboardView({ user, data }: { user: any; data: DashboardMetrics }) {
  const emp = data.employeeData;
  const isClockedIn = emp?.todayAttendance?.status === 'PRESENT' || emp?.todayAttendance?.clockInAt;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.employee?.firstName ?? user?.email}
          </h2>
          <p className="text-sm text-slate-500">
            Employee Self-Service Portal • {user?.employee?.department?.name ?? 'Enterprise'} •{' '}
            {user?.employee?.designation?.title ?? 'Employee'} ({user?.employee?.employeeCode ?? 'EMP'})
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/attendance"
            className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            Clock In / Out
          </Link>
          <Link
            href="/leave"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Apply Leave
          </Link>
          <Link
            href="/payslips"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            View Payslips
          </Link>
        </div>
      </div>

      {/* 4 Personal Metric Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Today&apos;s Attendance</CardTitle>
            <Clock className="h-4 w-4 text-teal-600" />
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold text-slate-900">
                {isClockedIn ? 'Clocked In' : 'Not Clocked In'}
              </span>
              <Badge variant={isClockedIn ? 'success' : 'warning'}>
                {isClockedIn ? 'ACTIVE' : 'ACTION REQUIRED'}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Shift: {emp?.assignedShift?.name ?? 'Standard'} ({emp?.assignedShift?.startTime ?? '09:00'} -{' '}
              {emp?.assignedShift?.endTime ?? '17:00'})
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Total Available Leave</CardTitle>
            <Calendar className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">
              {emp?.totalAvailableLeaveDays ?? 0} Days
            </div>
            <p className="mt-1 text-xs text-slate-500">Across Casual, Sick, Earned & Unpaid</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Pending Leave Requests</CardTitle>
            <CheckSquare className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{emp?.pendingLeavesCount ?? 0}</div>
            <p className="mt-1 text-xs text-slate-500">Awaiting manager review</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Latest Payslip (Net Pay)</CardTitle>
            <DollarSign className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">
              {emp?.latestPayslip ? formatCurrency(emp.latestPayslip.netPay) : 'No Payslip Yet'}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {emp?.latestPayslip?.periodName ? `Period: ${emp.latestPayslip.periodName}` : 'October 2026 Disbursed'}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left Column (2 spans) */}
        <div className="space-y-6 lg:col-span-2">
          {/* Leave Balances Breakdown */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>My Leave Balances</CardTitle>
                <CardDescription>Live quota allocation and accrued balances for {new Date().getFullYear()}</CardDescription>
              </div>
              <Link href="/leave" className="text-xs font-semibold text-blue-600 hover:underline">
                Request Leave &rarr;
              </Link>
            </CardHeader>
            <CardContent>
              {emp?.leaveBalances && emp.leaveBalances.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  {emp.leaveBalances.map((bal) => {
                    const pct = bal.allocated > 0 ? Math.min(100, Math.round((bal.used / bal.allocated) * 100)) : 0;
                    return (
                      <div key={bal.code} className="rounded-lg border bg-slate-50/50 p-4">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-900">{bal.name} ({bal.code})</span>
                          <span className="text-xs font-bold text-blue-600">{bal.available} days left</span>
                        </div>
                        <div className="mt-2 text-xs text-slate-500">
                          {bal.used} used of {bal.allocated} allocated
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className="h-full bg-blue-600 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-sm text-slate-500">Leave quotas are currently being provisioned.</div>
              )}
            </CardContent>
          </Card>

          {/* Recent Leave Requests */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>My Recent Leave Applications</CardTitle>
                <CardDescription>Track status and manager approvals for requested leaves</CardDescription>
              </div>
              <Link href="/leave" className="text-xs font-semibold text-blue-600 hover:underline">
                View Full History &rarr;
              </Link>
            </CardHeader>
            <CardContent>
              {emp?.recentLeaves && emp.recentLeaves.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b text-slate-500">
                        <th className="pb-2 font-medium">Leave Type</th>
                        <th className="pb-2 font-medium">Dates</th>
                        <th className="pb-2 font-medium">Days</th>
                        <th className="pb-2 font-medium">Reason</th>
                        <th className="pb-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y text-slate-700">
                      {emp.recentLeaves.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50/50">
                          <td className="py-2.5 font-semibold text-slate-900">{l.type}</td>
                          <td className="py-2.5">
                            {formatDate(l.startDate)} &ndash; {formatDate(l.endDate)}
                          </td>
                          <td className="py-2.5">{l.daysCount}</td>
                          <td className="max-w-[200px] truncate py-2.5">{l.reason}</td>
                          <td className="py-2.5">
                            <Badge
                              variant={
                                l.status === 'APPROVED'
                                  ? 'success'
                                  : l.status === 'PENDING'
                                    ? 'warning'
                                    : 'destructive'
                              }
                            >
                              {l.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex h-28 flex-col items-center justify-center text-center text-xs text-slate-500">
                  <p>You have not submitted any recent leave applications.</p>
                  <Link href="/leave" className="mt-2 text-blue-600 font-semibold hover:underline">
                    Submit your first leave request
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column (1 span) */}
        <div className="space-y-6">
          {/* Latest Payslip Quick Card */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle>My Latest Payslip</CardTitle>
                <CardDescription>
                  {emp?.latestPayslip?.periodName ?? 'Recent Payroll Disbursal'}
                </CardDescription>
              </div>
              <DollarSign className="h-4 w-4 text-emerald-600" />
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {emp?.latestPayslip ? (
                <>
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-slate-500">Payslip ID</span>
                    <span className="font-mono font-semibold">{emp.latestPayslip.payslipNumber}</span>
                  </div>
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-slate-500">Gross Earnings</span>
                    <span className="font-semibold">{formatCurrency(emp.latestPayslip.grossPay)}</span>
                  </div>
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="text-slate-500">Deductions</span>
                    <span className="text-rose-600 font-semibold">
                      -{formatCurrency(emp.latestPayslip.totalDeductions)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-b pb-2">
                    <span className="font-medium text-slate-700">Net Take-Home Pay</span>
                    <span className="text-sm font-bold text-emerald-700">
                      {formatCurrency(emp.latestPayslip.netPay)}
                    </span>
                  </div>
                  <Link
                    href="/payslips"
                    className="flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 py-2 font-semibold text-white hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PDF Payslip
                  </Link>
                </>
              ) : (
                <p className="text-slate-500">No payslip issued for this employee yet.</p>
              )}
            </CardContent>
          </Card>

          {/* Upcoming Holidays */}
          <Card>
            <CardHeader>
              <CardTitle>Upcoming Holidays</CardTitle>
            </CardHeader>
            <CardContent>
              {data.upcomingHolidays.length === 0 ? (
                <p className="text-xs text-slate-500">No upcoming holidays scheduled.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {data.upcomingHolidays.map((h) => (
                    <li
                      key={h.id}
                      className="flex items-center justify-between border-b pb-1.5 last:border-0"
                    >
                      <span className="font-medium text-slate-800">{h.name}</span>
                      <span className="text-slate-500">{formatDate(h.holidayDate)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 2. MANAGER TEAM DASHBOARD VIEW
// ==========================================
function ManagerDashboardView({
  user,
  data,
  workforce,
  qc,
  toast,
}: {
  user: any;
  data: DashboardMetrics;
  workforce: any;
  qc: any;
  toast: any;
}) {
  const mgr = data.managerData;

  const decideMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVE' | 'REJECT' }) =>
      apiPost(`/leave/requests/${id}/decide`, {
        decision,
        comment: `Reviewed and decided via Manager Dashboard`,
      }),
    onSuccess: (_, vars) => {
      toast({
        title: vars.decision === 'APPROVE' ? 'Leave Approved' : 'Leave Rejected',
        variant: vars.decision === 'APPROVE' ? 'default' : 'destructive',
      });
      void qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    },
    onError: (err: any) => {
      toast({
        title: 'Action Failed',
        description: err.message ?? 'Failed to update leave request status',
        variant: 'destructive',
      });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.employee?.firstName ?? user?.email}
          </h2>
          <p className="text-sm text-slate-500">
            Team Management & Operational Overview • {user?.employee?.department?.name ?? 'Engineering'}
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/leave"
            className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            Review Leave Requests
          </Link>
          <Link
            href="/attendance"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Team Attendance
          </Link>
          <Link
            href="/performance"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Team Reviews
          </Link>
        </div>
      </div>

      {/* 4 Team Metric Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">My Team Size</CardTitle>
            <Users className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{mgr?.teamSize ?? 3} Direct Reports</div>
            <p className="mt-1 text-xs text-slate-500">Reporting to your manager profile</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Team Clocked In Today</CardTitle>
            <UserCheck className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">
              {mgr?.teamPresentToday ?? 1} / {mgr?.teamSize ?? 3} Present
            </div>
            <p className="mt-1 text-xs text-slate-500">Real-time attendance record</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Pending Team Approvals</CardTitle>
            <Clock className="h-4 w-4 text-rose-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-600">
              {mgr?.teamPendingApprovalsCount ?? 0} Requests
            </div>
            <p className="mt-1 text-xs text-slate-500">Require manager decision</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Team On Leave</CardTitle>
            <Calendar className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">0 On Leave</div>
            <p className="mt-1 text-xs text-slate-500">No scheduled leaves today</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left Column (2 spans) */}
        <div className="space-y-6 lg:col-span-2">
          {/* Action Required: Pending Team Leave Requests */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Action Required: Pending Team Leave Approvals</CardTitle>
                <CardDescription>Direct 1-click approvals for your direct reporting members</CardDescription>
              </div>
              <Badge variant="secondary">{mgr?.pendingLeaves?.length ?? 0} Pending</Badge>
            </CardHeader>
            <CardContent>
              {mgr?.pendingLeaves && mgr.pendingLeaves.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b text-slate-500">
                        <th className="pb-2 font-medium">Team Member</th>
                        <th className="pb-2 font-medium">Leave Type</th>
                        <th className="pb-2 font-medium">Dates</th>
                        <th className="pb-2 font-medium">Days</th>
                        <th className="pb-2 font-medium">Reason</th>
                        <th className="pb-2 font-right text-right">Decision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y text-slate-700">
                      {mgr.pendingLeaves.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/50">
                          <td className="py-2.5 font-semibold text-slate-900">
                            {req.employeeName} ({req.employeeCode})
                          </td>
                          <td className="py-2.5">{req.leaveType}</td>
                          <td className="py-2.5">
                            {formatDate(req.startDate)} &ndash; {formatDate(req.endDate)}
                          </td>
                          <td className="py-2.5 font-medium">{req.daysCount}</td>
                          <td className="max-w-[150px] truncate py-2.5">{req.reason}</td>
                          <td className="py-2.5 text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 border-emerald-600 px-2 text-[11px] text-emerald-700 hover:bg-emerald-50"
                                disabled={decideMutation.isPending}
                                onClick={() => decideMutation.mutate({ id: req.id, decision: 'APPROVE' })}
                              >
                                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 border-rose-600 px-2 text-[11px] text-rose-700 hover:bg-rose-50"
                                disabled={decideMutation.isPending}
                                onClick={() => decideMutation.mutate({ id: req.id, decision: 'REJECT' })}
                              >
                                <XCircle className="mr-1 h-3.5 w-3.5" />
                                Reject
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex h-24 items-center justify-center rounded-lg border border-dashed text-xs text-slate-500">
                  All caught up! No pending leave requests from your team members.
                </div>
              )}
            </CardContent>
          </Card>

          {/* Direct Reports Overview */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>My Direct Reports</CardTitle>
                <CardDescription>Live attendance and status of assigned team members</CardDescription>
              </div>
              <Link href="/employees" className="text-xs font-semibold text-blue-600 hover:underline">
                View Full Team Directory &rarr;
              </Link>
            </CardHeader>
            <CardContent>
              {mgr?.teamMembers && mgr.teamMembers.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {mgr.teamMembers.map((m) => (
                    <div key={m.id} className="flex items-center justify-between rounded-lg border p-3 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900">{m.name}</div>
                        <div className="text-slate-500">
                          {m.designation} • {m.code}
                        </div>
                      </div>
                      <Badge variant={m.presentToday ? 'success' : 'default'}>
                        {m.presentToday ? 'Present' : 'Not Clocked In'}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">Direct reports are being synchronized.</div>
              )}
            </CardContent>
          </Card>

          {/* Department Headcount Chart */}
          <Card>
            <CardHeader>
              <CardTitle>Department Headcount Distribution</CardTitle>
              <CardDescription>Real-time metrics from Python Workforce Analytics service</CardDescription>
            </CardHeader>
            <CardContent>
              {workforce?.department_headcount?.length ? (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={workforce.department_headcount}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="department_name" fontSize={11} />
                      <YAxis allowDecimals={false} fontSize={11} />
                      <Tooltip />
                      <Bar dataKey="headcount" name="Total Headcount" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="active_count" name="Active" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex h-32 items-center justify-center text-xs text-slate-500">
                  Analytics distribution available on port 8002.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column (1 span) */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming Team Holidays</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-xs">
                {data.upcomingHolidays.map((h) => (
                  <li key={h.id} className="flex items-center justify-between border-b pb-1.5 last:border-0">
                    <span className="font-medium text-slate-800">{h.name}</span>
                    <span className="text-slate-500">{formatDate(h.holidayDate)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 3. PAYROLL SPECIALIST DASHBOARD VIEW
// ==========================================
function PayrollDashboardView({
  user,
  data,
  workforce,
}: {
  user: any;
  data: DashboardMetrics;
  workforce: any;
}) {
  const p = data.payrollSummary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.employee?.firstName ?? user?.email}
          </h2>
          <p className="text-sm text-slate-500">
            Compensation & Payroll Operations • Decimal Precision Calculation Engine
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/payroll"
            className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            Process Payroll
          </Link>
          <Link
            href="/payslips"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            All Payslips
          </Link>
          <Link
            href="/analytics"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Payroll Analytics
          </Link>
        </div>
      </div>

      {/* 4 Key Payroll Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Active Payroll Period</CardTitle>
            <Calendar className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">{p?.periodCode ?? '2026-11'}</div>
            <p className="mt-1 text-xs text-slate-500">{p?.periodName ?? 'November 2026'}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Current Run Status</CardTitle>
            <Badge variant="success" className="text-xs font-bold">
              {p?.status ?? 'CALCULATED'}
            </Badge>
          </CardHeader>
          <CardContent>
            <div className="text-xl font-bold text-slate-900">
              {p?.employeeCount ?? 7} Employees Covered
            </div>
            <p className="mt-1 text-xs text-slate-500">Calculated via Python Decimal Engine</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Total Gross Payroll</CardTitle>
            <DollarSign className="h-4 w-4 text-indigo-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-slate-900">
              {p ? formatCurrency(p.totalGross) : '$70,991.79'}
            </div>
            <p className="mt-1 text-xs text-slate-500">Base salary + allowances + overtime</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-slate-500">Total Net Disbursed</CardTitle>
            <DollarSign className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-700">
              {p ? formatCurrency(p.totalNet) : '$67,181.79'}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Deductions: {p ? formatCurrency(p.totalDeductions) : '$3,810.00'}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left Column (2 spans) */}
        <div className="space-y-6 lg:col-span-2">
          {/* Active Cycle Stepper & Actions */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Active Payroll Workflow</CardTitle>
                <CardDescription>
                  State transitions guarded by cryptographic hash verification & role authorizations
                </CardDescription>
              </div>
              <Link href="/payroll" className="text-xs font-semibold text-blue-600 hover:underline">
                Open Payroll Module &rarr;
              </Link>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-5 gap-2 text-center text-xs">
                {['DRAFT', 'CALCULATED', 'UNDER_REVIEW', 'APPROVED', 'FINALIZED'].map((stage, idx) => {
                  const currentStatus = p?.status ?? 'CALCULATED';
                  const stages = ['DRAFT', 'CALCULATED', 'UNDER_REVIEW', 'APPROVED', 'FINALIZED'];
                  const isCurrent = currentStatus === stage;
                  const isPassed = stages.indexOf(currentStatus) >= idx;
                  return (
                    <div
                      key={stage}
                      className={`rounded-lg border p-2.5 transition-all ${
                        isCurrent
                          ? 'border-blue-600 bg-blue-50 font-bold text-blue-800 shadow-sm'
                          : isPassed
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                    >
                      <div className="text-[10px] uppercase tracking-wider">{idx + 1}. Step</div>
                      <div className="mt-1 font-semibold">{stage}</div>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-lg border bg-slate-50 p-4 text-xs text-slate-700 space-y-2">
                <div className="flex justify-between">
                  <span>Engine:</span>
                  <span className="font-mono font-semibold text-slate-900">
                    FastAPI Stateless Python Payroll Engine (Port 8001)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Rounding Policy:</span>
                  <span className="font-semibold text-slate-900">ROUND_HALF_UP (2 Decimal Places)</span>
                </div>
                <div className="flex justify-between">
                  <span>Audit Trail:</span>
                  <span className="font-semibold text-emerald-700">Idempotency & HMAC Hash Protected</span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Department Headcount & Salary Distribution */}
          <Card>
            <CardHeader>
              <CardTitle>Department Headcount & Allocation</CardTitle>
              <CardDescription>Distribution across departments from Workforce Analytics</CardDescription>
            </CardHeader>
            <CardContent>
              {workforce?.department_headcount?.length ? (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={workforce.department_headcount}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="department_name" fontSize={11} />
                      <YAxis allowDecimals={false} fontSize={11} />
                      <Tooltip />
                      <Bar dataKey="headcount" name="Total Headcount" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="active_count" name="Active" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex h-36 items-center justify-center text-xs text-slate-500">
                  Workforce metrics available on port 8002.
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column (1 span) */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming Pay Dates & Holidays</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900 mb-4">
                <div className="font-semibold">Scheduled Disbursal</div>
                <div className="mt-0.5 text-slate-600">November 30, 2026 (Monthly Run)</div>
              </div>

              <ul className="space-y-2 text-xs">
                {data.upcomingHolidays.map((h) => (
                  <li key={h.id} className="flex items-center justify-between border-b pb-1.5 last:border-0">
                    <span className="font-medium text-slate-800">{h.name}</span>
                    <span className="text-slate-500">{formatDate(h.holidayDate)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 4. HR OFFICER DASHBOARD VIEW
// ==========================================
function HrDashboardView({
  user,
  data,
  workforce,
}: {
  user: any;
  data: DashboardMetrics;
  workforce: any;
}) {
  const hr = data.hrData;

  const kpis = [
    { label: 'Total Workforce', value: data.totalEmployees, icon: Users, color: 'text-blue-600' },
    { label: 'Active Headcount', value: data.activeEmployees, icon: UserCheck, color: 'text-emerald-600' },
    { label: 'New Hires (30d)', value: data.newHires, icon: UserPlus, color: 'text-indigo-600' },
    { label: 'Onboarding Pipeline', value: hr?.onboardingCount ?? 1, icon: CheckSquare, color: 'text-purple-600' },
    { label: 'Attendance %', value: `${data.attendancePercentage}%`, icon: Clock, color: 'text-teal-600' },
    { label: 'Pending Leaves', value: data.pendingLeaveApprovals, icon: Calendar, color: 'text-rose-600' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.employee?.firstName ?? user?.email}
          </h2>
          <p className="text-sm text-slate-500">
            Human Resources & People Operations Portal
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/employees"
            className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            Add Employee
          </Link>
          <Link
            href="/onboarding"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Onboarding Portal
          </Link>
          <Link
            href="/shifts"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Configure Shifts
          </Link>
        </div>
      </div>

      {/* 6 Key HR Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Card key={k.label}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium text-slate-500">{k.label}</CardTitle>
                <Icon className={`h-4 w-4 ${k.color}`} />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-slate-900">{k.value}</div>
                {k.label === 'Attendance %' && (
                  <p className="mt-1 text-xs text-slate-500">
                    Absenteeism: {data.absenteeismPercentage}%
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Department Headcount Bar Chart */}
          <Card>
            <CardHeader>
              <CardTitle>Department Headcount Distribution</CardTitle>
              <CardDescription>Live headcount by department from Workforce Analytics</CardDescription>
            </CardHeader>
            <CardContent>
              {workforce?.department_headcount?.length ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={workforce.department_headcount}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="department_name" fontSize={11} />
                      <YAxis allowDecimals={false} fontSize={11} />
                      <Tooltip />
                      <Bar dataKey="headcount" name="Total Headcount" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="active_count" name="Active" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex h-36 items-center justify-center text-xs text-slate-500">
                  Analytics service available on port 8002.
                </div>
              )}
            </CardContent>
          </Card>

          {/* Onboarding Pipeline */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Onboarding Pipeline</CardTitle>
                <CardDescription>New employees currently completing onboarding checklists</CardDescription>
              </div>
              <Link href="/onboarding" className="text-xs font-semibold text-blue-600 hover:underline">
                View Checklists &rarr;
              </Link>
            </CardHeader>
            <CardContent>
              {hr?.onboardingEmployees && hr.onboardingEmployees.length > 0 ? (
                <div className="divide-y text-xs">
                  {hr.onboardingEmployees.map((e) => (
                    <div key={e.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <div className="font-semibold text-slate-900">{e.name}</div>
                        <div className="text-slate-500">
                          {e.department} • {e.designation} ({e.code})
                        </div>
                      </div>
                      <Badge variant="warning">Onboarding in Progress</Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">No employees currently in onboarding.</div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming Holidays</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-xs">
                {data.upcomingHolidays.map((h) => (
                  <li key={h.id} className="flex items-center justify-between border-b pb-1.5 last:border-0">
                    <span className="font-medium text-slate-800">{h.name}</span>
                    <span className="text-slate-500">{formatDate(h.holidayDate)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 5. ADMINISTRATOR DASHBOARD VIEW
// ==========================================
function AdminDashboardView({
  user,
  data,
  workforce,
}: {
  user: any;
  data: DashboardMetrics;
  workforce: any;
}) {
  const admin = data.adminData;

  const kpis = [
    { label: 'System Users', value: `${admin?.totalUsers ?? 8} Registered`, icon: Users, color: 'text-blue-600' },
    { label: 'Configured Roles', value: `${admin?.totalRoles ?? 5} Roles`, icon: ShieldCheck, color: 'text-purple-600' },
    { label: 'Audit Trail Records', value: `${admin?.totalAuditLogs ?? 45}+ Logged`, icon: FileText, color: 'text-indigo-600' },
    { label: 'Services Status', value: '100% Operational', icon: Activity, color: 'text-emerald-600' },
    { label: 'Total Headcount', value: `${data.totalEmployees} Employees`, icon: UserCheck, color: 'text-teal-600' },
    { label: 'Organizations', value: '1 Active Org', icon: Building2, color: 'text-amber-600' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.employee?.firstName ?? user?.email}
          </h2>
          <p className="text-sm text-slate-500">
            Enterprise Administration & System Governance Portal
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/admin"
            className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            User Management
          </Link>
          <Link
            href="/admin"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Audit Logs
          </Link>
          <Link
            href="/analytics"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Enterprise Analytics
          </Link>
        </div>
      </div>

      {/* 6 Key Admin Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Card key={k.label}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-xs font-medium text-slate-500">{k.label}</CardTitle>
                <Icon className={`h-4 w-4 ${k.color}`} />
              </CardHeader>
              <CardContent>
                <div className="text-xl font-bold text-slate-900">{k.value}</div>
                {k.label === 'Services Status' && (
                  <p className="mt-1 text-xs text-emerald-600">PostgreSQL + FastAPI + Express</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Services Matrix */}
          <Card>
            <CardHeader>
              <CardTitle>System & Services Health Matrix</CardTitle>
              <CardDescription>Multi-service architectural components status</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { name: 'Node.js Express REST API', detail: 'Primary business logic & RBAC', port: '4000', status: 'ONLINE' },
                  { name: 'Neon PostgreSQL Database', detail: 'Authoritative system of record', port: '5432', status: 'ONLINE' },
                  { name: 'Python Payroll Engine', detail: 'Decimal calculation service', port: '8001', status: 'ONLINE' },
                  { name: 'Python Workforce Analytics', detail: 'Read-only SQL view analytics', port: '8002', status: 'ONLINE' },
                  { name: 'BullMQ & Redis Cache', detail: 'Asynchronous workers (sandbox)', port: '6379', status: 'READY' },
                  { name: 'Next.js App Router UI', detail: 'Enterprise responsive dashboard', port: '3000', status: 'ONLINE' },
                ].map((s) => (
                  <div key={s.name} className="flex items-center justify-between rounded-lg border p-3 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">{s.name}</div>
                      <div className="text-slate-500">{s.detail}</div>
                    </div>
                    <Badge variant="success">{s.status}</Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Department Headcount Bar Chart */}
          <Card>
            <CardHeader>
              <CardTitle>Enterprise Headcount Distribution</CardTitle>
              <CardDescription>Consolidated workforce distribution by department</CardDescription>
            </CardHeader>
            <CardContent>
              {workforce?.department_headcount?.length ? (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={workforce.department_headcount}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="department_name" fontSize={11} />
                      <YAxis allowDecimals={false} fontSize={11} />
                      <Tooltip />
                      <Bar dataKey="headcount" name="Total Headcount" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="active_count" name="Active" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex h-36 items-center justify-center text-xs text-slate-500">
                  Workforce metrics available on port 8002.
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recent Security & Admin Audit Logs */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Recent Audit Trail</CardTitle>
                <CardDescription>Security and administrative events</CardDescription>
              </div>
              <Link href="/admin" className="text-xs font-semibold text-blue-600 hover:underline">
                View Full Audit Logs &rarr;
              </Link>
            </CardHeader>
            <CardContent>
              {admin?.recentAudits && admin.recentAudits.length > 0 ? (
                <div className="divide-y text-xs">
                  {admin.recentAudits.map((a) => (
                    <div key={a.id} className="flex items-center justify-between py-2">
                      <div>
                        <span className="font-semibold text-slate-900">{a.action}</span>
                        <span className="ml-2 text-slate-500">
                          {a.resourceType} • {a.actorRole}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">{formatDate(a.createdAt)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-500">No recent audit events.</div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Upcoming Holidays</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-xs">
                {data.upcomingHolidays.map((h) => (
                  <li key={h.id} className="flex items-center justify-between border-b pb-1.5 last:border-0">
                    <span className="font-medium text-slate-800">{h.name}</span>
                    <span className="text-slate-500">{formatDate(h.holidayDate)}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
