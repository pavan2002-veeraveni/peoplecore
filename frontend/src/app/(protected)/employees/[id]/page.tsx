'use client';

import * as React from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPatch, apiPost, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatCurrency, formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';

interface EmployeeDetail {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  personalEmail?: string | null;
  phone?: string | null;
  employmentStatus: string;
  employmentType: string;
  hireDate: string;
  terminationDate?: string | null;
  workLocation?: string | null;
  department?: { name: string } | null;
  designation?: { title: string } | null;
  employmentHistory: Array<{
    id: string;
    changeType: string;
    previousStatus?: string;
    newStatus?: string;
    effectiveDate: string;
    notes?: string;
  }>;
  bankDetails?: Array<{
    id: string;
    bankName: string;
    accountNumberLast4: string;
    routingCode: string;
  }>;
  salaryAssignments?: Array<{
    id: string;
    baseSalary: string;
    currency: string;
    salaryStructure: { name: string };
  }>;
}

export default function EmployeeDetailPage() {
  const params = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: ['employee', params.id],
    queryFn: () => apiGet<EmployeeDetail>(`/employees/${params.id}`),
  });

  const [phone, setPhone] = React.useState('');
  React.useEffect(() => {
    if (data?.phone) setPhone(data.phone);
  }, [data?.phone]);

  const updateMutation = useMutation({
    mutationFn: () => apiPatch(`/employees/${params.id}`, { phone }),
    onSuccess: () => {
      toast({ title: 'Profile updated', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['employee', params.id] });
    },
    onError: (err) => {
      toast({
        title: 'Update failed',
        description: err instanceof ApiClientError ? err.message : 'Forbidden',
        variant: 'error',
      });
    },
  });

  const offboardMutation = useMutation({
    mutationFn: () =>
      apiPost(`/employees/${params.id}/offboard`, {
        terminationDate: new Date().toISOString().slice(0, 10),
        notes: 'Offboarded via HR Administration',
        disableUserAccount: true,
      }),
    onSuccess: () => {
      toast({ title: 'Employee offboarded', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['employee', params.id] });
    },
  });

  if (isLoading) return <div className="text-sm text-slate-500">Loading employee profile...</div>;
  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error instanceof ApiClientError ? error.message : 'Employee profile unavailable or access denied.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-slate-900">
              {data.firstName} {data.lastName}
            </h2>
            <Badge variant={data.employmentStatus === 'ACTIVE' ? 'success' : 'warning'}>
              {data.employmentStatus}
            </Badge>
          </div>
          <p className="text-sm text-slate-500">
            {data.employeeCode} · {data.designation?.title ?? 'Staff'} ·{' '}
            {data.department?.name ?? 'Unassigned'}
          </p>
        </div>

        {hasPermission('employee:offboard') && data.employmentStatus !== 'TERMINATED' && (
          <Button
            variant="destructive"
            size="sm"
            onClick={() => offboardMutation.mutate()}
            disabled={offboardMutation.isPending}
          >
            Offboard Employee
          </Button>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile & Contact Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Work Email</span>
              <span>{data.workEmail}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Hire Date</span>
              <span>{formatDate(data.hireDate)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Employment Type</span>
              <span>{data.employmentType}</span>
            </div>
            <div className="pt-2">
              <Label>Phone</Label>
              <div className="mt-1 flex gap-2">
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
                <Button size="sm" onClick={() => updateMutation.mutate()}>
                  Save
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Compensation & Bank Summary</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {data.salaryAssignments ? (
              <div className="space-y-2">
                {data.salaryAssignments.map((s) => (
                  <div key={s.id} className="rounded border p-3">
                    <div className="font-semibold">{s.salaryStructure.name}</div>
                    <div className="text-slate-600">
                      Base Salary: {formatCurrency(s.baseSalary, s.currency)}
                    </div>
                  </div>
                ))}
                {data.bankDetails?.map((b) => (
                  <div key={b.id} className="rounded border bg-slate-50 p-3 text-xs">
                    {b.bankName} · Account ending ****{b.accountNumberLast4} ({b.routingCode})
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-slate-500">
                Salary & bank fields are restricted (requires self-access or Payroll Specialist permission).
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Employment Lifecycle History</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {data.employmentHistory.map((h) => (
              <div key={h.id} className="flex items-center justify-between border-b pb-2 text-sm last:border-0">
                <div>
                  <span className="font-semibold">{h.changeType}</span>
                  {h.notes && <span className="ml-2 text-slate-500">— {h.notes}</span>}
                </div>
                <span className="text-xs text-slate-500">{formatDate(h.effectiveDate)}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
