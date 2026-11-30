'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle } from 'lucide-react';
import { apiGet, apiPatch } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';

interface OnboardingRecord {
  id: string;
  joiningDate: string;
  status: string;
  employee: { employeeCode: string; firstName: string; lastName: string };
  template: { name: string };
  taskAssignments: Array<{
    id: string;
    title: string;
    category: string;
    dueDate: string;
    status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED';
  }>;
}

export default function OnboardingPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: onboardings, isLoading } = useQuery({
    queryKey: ['onboarding'],
    queryFn: () => apiGet<OnboardingRecord[]>('/onboarding'),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiPatch(`/onboarding/tasks/${id}`, { status }),
    onSuccess: () => {
      toast({ title: 'Onboarding checklist updated', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['onboarding'] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Employee Onboarding</h2>
        <p className="text-sm text-slate-500">New-hire checklists, task assignments, and completion tracking</p>
      </div>

      {isLoading ? (
        <div className="text-sm text-slate-500">Loading onboarding workflows...</div>
      ) : !onboardings?.length ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-slate-500">
            No active onboarding checklists assigned to your scope.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6">
          {onboardings.map((ob) => {
            const done = ob.taskAssignments.filter((t) => t.status === 'COMPLETED').length;
            const total = ob.taskAssignments.length || 1;
            const pct = Math.round((done / total) * 100);
            return (
              <Card key={ob.id}>
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle>
                      {ob.employee.firstName} {ob.employee.lastName} ({ob.employee.employeeCode})
                    </CardTitle>
                    <p className="mt-1 text-xs text-slate-500">
                      {ob.template.name} · Joining Date: {formatDate(ob.joiningDate)}
                    </p>
                  </div>
                  <Badge variant={ob.status === 'COMPLETED' ? 'success' : 'warning'}>
                    {ob.status} ({pct}%)
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full bg-blue-600 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-3 space-y-2">
                    {ob.taskAssignments.map((task) => {
                      const isDone = task.status === 'COMPLETED';
                      return (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() =>
                            toggleMutation.mutate({
                              id: task.id,
                              status: isDone ? 'PENDING' : 'COMPLETED',
                            })
                          }
                          className="flex w-full items-center justify-between rounded border px-3 py-2 text-left text-sm hover:bg-slate-50"
                        >
                          <div className="flex items-center gap-2.5">
                            {isDone ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <Circle className="h-4 w-4 text-slate-400" />
                            )}
                            <span className={isDone ? 'line-through text-slate-400' : 'text-slate-900'}>
                              {task.title}
                            </span>
                          </div>
                          <span className="text-xs text-slate-500">
                            {task.category} · Due {formatDate(task.dueDate)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
