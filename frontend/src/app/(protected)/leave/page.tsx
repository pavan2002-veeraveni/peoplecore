'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiGet, apiGetPaged, apiPost, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';

interface LeaveBalance {
  id: string;
  allocatedDays: string;
  carriedOverDays: string;
  usedDays: string;
  pendingDays: string;
  availableDays: number;
  leaveType: { id: string; code: string; name: string; isPaid: boolean };
}

interface LeaveRequestRow {
  id: string;
  startDate: string;
  endDate: string;
  totalDays: string;
  reason: string;
  status: string;
  employee: { id: string; employeeCode: string; firstName: string; lastName: string };
  leaveType: { code: string; name: string };
}

export default function LeavePage() {
  const { user, hasPermission } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const canApprove = hasPermission('leave:approve_team', 'leave:approve_all');

  const [applyOpen, setApplyOpen] = React.useState(false);
  const [form, setForm] = React.useState({
    leaveTypeId: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  const { data: balances } = useQuery({
    queryKey: ['leave-balances'],
    queryFn: () => apiGet<LeaveBalance[]>('/leave/balances'),
  });

  const { data: types } = useQuery({
    queryKey: ['leave-types'],
    queryFn: () => apiGet<Array<{ id: string; code: string; name: string }>>('/leave/types'),
  });

  const { data: requests } = useQuery({
    queryKey: ['leave-requests'],
    queryFn: () => apiGetPaged<LeaveRequestRow[]>('/leave/requests?limit=30'),
  });

  const applyMutation = useMutation({
    mutationFn: () => apiPost('/leave/requests', form),
    onSuccess: () => {
      toast({ title: 'Leave request submitted', variant: 'success' });
      setApplyOpen(false);
      setForm({ ...form, reason: '' });
      void qc.invalidateQueries({ queryKey: ['leave-requests'] });
      void qc.invalidateQueries({ queryKey: ['leave-balances'] });
    },
    onError: (err) =>
      toast({
        title: 'Leave request rejected',
        description: err instanceof ApiClientError ? err.message : 'Error',
        variant: 'error',
      }),
  });

  const decideMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiPost(`/leave/requests/${id}/decide`, { decision }),
    onSuccess: () => {
      toast({ title: 'Leave decision recorded', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['leave-requests'] });
      void qc.invalidateQueries({ queryKey: ['leave-balances'] });
    },
    onError: (err) =>
      toast({
        title: 'Decision failed',
        description: err instanceof ApiClientError ? err.message : 'Error',
        variant: 'error',
      }),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiPost(`/leave/requests/${id}/cancel`),
    onSuccess: () => {
      toast({ title: 'Leave cancelled and balance restored', variant: 'success' });
      void qc.invalidateQueries({ queryKey: ['leave-requests'] });
      void qc.invalidateQueries({ queryKey: ['leave-balances'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Leave Management</h2>
          <p className="text-sm text-slate-500">
            Transactional leave balances, overlap protection, and multi-level approvals
          </p>
        </div>
        <Button onClick={() => setApplyOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Apply for Leave
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {balances?.map((b) => (
          <Card key={b.id}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-sm">
                <span>{b.leaveType.name}</span>
                <Badge variant={b.leaveType.isPaid ? 'default' : 'secondary'}>
                  {b.leaveType.code}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-slate-900">{b.availableDays} days</div>
              <p className="mt-1 text-xs text-slate-500">
                Allocated {b.allocatedDays} · Used {b.usedDays} · Pending {b.pendingDays}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Leave Requests</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4">Employee</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2 pr-4">Dates</th>
                  <th className="py-2 pr-4">Days</th>
                  <th className="py-2 pr-4">Reason</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {requests?.data.map((req) => (
                  <tr key={req.id}>
                    <td className="py-2.5 pr-4">
                      {req.employee.firstName} {req.employee.lastName}
                    </td>
                    <td className="py-2.5 pr-4">{req.leaveType.name}</td>
                    <td className="py-2.5 pr-4 text-xs">
                      {formatDate(req.startDate)} → {formatDate(req.endDate)}
                    </td>
                    <td className="py-2.5 pr-4">{req.totalDays}</td>
                    <td className="py-2.5 pr-4 max-w-xs truncate text-xs text-slate-600">{req.reason}</td>
                    <td className="py-2.5 pr-4">
                      <Badge
                        variant={
                          req.status === 'APPROVED'
                            ? 'success'
                            : req.status === 'REJECTED' || req.status === 'CANCELLED'
                              ? 'destructive'
                              : 'warning'
                        }
                      >
                        {req.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right space-x-1">
                      {canApprove &&
                        req.status === 'PENDING' &&
                        req.employee.id !== user?.employee?.id && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => decideMutation.mutate({ id: req.id, decision: 'APPROVED' })}
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => decideMutation.mutate({ id: req.id, decision: 'REJECTED' })}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                      {req.employee.id === user?.employee?.id &&
                        (req.status === 'PENDING' || req.status === 'APPROVED') && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => cancelMutation.mutate(req.id)}
                          >
                            Cancel
                          </Button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Modal open={applyOpen} onClose={() => setApplyOpen(false)} title="Apply for Leave">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            applyMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <Label>Leave Type</Label>
            <Select
              required
              value={form.leaveTypeId}
              onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}
            >
              <option value="">Select leave type</option>
              {types?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.code})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Start Date</Label>
              <Input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              />
            </div>
            <div>
              <Label>End Date</Label>
              <Input
                type="date"
                required
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>Reason</Label>
            <Input
              required
              minLength={4}
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="Personal travel / medical appointment..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setApplyOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={applyMutation.isPending}>
              {applyMutation.isPending ? 'Submitting...' : 'Submit Leave'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
