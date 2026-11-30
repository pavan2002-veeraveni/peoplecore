'use client';

import * as React from 'react';
import Link from 'next/link';
import { apiPost, ApiClientError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';

export default function ResetPasswordPage() {
  const [token, setToken] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [status, setStatus] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiPost('/auth/reset-password', { token, newPassword });
      setStatus('Password updated and all active sessions revoked.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to reset password');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Complete Password Reset</CardTitle>
          <CardDescription>Provide the reset token and a strong new password.</CardDescription>
        </CardHeader>
        <CardContent>
          {status ? (
            <div className="space-y-3 text-sm">
              <p className="text-emerald-700">{status}</p>
              <Link href="/login" className="text-blue-600 hover:underline">
                Sign in with your new password →
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && <p className="text-xs text-red-600">{error}</p>}
              <div className="space-y-1.5">
                <Label htmlFor="token">Reset Token</Label>
                <Input id="token" required value={token} onChange={(e) => setToken(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pw">New Password</Label>
                <Input
                  id="pw"
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full">
                Update Password
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
