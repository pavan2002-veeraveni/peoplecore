'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function ShiftsPage() {
  const { data: shifts } = useQuery({
    queryKey: ['shifts'],
    queryFn: () =>
      apiGet<
        Array<{
          id: string;
          code: string;
          name: string;
          startTime: string;
          endTime: string;
          isOvernight: boolean;
          isRotational: boolean;
          graceMinutes: number;
        }>
      >('/shifts'),
  });

  const { data: calendars } = useQuery({
    queryKey: ['holidays'],
    queryFn: () =>
      apiGet<
        Array<{
          id: string;
          name: string;
          year: number;
          holidays: Array<{ id: string; holidayDate: string; name: string }>;
        }>
      >('/holidays'),
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Shifts & Holiday Calendars</h2>
        <p className="text-sm text-slate-500">Day, rotational, and overnight shift configurations</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Configured Shifts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {shifts?.map((s) => (
              <div key={s.id} className="rounded border p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{s.name}</span>
                  <div className="flex gap-1">
                    {s.isOvernight && <Badge variant="warning">Overnight</Badge>}
                    {s.isRotational && <Badge variant="default">Rotational</Badge>}
                  </div>
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Code: {s.code} · Window: {s.startTime} → {s.endTime} · Grace: {s.graceMinutes}m
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Holiday Calendars</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {calendars?.map((cal) => (
              <div key={cal.id} className="space-y-2">
                <div className="text-sm font-semibold">{cal.name}</div>
                {cal.holidays.map((h) => (
                  <div key={h.id} className="flex justify-between rounded border px-3 py-2 text-sm">
                    <span>{h.name}</span>
                    <span className="font-mono text-xs text-slate-500">{formatDate(h.holidayDate)}</span>
                  </div>
                ))}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
