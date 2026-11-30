'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye } from 'lucide-react';
import { apiDownloadBlob, apiGet } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';

interface PayslipRow {
  id: string;
  payslipNumber: string;
  periodCode: string;
  payDate: string;
  currency: string;
  grossPay: string;
  totalDeductions: string;
  netPay: string;
  employee: { employeeCode: string; firstName: string; lastName: string };
  items: Array<{ id: string; itemType: string; code: string; label: string; amount: string }>;
}

export default function PayslipsPage() {
  const { toast } = useToast();
  const [selected, setSelected] = React.useState<PayslipRow | null>(null);

  const { data: payslips, isLoading } = useQuery({
    queryKey: ['payslips'],
    queryFn: () => apiGet<PayslipRow[]>('/payslips'),
  });

  const handleDownloadPdf = async (slip: PayslipRow) => {
    try {
      await apiDownloadBlob(`/payslips/${slip.id}/pdf`, `${slip.payslipNumber}.pdf`);
      toast({ title: 'PDF payslip downloaded', variant: 'success' });
    } catch {
      toast({ title: 'Unable to download PDF', variant: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Payslips</h2>
        <p className="text-sm text-slate-500">
          Resource-protected payslip breakdown and PDF statements
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Issued Payslips</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-sm text-slate-500">Loading payslips...</div>
          ) : !payslips?.length ? (
            <div className="py-6 text-center text-sm text-slate-500">
              No finalized payslips issued for your scope yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase text-slate-500">
                    <th className="py-2 pr-4">Payslip #</th>
                    <th className="py-2 pr-4">Employee</th>
                    <th className="py-2 pr-4">Period</th>
                    <th className="py-2 pr-4">Pay Date</th>
                    <th className="py-2 pr-4">Gross</th>
                    <th className="py-2 pr-4">Deductions</th>
                    <th className="py-2 pr-4">Net Pay</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {payslips.map((slip) => (
                    <tr key={slip.id}>
                      <td className="py-2.5 pr-4 font-mono text-xs">{slip.payslipNumber}</td>
                      <td className="py-2.5 pr-4">
                        {slip.employee.firstName} {slip.employee.lastName}
                      </td>
                      <td className="py-2.5 pr-4">{slip.periodCode}</td>
                      <td className="py-2.5 pr-4 text-xs">{formatDate(slip.payDate)}</td>
                      <td className="py-2.5 pr-4">{formatCurrency(slip.grossPay, slip.currency)}</td>
                      <td className="py-2.5 pr-4 text-rose-700">
                        {formatCurrency(slip.totalDeductions, slip.currency)}
                      </td>
                      <td className="py-2.5 pr-4 font-semibold text-emerald-700">
                        {formatCurrency(slip.netPay, slip.currency)}
                      </td>
                      <td className="py-2.5 text-right space-x-1">
                        <Button size="sm" variant="outline" onClick={() => setSelected(slip)}>
                          <Eye className="mr-1 h-3.5 w-3.5" /> View
                        </Button>
                        <Button size="sm" onClick={() => void handleDownloadPdf(slip)}>
                          <Download className="mr-1 h-3.5 w-3.5" /> PDF
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Payslip ${selected.payslipNumber}` : 'Payslip'}
      >
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="flex justify-between text-xs text-slate-500">
              <span>
                {selected.employee.firstName} {selected.employee.lastName} (
                {selected.employee.employeeCode})
              </span>
              <span>Pay Date: {formatDate(selected.payDate)}</span>
            </div>

            <div>
              <h4 className="mb-1.5 font-semibold text-slate-800">Earnings</h4>
              <div className="space-y-1">
                {selected.items
                  .filter((i) => i.itemType === 'EARNING')
                  .map((i) => (
                    <div key={i.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1">
                      <span>{i.label}</span>
                      <span>{formatCurrency(i.amount, selected.currency)}</span>
                    </div>
                  ))}
              </div>
            </div>

            <div>
              <h4 className="mb-1.5 font-semibold text-slate-800">Deductions</h4>
              <div className="space-y-1">
                {selected.items
                  .filter((i) => i.itemType === 'DEDUCTION')
                  .map((i) => (
                    <div key={i.id} className="flex justify-between rounded bg-rose-50/50 px-2.5 py-1">
                      <span>{i.label}</span>
                      <span className="text-rose-700">
                        -{formatCurrency(i.amount, selected.currency)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>

            <div className="flex justify-between border-t pt-3 text-base font-bold">
              <span>Net Pay</span>
              <span className="text-emerald-700">
                {formatCurrency(selected.netPay, selected.currency)}
              </span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
