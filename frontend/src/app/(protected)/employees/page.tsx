'use client';

import * as React from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { apiGet, apiGetPaged, apiPost, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';

interface EmployeeRow {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  employmentType: string;
  employmentStatus: string;
  hireDate: string;
  department?: { id: string; name: string } | null;
  designation?: { id: string; title: string } | null;
}

export default function EmployeesPage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [addOpen, setAddOpen] = React.useState(false);

  const [form, setForm] = React.useState({
    employeeCode: '',
    firstName: '',
    lastName: '',
    workEmail: '',
    departmentId: '',
    designationId: '',
    hireDate: new Date().toISOString().slice(0, 10),
    employmentType: 'FULL_TIME',
    employmentStatus: 'ONBOARDING',
    createUserAccount: true,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['employees', page, search, statusFilter],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '15',
        ...(search ? { search } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      return apiGetPaged<EmployeeRow[]>(`/employees?${qs.toString()}`);
    },
  });

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiGet<Array<{ id: string; name: string }>>('/departments'),
  });

  const { data: designations } = useQuery({
    queryKey: ['designations'],
    queryFn: () => apiGet<Array<{ id: string; title: string }>>('/designations'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiPost('/employees', {
        ...form,
        departmentId: form.departmentId || undefined,
        designationId: form.designationId || undefined,
      }),
    onSuccess: () => {
      toast({ title: 'Employee created', variant: 'success' });
      setAddOpen(false);
      void qc.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      toast({
        title: 'Failed to create employee',
        description: err instanceof ApiClientError ? err.message : 'Unexpected error',
        variant: 'error',
      });
    },
  });

  const meta = (data?.meta as { page: number; totalPages: number; total: number } | undefined) ?? {
    page: 1,
    totalPages: 1,
    total: 0,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Employee Directory</h2>
          <p className="text-sm text-slate-500">
            Role-scoped employee records ({meta.total} visible to your role)
          </p>
        </div>
        {hasPermission('employee:create') && (
          <Button onClick={() => setAddOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add Employee
          </Button>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                className="pl-8"
                placeholder="Search by name, code, or email..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <Select
              className="w-48"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="ONBOARDING">ONBOARDING</option>
              <option value="ON_LEAVE">ON_LEAVE</option>
              <option value="NOTICE_PERIOD">NOTICE_PERIOD</option>
              <option value="TERMINATED">TERMINATED</option>
            </Select>
          </div>
        </CardHeader>

        <CardContent>
          {isLoading ? (
            <div className="py-8 text-center text-sm text-slate-500">Loading employees...</div>
          ) : !data?.data.length ? (
            <div className="py-8 text-center text-sm text-slate-500">No matching employees.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase text-slate-500">
                    <th className="py-2.5 pr-4">Code</th>
                    <th className="py-2.5 pr-4">Name</th>
                    <th className="py-2.5 pr-4">Department</th>
                    <th className="py-2.5 pr-4">Designation</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Hire Date</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.data.map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-4 font-mono text-xs">{emp.employeeCode}</td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">
                          {emp.firstName} {emp.lastName}
                        </div>
                        <div className="text-xs text-slate-500">{emp.workEmail}</div>
                      </td>
                      <td className="py-3 pr-4">{emp.department?.name ?? '—'}</td>
                      <td className="py-3 pr-4">{emp.designation?.title ?? '—'}</td>
                      <td className="py-3 pr-4">
                        <Badge
                          variant={
                            emp.employmentStatus === 'ACTIVE'
                              ? 'success'
                              : emp.employmentStatus === 'TERMINATED'
                                ? 'destructive'
                                : 'warning'
                          }
                        >
                          {emp.employmentStatus}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">{formatDate(emp.hireDate)}</td>
                      <td className="py-3 text-right">
                        <Link
                          href={`/employees/${emp.id}`}
                          className="text-xs font-medium text-blue-600 hover:underline"
                        >
                          View Profile
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between border-t pt-3 text-xs text-slate-500">
            <span>
              Page {meta.page} of {meta.totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Register New Employee">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Employee Code</Label>
              <Input
                required
                placeholder="EMP-1020"
                value={form.employeeCode}
                onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
              />
            </div>
            <div>
              <Label>Hire Date</Label>
              <Input
                type="date"
                required
                value={form.hireDate}
                onChange={(e) => setForm({ ...form, hireDate: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>First Name</Label>
              <Input
                required
                value={form.firstName}
                onChange={(e) => setForm({ ...form, firstName: e.target.value })}
              />
            </div>
            <div>
              <Label>Last Name</Label>
              <Input
                required
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Work Email</Label>
            <Input
              type="email"
              required
              value={form.workEmail}
              onChange={(e) => setForm({ ...form, workEmail: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Department</Label>
              <Select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
              >
                <option value="">Select department</option>
                {departments?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Designation</Label>
              <Select
                value={form.designationId}
                onChange={(e) => setForm({ ...form, designationId: e.target.value })}
              >
                <option value="">Select designation</option>
                {designations?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Saving...' : 'Create Employee'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
