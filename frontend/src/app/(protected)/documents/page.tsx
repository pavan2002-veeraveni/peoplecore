'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Upload } from 'lucide-react';
import { apiDownloadBlob, apiGet, apiUpload, ApiClientError } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';

interface DocRow {
  id: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  accessScope: string;
  expiresAt?: string | null;
  category: { name: string };
  employee: { firstName: string; lastName: string; employeeCode: string };
}

export default function DocumentsPage() {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [title, setTitle] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);

  const { data: categories } = useQuery({
    queryKey: ['doc-categories'],
    queryFn: () => apiGet<Array<{ id: string; name: string }>>('/documents/categories'),
  });

  const { data: documents } = useQuery({
    queryKey: ['documents'],
    queryFn: () => apiGet<DocRow[]>('/documents'),
  });

  const uploadMutation = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      if (file) fd.append('file', file);
      fd.append('title', title);
      fd.append('categoryId', categoryId);
      fd.append('accessScope', 'PRIVATE_OWNER_AND_HR');
      return apiUpload('/documents', fd);
    },
    onSuccess: () => {
      toast({ title: 'Document uploaded to private storage', variant: 'success' });
      setTitle('');
      setFile(null);
      void qc.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) =>
      toast({
        title: 'Upload failed',
        description: err instanceof ApiClientError ? err.message : 'Error',
        variant: 'error',
      }),
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Secure Document Management</h2>
        <p className="text-sm text-slate-500">
          Private storage abstraction, strict access scopes, expiry tracking, and download audit logs
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Upload Employee Document</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              uploadMutation.mutate();
            }}
            className="grid gap-3 sm:grid-cols-4 items-end"
          >
            <div>
              <Label>Title</Label>
              <Input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Tax Form 2026"
              />
            </div>
            <div>
              <Label>Category</Label>
              <Select
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">Select category</option>
                {categories?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>File (PDF/PNG/JPG/TXT/DOCX, max 5MB)</Label>
              <Input
                type="file"
                required
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <Button type="submit" disabled={uploadMutation.isPending}>
              <Upload className="mr-1.5 h-4 w-4" />
              {uploadMutation.isPending ? 'Uploading...' : 'Upload'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Authorized Documents</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {!documents?.length ? (
            <p className="text-sm text-slate-500">No documents available in your scope.</p>
          ) : (
            documents.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
                <div>
                  <div className="font-semibold">{d.title}</div>
                  <div className="text-xs text-slate-500">
                    {d.employee.firstName} {d.employee.lastName} · {d.category.name} ·{' '}
                    {d.originalFilename} ({Math.ceil(d.sizeBytes / 1024)} KB)
                    {d.expiresAt && ` · Expires ${formatDate(d.expiresAt)}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{d.accessScope}</Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void apiDownloadBlob(`/documents/${d.id}/download`, d.originalFilename)}
                  >
                    <Download className="mr-1 h-3.5 w-3.5" /> Download
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
