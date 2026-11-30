'use client';

import * as React from 'react';
import Link from 'next/link';
import { apiPost } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState('');
  const [resultToken, setResultToken] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiPost<{ sent: boolean; sandboxResetToken?: string }>(
      '/auth/forgot-password',
      { email }
    );
    setSent(true);
    setResultToken(res.sandboxResetToken ?? null);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Reset your password</CardTitle>
          <CardDescription>Enter your work email to generate a reset token.</CardDescription>
        </CardHeader>
        <CardContent>
          {sent ? (
            <div className="space-y-3 text-sm">
              <p className="text-emerald-700">
                If an active account matches that email, reset instructions were generated.
              </p>
              {resultToken && (
                <div className="rounded border bg-slate-100 p-2 text-xs break-all">
                  <strong>Sandbox Reset Token:</strong> {resultToken}
                </div>
              )}
              <Link href="/reset-password" className="inline-block text-blue-600 hover:underline">
                Proceed to Reset Password →
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="fp-email">Work Email</Label>
                <Input
                  id="fp-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full">
                Request Reset Token
              </Button>
              <Link href="/login" className="block text-center text-xs text-blue-600 hover:underline">
                Back to Sign In
              </Link>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
