'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  Award,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  Clock,
  DollarSign,
  FileText,
  FolderLock,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permissions?: string[];
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  {
    href: '/employees',
    label: 'Employees',
    icon: Users,
    permissions: ['employee:read_self', 'employee:read_team', 'employee:read_all', 'employee:read_payroll_summary'],
  },
  {
    href: '/organization',
    label: 'Organization',
    icon: Building2,
    permissions: ['organization:read', 'organization:manage'],
  },
  {
    href: '/onboarding',
    label: 'Onboarding',
    icon: CheckSquare,
    permissions: ['onboarding:manage', 'employee:read_self'],
  },
  {
    href: '/attendance',
    label: 'Attendance',
    icon: Clock,
    permissions: ['attendance:read_self', 'attendance:read_team', 'attendance:read_all'],
  },
  {
    href: '/shifts',
    label: 'Shifts & Holidays',
    icon: CalendarClock,
    permissions: ['shift:read_self', 'shift:manage'],
  },
  {
    href: '/leave',
    label: 'Leave',
    icon: CalendarDays,
    permissions: ['leave:read_self', 'leave:read_team', 'leave:read_all'],
  },
  {
    href: '/payroll',
    label: 'Payroll',
    icon: DollarSign,
    permissions: ['payroll:read', 'salary:read_all'],
  },
  {
    href: '/payslips',
    label: 'Payslips',
    icon: FileText,
    permissions: ['payslip:read_self', 'payslip:read_all'],
  },
  {
    href: '/performance',
    label: 'Performance',
    icon: Award,
    permissions: ['performance:read_self', 'performance:read_team', 'performance:read_all'],
  },
  {
    href: '/documents',
    label: 'Documents',
    icon: FolderLock,
    permissions: ['document:read_self', 'document:read_all'],
  },
  {
    href: '/analytics',
    label: 'Analytics',
    icon: BarChart3,
    permissions: ['analytics:read_all', 'analytics:read_team', 'analytics:read_payroll'],
  },
  {
    href: '/admin',
    label: 'Administration',
    icon: ShieldCheck,
    permissions: ['user:manage', 'audit:read', 'integration:manage', 'job:manage', 'organization:settings'],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout, hasPermission } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const visibleNav = React.useMemo(() => {
    if (!user) return [];
    const roles = user.roles || [];
    const isAdmin = roles.includes('ADMINISTRATOR');
    const isHr = roles.includes('HR_OFFICER');
    const isPayroll = roles.includes('PAYROLL_SPECIALIST');
    const isManager = roles.includes('MANAGER');
    const isPureEmployee = !isAdmin && !isHr && !isPayroll && !isManager;

    const items: Array<{
      href: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
    }> = [];

    // 1. Dashboard
    items.push({
      href: '/dashboard',
      label: isPureEmployee ? 'My Dashboard' : isManager ? 'Team Dashboard' : 'Dashboard',
      icon: LayoutDashboard,
    });

    // 2. Administration (Admin only)
    if (isAdmin) {
      items.push({
        href: '/admin',
        label: 'Administration',
        icon: ShieldCheck,
      });
    }

    // 3. Employees / My Team (Manager, HR, Admin, Payroll)
    if (isAdmin || isHr) {
      items.push({
        href: '/employees',
        label: 'Employees',
        icon: Users,
      });
    } else if (isManager) {
      items.push({
        href: '/employees',
        label: 'My Team',
        icon: Users,
      });
    } else if (isPayroll) {
      items.push({
        href: '/employees',
        label: 'Compensation',
        icon: Users,
      });
    }

    // 4. Organization (Admin, HR, Manager)
    if (isAdmin || isHr || isManager) {
      items.push({
        href: '/organization',
        label: 'Organization',
        icon: Building2,
      });
    }

    // 5. Onboarding (Admin, HR)
    if (isAdmin || isHr) {
      items.push({
        href: '/onboarding',
        label: 'Onboarding',
        icon: CheckSquare,
      });
    }

    // 6. Attendance
    items.push({
      href: '/attendance',
      label: isPureEmployee ? 'My Attendance' : isManager ? 'Team Attendance' : 'Attendance',
      icon: Clock,
    });

    // 7. Shifts & Holidays (Admin, HR, Manager)
    if (isAdmin || isHr || isManager) {
      items.push({
        href: '/shifts',
        label: 'Shifts & Holidays',
        icon: CalendarClock,
      });
    }

    // 8. Leave
    items.push({
      href: '/leave',
      label: isPureEmployee ? 'My Leave' : isManager ? 'Leave Approvals' : 'Leave',
      icon: CalendarDays,
    });

    // 9. Payroll (Payroll, Admin)
    if (isPayroll || isAdmin) {
      items.push({
        href: '/payroll',
        label: 'Payroll',
        icon: DollarSign,
      });
    }

    // 10. Payslips (Employee, Payroll, HR, Admin)
    items.push({
      href: '/payslips',
      label: isPureEmployee ? 'My Payslips' : 'Payslips',
      icon: FileText,
    });

    // 11. Performance
    items.push({
      href: '/performance',
      label: isPureEmployee ? 'My Goals' : isManager ? 'Team Reviews' : 'Performance',
      icon: Award,
    });

    // 12. Documents
    items.push({
      href: '/documents',
      label: isPureEmployee ? 'My Documents' : 'Documents',
      icon: FolderLock,
    });

    // 13. Analytics (Manager, HR, Payroll, Admin)
    if (isManager || isHr || isPayroll || isAdmin) {
      items.push({
        href: '/analytics',
        label: isManager ? 'Team Analytics' : isPayroll ? 'Payroll Analytics' : 'Analytics',
        icon: BarChart3,
      });
    }

    return items;
  }, [user]);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <div className="flex h-16 items-center gap-2.5 border-b border-slate-800 px-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 font-bold text-white">
          PC
        </div>
        <div>
          <div className="text-sm font-semibold tracking-tight">PeopleCore</div>
          <div className="text-[11px] text-slate-400">Enterprise HRMS</div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-4 text-xs text-slate-400">
        <div className="flex items-center gap-1.5 text-emerald-400">
          <Activity className="h-3.5 w-3.5" />
          <span>Synthetic Sandbox Mode</span>
        </div>
        <div className="mt-1 truncate">{user?.organization?.timezone ?? 'UTC'}</div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden w-64 shrink-0 md:block">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-64">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation"
            className="flex-1 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Toggle menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
            <div>
              <h1 className="text-sm font-semibold text-slate-900 sm:text-base">
                {user?.organization?.name ?? 'PeopleCore HRMS'}
              </h1>
              <p className="hidden text-xs text-slate-500 sm:block">
                Employee Lifecycle, Attendance, Leave & Payroll Platform
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <div className="text-xs font-semibold text-slate-900">
                {user?.employee
                  ? `${user.employee.firstName} ${user.employee.lastName}`
                  : user?.email}
              </div>
              <div className="flex items-center justify-end gap-1">
                {user?.roles.map((r) => (
                  <Badge key={r} variant="default" className="px-1.5 py-0 text-[10px]">
                    {r}
                  </Badge>
                ))}
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => void logout()}>
              <LogOut className="mr-1.5 h-3.5 w-3.5" />
              Sign out
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
