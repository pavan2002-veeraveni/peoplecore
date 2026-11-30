'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, CheckCircle, Download, Play } from 'lucide-react';
import { apiGet, apiPost, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatCurrency, formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';

interface PayrollPeriod {
  id: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  payDate: string;
  workingDays: number;
  status: string;
}

interface PayrollRun {
  id: string;
  idempotencyKey: string;
  status: string;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  employeeCount: number;
  payrollPeriod: PayrollPeriod;
}

interface SalaryStructure {
  id: string;
  code: string;
  name: string;
  components: Array<{
    id: string;
    code: string;
    name: string;
    componentType: string;
    calculationType: string;
    defaultAmount: string;
    percentage: string;
  }>;
}

export default function PayrollPage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [bankCsv, setBankCsv] = React.useState<string | null>(null);

  const { data: periods } = useQuery({
    queryKey: ['payroll-periods'],
    queryFn: () => apiGet<PayrollPeriod[]>('/payroll/periods'),
  });

  const { data: runs } = useQuery({
    queryKey: ['payroll-runs'],
    queryFn: () => apiGet<PayrollRun[]>('/payroll/runs'),
  });

  const { data: structures } = useQuery({
    queryKey: ['salary-structures'],
    queryFn: () => apiGet<SalaryStructure[]>('/salary/structures'),
    enabled: hasPermission('salary:read_all'),
  });

  const createRunMutation = useMutation({
    mutationFn: (period: PayrollPeriod) =>
      apiPost('/payroll/runs', {
        payrollPeriodId: period.id,
        idempotencyKey: `run-${period.code}`,
      }),
    onSuccess: () => {
      toast({ title: 'Draft payroll run ready (idempotent)', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['payroll-runs'] });
    },
    onError: (err) =>
      toast({
        title: 'Unable to create run',
        description: err instanceof ApiClientError ? err.message : 'Error',
        variant: 'error',
      }),
  });

  const calculateMutation = useMutation({
    mutationFn: (runId: string) => apiPost(`/payroll/runs/${runId}/calculate`),
    onSuccess: () => {
      toast({ title: 'Payroll calculated via Python engine', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['payroll-runs'] });
    },
    onError: (err) =>
      toast({
        title: 'Calculation failed',
        description: err instanceof ApiClientError ? err.message : 'Error',
        variant: 'error',
      }),
  });

  const transitionMutation = useMutation({
    mutationFn: ({ runId, targetStatus }: { runId: string; targetStatus: string }) =>
      apiPost(`/payroll/runs/${runId}/transition`, { targetStatus }),
    onSuccess: (_d, vars) => {
      toast({ title: `Payroll moved to ${vars.targetStatus}`, variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['payroll-runs'] });
      void qc.invalidateQueries({ queryKey: ['payroll-periods'] });
    },
    onError: (err) =>
      toast({
        title: 'Transition rejected',
        description: err instanceof ApiClientError ? err.message : 'Error',
        variant: 'error',
      }),
  });

  const exportBankMutation = useMutation({
    mutationFn: (runId: string) =>
      apiPost<{ csvContent: string }>(`/payroll/runs/${runId}/mock-bank-export`),
    onSuccess: (res) => {
      setBankCsv(res.csvContent);
      toast({ title: 'Synthetic mock bank export generated', variant: 'success' });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Payroll Processing & Salary Structures</h2>
        <p className="text-sm text-slate-500">
          Idempotent payroll runs powered by Python Decimal engine (synthetic data only)
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Payroll Periods</CardTitle>
          <CardDescription>Create an idempotent payroll run for any open period</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {periods?.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3 text-sm">
              <div>
                <div className="font-semibold">
                  {p.name} <span className="font-mono text-xs text-slate-500">({p.code})</span>
                </div>
                <div className="text-xs text-slate-500">
                  {formatDate(p.startDate)} → {formatDate(p.endDate)} · Working days: {p.workingDays} · Pay date: {formatDate(p.payDate)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={p.status === 'CLOSED' ? 'secondary' : 'success'}>{p.status}</Badge>
                {p.status !== 'CLOSED' && hasPermission('payroll:create') && (
                  <Button size="sm" onClick={() => createRunMutation.mutate(p)}>
                    <Play className="mr-1.5 h-3.5 w-3.5" /> Initialize Run
                  </Button>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payroll Runs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {runs?.map((run) => (
            <div key={run.id} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{run.payrollPeriod.name}</span>
                    <Badge
                      variant={
                        run.status === 'FINALIZED'
                          ? 'success'
                          : run.status === 'FAILED'
                            ? 'destructive'
                            : 'default'
                      }
                    >
                      {run.status}
                    </Badge>
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Idempotency Key: <code>{run.idempotencyKey}</code> · Employees: {run.employeeCount}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(run.status === 'DRAFT' || run.status === 'FAILED') &&
                    hasPermission('payroll:calculate') && (
                      <Button size="sm" onClick={() => calculateMutation.mutate(run.id)}>
                        <Calculator className="mr-1.5 h-3.5 w-3.5" /> Calculate
                      </Button>
                    )}
                  {run.status === 'CALCULATED' && hasPermission('payroll:review') && (
                    <Button
                      size="sm"
                      onClick={() =>
                        transitionMutation.mutate({ runId: run.id, targetStatus: 'UNDER_REVIEW' })
                      }
                    >
                      Submit for Review
                    </Button>
                  )}
                  {run.status === 'UNDER_REVIEW' && hasPermission('payroll:approve') && (
                    <Button
                      size="sm"
                      onClick={() =>
                        transitionMutation.mutate({ runId: run.id, targetStatus: 'APPROVED' })
                      }
                    >
                      <CheckCircle className="mr-1.5 h-3.5 w-3.5" /> Approve
                    </Button>
                  )}
                  {run.status === 'APPROVED' && hasPermission('payroll:finalize') && (
                    <Button
                      size="sm"
                      onClick={() =>
                        transitionMutation.mutate({ runId: run.id, targetStatus: 'FINALIZED' })
                      }
                    >
                      Finalize & Issue Payslips
                    </Button>
                  )}
                  {(run.status === 'APPROVED' || run.status === 'FINALIZED') &&
                    hasPermission('payroll:export') && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => exportBankMutation.mutate(run.id)}
                      >
                        <Download className="mr-1.5 h-3.5 w-3.5" /> Mock Bank Export
                      </Button>
                    )}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-4 border-t pt-3 text-sm">
                <div>
                  <span className="text-xs text-slate-500">Total Gross</span>
                  <div className="font-semibold">{formatCurrency(run.totalGross)}</div>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Total Deductions</span>
                  <div className="font-semibold text-rose-700">
                    {formatCurrency(run.totalDeductions)}
                  </div>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Total Net</span>
                  <div className="font-bold text-emerald-700">{formatCurrency(run.totalNet)}</div>
                </div>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {structures && (
        <Card>
          <CardHeader>
            <CardTitle>Salary Structures & Configurable Components</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {structures.map((st) => (
              <div key={st.id} className="rounded border p-3 text-sm">
                <div className="font-semibold">
                  {st.name} <span className="font-mono text-xs text-slate-500">({st.code})</span>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {st.components.map((c) => (
                    <div key={c.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1.5 text-xs">
                      <span>
                        {c.name} ({c.componentType})
                      </span>
                      <span className="font-mono">
                        {c.calculationType === 'FIXED'
                          ? formatCurrency(c.defaultAmount)
                          : `${c.percentage}%`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Modal open={!!bankCsv} onClose={() => setBankCsv(null)} title="Synthetic Mock Bank File Export">
        <pre className="max-h-80 overflow-auto rounded bg-slate-950 p-3 text-xs text-emerald-300">
          {bankCsv}
        </pre>
      </Modal>
    </div>
  );
}
