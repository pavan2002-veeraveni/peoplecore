import PDFDocument from 'pdfkit';

export interface PayslipPdfData {
  payslipNumber: string;
  periodCode: string;
  payDate: Date;
  currency: string;
  employeeName: string;
  employeeCode: string;
  departmentName?: string;
  grossPay: string;
  totalDeductions: string;
  netPay: string;
  earnings: Array<{ label: string; code: string; amount: string }>;
  deductions: Array<{ label: string; code: string; amount: string }>;
}

export async function generatePayslipPdfBuffer(data: PayslipPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).font('Helvetica-Bold').text('PeopleCore HRMS — Payslip');
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica').fillColor('#555555')
      .text('Synthetic Educational Payroll Statement — Non-Negotiable');
    doc.fillColor('#000000').moveDown(1);

    doc.fontSize(11).font('Helvetica-Bold').text(`Payslip #: ${data.payslipNumber}`);
    doc.font('Helvetica')
      .text(`Period: ${data.periodCode}   |   Pay Date: ${data.payDate.toISOString().slice(0, 10)}`)
      .text(`Employee: ${data.employeeName} (${data.employeeCode})`)
      .text(`Department: ${data.departmentName ?? 'N/A'}   |   Currency: ${data.currency}`);

    doc.moveDown(1);
    doc.fontSize(12).font('Helvetica-Bold').text('Earnings');
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica');
    for (const e of data.earnings) {
      doc.text(`${e.label} (${e.code})`, 48, doc.y, { continued: true })
        .text(`${data.currency} ${e.amount}`, { align: 'right' });
    }

    doc.moveDown(0.8);
    doc.fontSize(12).font('Helvetica-Bold').text('Deductions');
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica');
    if (data.deductions.length === 0) {
      doc.text('No deductions', 48);
    } else {
      for (const d of data.deductions) {
        doc.text(`${d.label} (${d.code})`, 48, doc.y, { continued: true })
          .text(`${data.currency} ${d.amount}`, { align: 'right' });
      }
    }

    doc.moveDown(1.2);
    doc.fontSize(12).font('Helvetica-Bold')
      .text(`Gross Pay: ${data.currency} ${data.grossPay}`)
      .text(`Total Deductions: ${data.currency} ${data.totalDeductions}`)
      .text(`Net Pay: ${data.currency} ${data.netPay}`);

    doc.end();
  });
}
