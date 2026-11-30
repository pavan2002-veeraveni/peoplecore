'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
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
  Calendar,
  Clock,
  DollarSign,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiGet } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatCurrency, formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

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
    periodCode: string;
    periodName: string;
    status: string;
    totalGross: string;
    totalDeductions: string;
    totalNet: string;
    employeeCount: number;
  } | null;
}

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-metrics'],
    queryFn: () => apiGet<DashboardMetrics>('/analytics/dashboard'),
  });

  const canWorkforce = hasPermission('analytics:read_all', 'analytics:read_team', 'analytics:read_payroll');
  const { data: workforce } = useQuery({
    queryKey: ['dashboard-workforce-preview'],
    queryFn: () =>
      apiGet<{
        department_headcount: Array<{ department_name: string; headcount: number; active_count: number }>;
      }>('/analytics/workforce'),
    enabled: canWorkforce,
  });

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

  const kpis = [
    { label: 'Total Employees', value: data.totalEmployees, icon: Users, color: 'text-blue-600' },
    { label: 'Active Employees', value: data.activeEmployees, icon: UserCheck, color: 'text-emerald-600' },
    { label: 'New Hires (30d)', value: data.newHires, icon: UserPlus, color: 'text-indigo-600' },
    { label: 'On Leave Today', value: data.employeesOnLeave, icon: Calendar, color: 'text-amber-600' },
    { label: 'Attendance %', value: `${data.attendancePercentage}%`, icon: Clock, color: 'text-teal-600' },
    { label: 'Pending Leave Approvals', value: data.pendingLeaveApprovals, icon: Clock, color: 'text-rose-600' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.employee?.firstName ?? user?.email}
          </h2>
          <p className="text-sm text-slate-500">
            Live enterprise metrics backed by PostgreSQL & Python FastAPI services
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/attendance"
            className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Clock In / Out
          </Link>
          <Link
            href="/leave"
            className="rounded-md border bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Apply Leave
          </Link>
        </div>
      </div>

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
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Department Headcount</CardTitle>
            <CardDescription>
              {canWorkforce
                ? 'Live distribution from Python Workforce Analytics service'
                : 'Restricted to authorized Manager / HR / Payroll roles'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {workforce?.department_headcount?.length ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={workforce.department_headcount}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="department_name" fontSize={12} />
                    <YAxis allowDecimals={false} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="headcount" name="Total" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="active_count" name="Active" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex h-40 items-center justify-center rounded-lg border border-dashed text-sm text-slate-500">
                {canWorkforce
                  ? 'Start Workforce Analytics FastAPI service on port 8002 to view department charts.'
                  : 'Use Payslips, Attendance, or Leave modules from the sidebar.'}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          {data.payrollSummary && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <div>
                  <CardTitle>Latest Payroll Run</CardTitle>
                  <CardDescription>{data.payrollSummary.periodName}</CardDescription>
                </div>
                <DollarSign className="h-4 w-4 text-emerald-600" />
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Status</span>
                  <Badge variant="success">{data.payrollSummary.status}</Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Employees</span>
                  <span className="font-semibold">{data.payrollSummary.employeeCount}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Total Gross</span>
                  <span className="font-semibold">
                    {formatCurrency(data.payrollSummary.totalGross)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Total Net</span>
                  <span className="font-bold text-emerald-700">
                    {formatCurrency(data.payrollSummary.totalNet)}
                  </span>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Upcoming Holidays</CardTitle>
            </CardHeader>
            <CardContent>
              {data.upcomingHolidays.length === 0 ? (
                <p className="text-sm text-slate-500">No upcoming holidays scheduled.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {data.upcomingHolidays.map((h) => (
                    <li key={h.id} className="flex items-center justify-between border-b pb-1.5 last:border-0">
                      <span className="font-medium text-slate-800">{h.name}</span>
                      <span className="text-xs text-slate-500">{formatDate(h.holidayDate)}</span>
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
