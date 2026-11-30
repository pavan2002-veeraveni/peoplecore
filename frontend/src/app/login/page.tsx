'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { ApiClientError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';

const loginSchema = z.object({
  email: z.string().email('Enter a valid work email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginValues = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  { role: 'ADMINISTRATOR', email: 'admin@peoplecore.local', name: 'Elena Vance' },
  { role: 'HR_OFFICER', email: 'hr@peoplecore.local', name: 'Marcus Chen' },
  { role: 'PAYROLL_SPECIALIST', email: 'payroll@peoplecore.local', name: 'Priya Nair' },
  { role: 'MANAGER', email: 'manager@peoplecore.local', name: 'David Miller' },
  { role: 'EMPLOYEE', email: 'employee@peoplecore.local', name: 'Aisha Patel' },
];

export default function LoginPage() {
  const { login, user } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  React.useEffect(() => {
    if (user) router.replace('/dashboard');
  }, [user, router]);

  const onSubmit = async (values: LoginValues) => {
    setServerError(null);
    try {
      await login(values.email, values.password);
      toast({ title: 'Welcome to PeopleCore', variant: 'success' });
      router.push('/dashboard');
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to sign in. Check credentials.';
      setServerError(msg);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 via-slate-950 to-blue-950 p-4">
      <div className="grid w-full max-w-4xl gap-6 md:grid-cols-2">
        <Card className="border-slate-800 bg-white">
          <CardHeader>
            <div className="mb-2 flex items-center gap-2 text-blue-600">
              <ShieldCheck className="h-5 w-5" />
              <span className="text-xs font-semibold uppercase tracking-wider">PeopleCore HRMS</span>
            </div>
            <CardTitle className="text-xl">Sign in to your workspace</CardTitle>
            <CardDescription>
              Role-based access with JWT + refresh token rotation
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {serverError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  {serverError}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="email">Work Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="employee@peoplecore.local"
                  {...register('email')}
                />
                {errors.email && (
                  <p className="text-xs text-red-600">{errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  {...register('password')}
                />
                {errors.password && (
                  <p className="text-xs text-red-600">{errors.password.message}</p>
                )}
              </div>

              <div className="flex items-center justify-between text-xs">
                <Link href="/forgot-password" className="text-blue-600 hover:underline">
                  Forgot password?
                </Link>
              </div>

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                <Lock className="mr-2 h-4 w-4" />
                {isSubmitting ? 'Signing in...' : 'Sign In'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="border-slate-800 bg-slate-900/90 text-slate-100">
          <CardHeader>
            <CardTitle className="text-base text-white">Synthetic Seed Personas</CardTitle>
            <CardDescription className="text-slate-400">
              Click any persona to populate synthetic local dev credentials (password:
              <code className="ml-1 rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
                PeopleCore@2026
              </code>
              )
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setValue('email', acc.email);
                  setValue('password', 'PeopleCore@2026');
                }}
                className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-left text-xs transition hover:border-blue-500/60 hover:bg-slate-800"
              >
                <div>
                  <div className="font-semibold text-white">{acc.name}</div>
                  <div className="text-slate-400">{acc.email}</div>
                </div>
                <span className="rounded bg-blue-600/20 px-2 py-0.5 font-mono text-[10px] text-blue-300">
                  {acc.role}
                </span>
              </button>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
