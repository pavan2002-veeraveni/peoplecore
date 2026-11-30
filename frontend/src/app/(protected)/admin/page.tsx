'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { apiGet, apiGetPaged, apiPost } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';

export default function AdminPage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const { data: users } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () =>
      apiGetPaged<
        Array<{ id: string; email: string; isActive: boolean; roles: string[] }>
      >('/users?limit=20'),
    enabled: hasPermission('user:manage'),
  });

  const { data: audits } = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () =>
      apiGetPaged<
        Array<{
          id: string;
          action: string;
          resourceType: string;
          actorRole: string;
          outcome: string;
          createdAt: string;
        }>
      >('/audit?limit=25'),
    enabled: hasPermission('audit:read'),
  });

  const { data: jobs } = useQuery({
    queryKey: ['admin-jobs'],
    queryFn: () =>
      apiGet<
        Array<{ id: string; jobName: string; status: string; attempts: number; lastError?: string }>
      >('/jobs'),
    enabled: hasPermission('job:manage'),
  });

  const { data: events } = useQuery({
    queryKey: ['admin-integrations'],
    queryFn: () =>
      apiGet<
        Array<{
          id: string;
          eventType: string;
          status: string;
          attempts: number;
          integrationConfig: { provider: string; mode: string };
        }>
      >('/integrations/events'),
    enabled: hasPermission('integration:manage'),
  });

  const recoverJob = useMutation({
    mutationFn: (id: string) => apiPost(`/jobs/${id}/recover`),
    onSuccess: () => {
      toast({ title: 'Background job recovered', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['admin-jobs'] });
    },
  });

  const triggerSweep = useMutation({
    mutationFn: () => apiPost('/jobs/trigger', { jobName: 'DOCUMENT_EXPIRY_SCAN' }),
    onSuccess: () => {
      toast({ title: 'Document expiry scan completed', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['admin-jobs'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">System Administration</h2>
          <p className="text-sm text-slate-500">
            Users, roles, immutable audit trail, sandbox integrations, and background jobs
          </p>
        </div>
        {hasPermission('job:manage') && (
          <Button size="sm" onClick={() => triggerSweep.mutate()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Run Document Expiry Job
          </Button>
        )}
      </div>

      {users && (
        <Card>
          <CardHeader>
            <CardTitle>Users & Assigned Roles</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {users.data.map((u) => (
              <div key={u.id} className="flex items-center justify-between rounded border p-2.5 text-sm">
                <span>{u.email}</span>
                <div className="flex items-center gap-2">
                  {u.roles.map((r) => (
                    <Badge key={r}>{r}</Badge>
                  ))}
                  <Badge variant={u.isActive ? 'success' : 'destructive'}>
                    {u.isActive ? 'ACTIVE' : 'DISABLED'}
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {jobs && (
        <Card>
          <CardHeader>
            <CardTitle>Background & Scheduled Jobs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {!jobs.length ? (
              <p className="text-sm text-slate-500">No background jobs recorded yet.</p>
            ) : (
              jobs.map((j) => (
                <div key={j.id} className="flex items-center justify-between rounded border p-2.5 text-sm">
                  <div>
                    <span className="font-semibold">{j.jobName}</span>
                    <span className="ml-2 text-xs text-slate-500">Attempts: {j.attempts}</span>
                    {j.lastError && <div className="text-xs text-red-600">{j.lastError}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={j.status === 'COMPLETED' ? 'success' : 'destructive'}>
                      {j.status}
                    </Badge>
                    {(j.status === 'FAILED' || j.status === 'DEAD_LETTER') && (
                      <Button size="sm" variant="outline" onClick={() => recoverJob.mutate(j.id)}>
                        Recover
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {events && (
        <Card>
          <CardHeader>
            <CardTitle>Sandbox Integration Events</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {!events.length ? (
              <p className="text-sm text-slate-500">No integration events recorded yet.</p>
            ) : (
              events.map((e) => (
                <div key={e.id} className="flex items-center justify-between rounded border p-2.5 text-sm">
                  <span>
                    {e.integrationConfig.provider} — {e.eventType}
                  </span>
                  <Badge variant={e.status === 'SUCCEEDED' ? 'success' : 'warning'}>
                    {e.status}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {audits && (
        <Card>
          <CardHeader>
            <CardTitle>Audit Logs (Immutable Trail)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b uppercase text-slate-500">
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Resource</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {audits.data.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-mono">{new Date(a.createdAt).toLocaleString()}</td>
                      <td className="py-2 pr-3 font-semibold">{a.action}</td>
                      <td className="py-2 pr-3">{a.resourceType}</td>
                      <td className="py-2 pr-3">{a.actorRole}</td>
                      <td className="py-2">
                        <Badge
                          variant={
                            a.outcome === 'SUCCESS'
                              ? 'success'
                              : a.outcome === 'DENIED'
                                ? 'destructive'
                                : 'warning'
                          }
                        >
                          {a.outcome}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
