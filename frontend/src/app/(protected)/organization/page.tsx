'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Network } from 'lucide-react';
import { apiGet, apiPost, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';

export default function OrganizationPage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const canManage = hasPermission('organization:manage');

  const { data: departments } = useQuery({
    queryKey: ['departments'],
    queryFn: () =>
      apiGet<Array<{ id: string; code: string; name: string; _count: { employees: number } }>>(
        '/departments'
      ),
  });
  const { data: designations } = useQuery({
    queryKey: ['designations'],
    queryFn: () =>
      apiGet<Array<{ id: string; code: string; title: string; level: number }>>('/designations'),
  });
  const { data: chart } = useQuery({
    queryKey: ['org-chart'],
    queryFn: () =>
      apiGet<
        Array<{
          id: string;
          employeeCode: string;
          name: string;
          department: string;
          designation: string;
          managerId: string | null;
        }>
      >('/organization/chart'),
  });

  const [deptForm, setDeptForm] = React.useState({ code: '', name: '' });
  const createDept = useMutation({
    mutationFn: () => apiPost('/departments', deptForm),
    onSuccess: () => {
      toast({ title: 'Department added', variant: 'success' });
      setDeptForm({ code: '', name: '' });
      void qc.invalidateQueries({ queryKey: ['departments'] });
    },
    onError: (err) =>
      toast({
        title: 'Error',
        description: err instanceof ApiClientError ? err.message : 'Failed',
        variant: 'error',
      }),
  });

  const nodeMap = React.useMemo(() => new Map(chart?.map((n) => [n.id, n]) ?? []), [chart]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Organization & Hierarchy</h2>
        <p className="text-sm text-slate-500">Departments, designations, teams, and reporting chart</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Departments</CardTitle>
            <Building2 className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              {departments?.map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded border p-2.5 text-sm">
                  <div>
                    <span className="font-semibold">{d.name}</span>
                    <span className="ml-2 font-mono text-xs text-slate-500">{d.code}</span>
                  </div>
                  <Badge variant="secondary">{d._count?.employees ?? 0} staff</Badge>
                </div>
              ))}
            </div>
            {canManage && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createDept.mutate();
                }}
                className="grid grid-cols-3 gap-2 border-t pt-3"
              >
                <Input
                  placeholder="Code"
                  required
                  value={deptForm.code}
                  onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                />
                <Input
                  placeholder="Department Name"
                  required
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                />
                <Button type="submit" size="sm">
                  Add Dept
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Designations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {designations?.map((des) => (
              <div key={des.id} className="flex items-center justify-between rounded border p-2.5 text-sm">
                <div>
                  <span className="font-semibold">{des.title}</span>
                  <span className="ml-2 font-mono text-xs text-slate-500">{des.code}</span>
                </div>
                <Badge>Level {des.level}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Reporting Hierarchy (Org Chart)</CardTitle>
          <Network className="h-4 w-4 text-blue-600" />
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {chart?.map((node) => {
              const mgr = node.managerId ? nodeMap.get(node.managerId) : null;
              return (
                <div key={node.id} className="rounded-lg border bg-white p-3 text-sm">
                  <div className="font-semibold text-slate-900">{node.name}</div>
                  <div className="text-xs text-slate-500">
                    {node.designation} · {node.department}
                  </div>
                  <div className="mt-2 border-t pt-1.5 text-xs text-slate-600">
                    Reports to: <span className="font-medium">{mgr ? mgr.name : 'Executive / Top Level'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
