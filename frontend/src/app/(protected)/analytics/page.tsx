'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiGet, ApiClientError } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';

interface WorkforceAnalyticsData {
  total_headcount: number;
  active_employees: number;
  new_hires: number;
  terminations: number;
  attrition_rate_pct: number;
  attendance_rate_pct: number;
  absenteeism_rate_pct: number;
  leave_utilization_pct: number;
  department_headcount: Array<{ department_name: string; headcount: number; active_count: number }>;
  hiring_and_attrition_trends: Array<{ month: string; hires: number; terminations: number }>;
  leave_utilization: Array<{
    leave_type_code: string;
    leave_type_name: string;
    allocated_days: number;
    used_days: number;
    utilization_pct: number;
  }>;
  calculation_definitions: Record<string, string>;
}

export default function AnalyticsPage() {
  const [startDate, setStartDate] = React.useState('2026-01-01');
  const [endDate, setEndDate] = React.useState('2026-12-31');
  const [departmentId, setDepartmentId] = React.useState('');

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiGet<Array<{ id: string; name: string }>>('/departments'),
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['workforce-analytics', startDate, endDate, departmentId],
    queryFn: () => {
      const qs = new URLSearchParams({
        startDate,
        endDate,
        ...(departmentId ? { departmentId } : {}),
      });
      return apiGet<WorkforceAnalyticsData>(`/analytics/workforce?${qs.toString()}`);
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Workforce Analytics</h2>
        <p className="text-sm text-slate-500">
          Powered by FastAPI Workforce Analytics service querying read-only PostgreSQL views
        </p>
      </div>

      <Card>
        <CardContent className="grid gap-4 pt-5 sm:grid-cols-3">
          <div>
            <Label>Start Date</Label>
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <Label>End Date</Label>
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div>
            <Label>Department</Label>
            <Select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">All Departments</option>
              {departments?.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="text-sm text-slate-500">Computing workforce analytics...</div>
      ) : error || !data ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {error instanceof ApiClientError
            ? error.message
            : 'Workforce analytics service unavailable on port 8002.'}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500">Total Headcount</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold">{data.total_headcount}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500">New Hires</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold text-blue-600">{data.new_hires}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500">Attendance Rate</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold text-emerald-600">
                {data.attendance_rate_pct}%
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardTitle className="text-xs text-slate-500">Attrition Rate</CardTitle>
              </CardHeader>
              <CardContent className="text-2xl font-bold text-rose-600">
                {data.attrition_rate_pct}%
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Headcount by Department</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.department_headcount}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="department_name" fontSize={12} />
                    <YAxis allowDecimals={false} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="headcount" fill="#2563eb" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Hiring & Attrition Trends</CardTitle>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.hiring_and_attrition_trends}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" fontSize={12} />
                    <YAxis allowDecimals={false} fontSize={12} />
                    <Tooltip />
                    <Line type="monotone" dataKey="hires" stroke="#2563eb" strokeWidth={2} />
                    <Line type="monotone" dataKey="terminations" stroke="#dc2626" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Transparent Metric Definitions</CardTitle>
              <CardDescription>Auditable formulas published by the FastAPI analytics engine</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {Object.entries(data.calculation_definitions).map(([k, desc]) => (
                <div key={k} className="rounded bg-slate-50 p-2">
                  <span className="font-mono font-semibold text-slate-800">{k}:</span>{' '}
                  <span className="text-slate-600">{desc}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
