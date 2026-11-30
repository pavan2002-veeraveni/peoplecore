'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiGet, apiPost } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';

export default function PerformancePage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [selfOpen, setSelfOpen] = React.useState(false);
  const [selfSummary, setSelfSummary] = React.useState('');
  const [selfRating, setSelfRating] = React.useState('4.5');

  const { data: cycles } = useQuery({
    queryKey: ['perf-cycles'],
    queryFn: () =>
      apiGet<Array<{ id: string; name: string; startDate: string; endDate: string; status: string }>>(
        '/performance/cycles'
      ),
  });

  const { data: goals } = useQuery({
    queryKey: ['perf-goals'],
    queryFn: () =>
      apiGet<
        Array<{
          id: string;
          title: string;
          kpiMetric: string;
          targetValue: string;
          currentValue: string;
          employee: { firstName: string; lastName: string };
        }>
      >('/performance/goals'),
  });

  const { data: reviews } = useQuery({
    queryKey: ['perf-reviews'],
    queryFn: () =>
      apiGet<
        Array<{
          id: string;
          status: string;
          selfRating?: string;
          managerRating?: string;
          finalRating?: string;
          selfSummary?: string;
          employee: { firstName: string; lastName: string };
          cycle: { name: string };
        }>
      >('/performance/reviews'),
  });

  const selfMutation = useMutation({
    mutationFn: () =>
      apiPost('/performance/reviews/self-assessment', {
        cycleId: cycles?.[0]?.id,
        selfSummary,
        selfRating: Number(selfRating),
      }),
    onSuccess: () => {
      toast({ title: 'Self-assessment submitted', variant: 'success' });
      setSelfOpen(false);
      void qc.invalidateQueries({ queryKey: ['perf-reviews'] });
    },
  });

  const managerMutation = useMutation({
    mutationFn: (id: string) =>
      apiPost(`/performance/reviews/${id}/manager-assessment`, {
        managerSummary: 'Consistent delivery and collaboration across cycle KPIs.',
        managerRating: 4.5,
        finalRating: 4.5,
        ratingLabel: 'EXCEEDS_EXPECTATIONS',
      }),
    onSuccess: () => {
      toast({ title: 'Manager review completed', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['perf-reviews'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Performance Management</h2>
          <p className="text-sm text-slate-500">Review cycles, KPI goals, self-assessments, and ratings</p>
        </div>
        {cycles?.length ? (
          <Button onClick={() => setSelfOpen(true)}>Submit Self-Assessment</Button>
        ) : null}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Active Review Cycles</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {cycles?.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded border p-3 text-sm">
                <div>
                  <div className="font-semibold">{c.name}</div>
                  <div className="text-xs text-slate-500">
                    {formatDate(c.startDate)} → {formatDate(c.endDate)}
                  </div>
                </div>
                <Badge variant="success">{c.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Goals & KPI Tracking</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {goals?.map((g) => (
              <div key={g.id} className="rounded border p-3 text-sm">
                <div className="font-semibold">{g.title}</div>
                <div className="text-xs text-slate-500">
                  {g.employee.firstName} {g.employee.lastName} · {g.kpiMetric}: {g.currentValue} /{' '}
                  {g.targetValue}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Performance Reviews</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {!reviews?.length ? (
            <p className="text-sm text-slate-500">No reviews submitted yet.</p>
          ) : (
            reviews.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
                <div>
                  <div className="font-semibold">
                    {r.employee.firstName} {r.employee.lastName} — {r.cycle.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    Self: {r.selfRating ?? '—'} · Manager: {r.managerRating ?? '—'} · Final:{' '}
                    {r.finalRating ?? '—'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge>{r.status}</Badge>
                  {hasPermission('performance:review_team', 'performance:manage_cycles') &&
                    r.status === 'MANAGER_REVIEW' && (
                      <Button size="sm" onClick={() => managerMutation.mutate(r.id)}>
                        Complete Manager Review
                      </Button>
                    )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Modal open={selfOpen} onClose={() => setSelfOpen(false)} title="Self-Assessment">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            selfMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <Label>Self Rating (1-5)</Label>
            <Input
              type="number"
              step="0.1"
              min="1"
              max="5"
              required
              value={selfRating}
              onChange={(e) => setSelfRating(e.target.value)}
            />
          </div>
          <div>
            <Label>Self Summary</Label>
            <Input
              required
              minLength={10}
              value={selfSummary}
              onChange={(e) => setSelfSummary(e.target.value)}
              placeholder="Delivered key Q4 reliability milestones..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSelfOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Submit Assessment</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
