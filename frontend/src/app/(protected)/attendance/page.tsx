'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Coffee, LogIn, LogOut } from 'lucide-react';
import { apiGet, apiGetPaged, apiPost, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';

interface AttendanceRow {
  id: string;
  attendanceDate: string;
  clockInAt?: string | null;
  clockOutAt?: string | null;
  breakMinutes: number;
  workedMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  status: string;
  employee: { employeeCode: string; firstName: string; lastName: string };
  shift?: { name: string; isOvernight: boolean } | null;
}

interface CorrectionRow {
  id: string;
  reason: string;
  status: string;
  employee: { employeeCode: string; firstName: string; lastName: string };
  attendanceRecord: { attendanceDate: string };
}

export default function AttendancePage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const canApprove = hasPermission('attendance:approve_correction');

  const [corrRecordId, setCorrRecordId] = React.useState<string | null>(null);
  const [corrReason, setCorrReason] = React.useState('');

  const { data: records } = useQuery({
    queryKey: ['attendance'],
    queryFn: () => apiGetPaged<AttendanceRow[]>('/attendance?limit=30'),
  });

  const { data: corrections } = useQuery({
    queryKey: ['attendance-corrections'],
    queryFn: () => apiGet<CorrectionRow[]>('/attendance/corrections'),
  });

  const clockMutation = useMutation({
    mutationFn: (endpoint: string) =>
      apiPost(endpoint, { idempotencyKey: `${endpoint}-${Date.now()}` }),
    onSuccess: (_d, endpoint) => {
      toast({ title: `Recorded ${endpoint.split('/').pop()}`, variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (err) =>
      toast({
        title: 'Attendance event rejected',
        description: err instanceof ApiClientError ? err.message : 'Failed',
        variant: 'error',
      }),
  });

  const corrMutation = useMutation({
    mutationFn: () =>
      apiPost('/attendance/corrections', {
        attendanceRecordId: corrRecordId,
        reason: corrReason,
      }),
    onSuccess: () => {
      toast({ title: 'Correction request submitted', variant: 'success' });
      setCorrRecordId(null);
      setCorrReason('');
      void qc.invalidateQueries({ queryKey: ['attendance-corrections'] });
    },
  });

  const reviewCorrMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiPost(`/attendance/corrections/${id}/review`, { decision }),
    onSuccess: () => {
      toast({ title: 'Correction reviewed', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['attendance-corrections'] });
      void qc.invalidateQueries({ queryKey: ['attendance'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Attendance & Time Tracking</h2>
          <p className="text-sm text-slate-500">
            Timezone-aware clock events, overnight shift support, breaks, and regularizations
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => clockMutation.mutate('/attendance/clock-in')}>
            <LogIn className="mr-1.5 h-4 w-4" /> Clock In
          </Button>
          <Button variant="outline" onClick={() => clockMutation.mutate('/attendance/break-start')}>
            <Coffee className="mr-1.5 h-4 w-4" /> Start Break
          </Button>
          <Button variant="outline" onClick={() => clockMutation.mutate('/attendance/break-end')}>
            End Break
          </Button>
          <Button variant="secondary" onClick={() => clockMutation.mutate('/attendance/clock-out')}>
            <LogOut className="mr-1.5 h-4 w-4" /> Clock Out
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Attendance Records</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Employee</th>
                  <th className="py-2 pr-4">Shift</th>
                  <th className="py-2 pr-4">Clock In / Out</th>
                  <th className="py-2 pr-4">Worked / OT</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Correction</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {records?.data.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-4 font-mono text-xs">{formatDate(r.attendanceDate)}</td>
                    <td className="py-2.5 pr-4">
                      {r.employee.firstName} {r.employee.lastName}
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      {r.shift?.name ?? 'Default'}
                      {r.shift?.isOvernight && (
                        <Badge className="ml-1.5" variant="secondary">
                          Overnight
                        </Badge>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      {r.clockInAt ? new Date(r.clockInAt).toLocaleTimeString() : '—'} →{' '}
                      {r.clockOutAt ? new Date(r.clockOutAt).toLocaleTimeString() : '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      {Math.floor(r.workedMinutes / 60)}h {r.workedMinutes % 60}m
                      {r.overtimeMinutes > 0 && (
                        <span className="ml-1 text-blue-600">(+{r.overtimeMinutes}m OT)</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">
                      <Badge
                        variant={
                          r.status === 'PRESENT' || r.status === 'REGULARIZED'
                            ? 'success'
                            : r.status === 'ABSENT'
                              ? 'destructive'
                              : 'warning'
                        }
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setCorrRecordId(r.id)}
                      >
                        Request Fix
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Attendance Correction Requests</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {!corrections?.length ? (
            <p className="text-sm text-slate-500">No correction requests.</p>
          ) : (
            corrections.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
                <div>
                  <span className="font-semibold">
                    {c.employee.firstName} {c.employee.lastName}
                  </span>{' '}
                  ({formatDate(c.attendanceRecord.attendanceDate)}) — {c.reason}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={c.status === 'APPROVED' ? 'success' : c.status === 'REJECTED' ? 'destructive' : 'warning'}>
                    {c.status}
                  </Badge>
                  {canApprove && c.status === 'PENDING' && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => reviewCorrMutation.mutate({ id: c.id, decision: 'APPROVED' })}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => reviewCorrMutation.mutate({ id: c.id, decision: 'REJECTED' })}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Modal open={!!corrRecordId} onClose={() => setCorrRecordId(null)} title="Request Attendance Correction">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            corrMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <Label>Reason</Label>
            <Input
              required
              minLength={5}
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder="Forgot to clock out after overnight shift..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCorrRecordId(null)}>
              Cancel
            </Button>
            <Button type="submit">Submit Correction</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
