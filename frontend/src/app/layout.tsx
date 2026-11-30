import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: 'PeopleCore HRMS — Enterprise Lifecycle, Attendance, Leave & Payroll',
  description:
    'Enterprise-grade Employee Lifecycle, Attendance, Leave & Payroll Management Platform',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
