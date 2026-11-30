import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/database.js';
import { signHmacHex } from '../src/utils/crypto.js';
import { app, loginAs, resetAndSeedTestDb } from './helpers/testEnv.js';

describe('Payroll Workflow, Idempotency, Immutability, Documents & Integrations', () => {
  beforeAll(async () => {
    await resetAndSeedTestDb();
  });

  it('executes idempotent payroll lifecycle via Python engine and blocks finalized overwrites', async () => {
    const payroll = await loginAs('payroll@peoplecore.local');

    const periodsRes = await request(app)
      .get('/api/v1/payroll/periods')
      .set('Authorization', `Bearer ${payroll.accessToken}`);
    const novPeriod = periodsRes.body.data.find((p: { code: string }) => p.code === '2026-11');
    expect(novPeriod).toBeTruthy();

    // 1. Create run twice with same idempotencyKey -> returns single run idempotently
    const run1 = await request(app)
      .post('/api/v1/payroll/runs')
      .set('Authorization', `Bearer ${payroll.accessToken}`)
      .send({ payrollPeriodId: novPeriod.id, idempotencyKey: 'test-idem-nov-2026' });
    expect(run1.status).toBe(201);

    const run2 = await request(app)
      .post('/api/v1/payroll/runs')
      .set('Authorization', `Bearer ${payroll.accessToken}`)
      .send({ payrollPeriodId: novPeriod.id, idempotencyKey: 'test-idem-nov-2026' });
    expect(run2.status).toBe(200);
    expect(run2.body.data.id).toBe(run1.body.data.id);

    // Attempting a DIFFERENT idempotencyKey on the same open period is blocked by partial unique index
    const runConflict = await request(app)
      .post('/api/v1/payroll/runs')
      .set('Authorization', `Bearer ${payroll.accessToken}`)
      .send({ payrollPeriodId: novPeriod.id, idempotencyKey: 'different-key' });
    expect(runConflict.status).toBe(409);

    const runId = run1.body.data.id as string;

    // 2. Calculate via real Python FastAPI payroll-engine
    const calc1 = await request(app)
      .post(`/api/v1/payroll/runs/${runId}/calculate`)
      .set('Authorization', `Bearer ${payroll.accessToken}`);
    expect(calc1.status).toBe(200);
    expect(calc1.body.data.status).toBe('CALCULATED');
    expect(calc1.body.data.items.length).toBeGreaterThanOrEqual(7);

    // Repeated calculate call is idempotent and does not duplicate items
    const calc2 = await request(app)
      .post(`/api/v1/payroll/runs/${runId}/calculate`)
      .set('Authorization', `Bearer ${payroll.accessToken}`);
    expect(calc2.status).toBe(200);
    expect(calc2.body.data.idempotentHit).toBe(true);

    // 3. Review -> Approve -> Finalize
    const rev = await request(app)
      .post(`/api/v1/payroll/runs/${runId}/transition`)
      .set('Authorization', `Bearer ${payroll.accessToken}`)
      .send({ targetStatus: 'UNDER_REVIEW' });
    expect(rev.status).toBe(200);

    const appRes = await request(app)
      .post(`/api/v1/payroll/runs/${runId}/transition`)
      .set('Authorization', `Bearer ${payroll.accessToken}`)
      .send({ targetStatus: 'APPROVED' });
    expect(appRes.status).toBe(200);

    const finRes = await request(app)
      .post(`/api/v1/payroll/runs/${runId}/transition`)
      .set('Authorization', `Bearer ${payroll.accessToken}`)
      .send({ targetStatus: 'FINALIZED' });
    expect(finRes.status).toBe(200);

    // 4. Finalized payroll cannot be recalculated or overwritten!
    const recalcFinalized = await request(app)
      .post(`/api/v1/payroll/runs/${runId}/calculate`)
      .set('Authorization', `Bearer ${payroll.accessToken}`);
    expect(recalcFinalized.status).toBe(409);
    expect(recalcFinalized.body.code).toBe('PAYROLL_IMMUTABLE');

    // 5. Mock bank export generates synthetic CSV + sandbox integration event
    const bankRes = await request(app)
      .post(`/api/v1/payroll/runs/${runId}/mock-bank-export`)
      .set('Authorization', `Bearer ${payroll.accessToken}`);
    expect(bankRes.status).toBe(200);
    expect(bankRes.body.data.csvContent).toContain('SYNTHETIC_MOCK_BANK_EXPORT_DO_NOT_TRANSMIT');
  });

  it('protects private employee documents from unauthorized downloads and logs access', async () => {
    const emp = await loginAs('employee@peoplecore.local');
    const lucas = await loginAs('lucas.romero@peoplecore.local');
    const hr = await loginAs('hr@peoplecore.local');

    const catRes = await request(app)
      .get('/api/v1/documents/categories')
      .set('Authorization', `Bearer ${emp.accessToken}`);
    const categoryId = catRes.body.data[0].id as string;

    const uploadRes = await request(app)
      .post('/api/v1/documents')
      .set('Authorization', `Bearer ${emp.accessToken}`)
      .field('title', 'Synthetic Passport Copy')
      .field('categoryId', categoryId)
      .field('accessScope', 'PRIVATE_OWNER_AND_HR')
      .attach('file', Buffer.from('%PDF-1.4 synthetic document content'), {
        filename: 'passport.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.data.id as string;

    // Peer employee Lucas is blocked (403)
    const peerDownload = await request(app)
      .get(`/api/v1/documents/${docId}/download`)
      .set('Authorization', `Bearer ${lucas.accessToken}`);
    expect(peerDownload.status).toBe(403);

    // HR Officer is authorized
    const hrDownload = await request(app)
      .get(`/api/v1/documents/${docId}/download`)
      .set('Authorization', `Bearer ${hr.accessToken}`);
    expect(hrDownload.status).toBe(200);

    const logs = await prisma.documentAccessLog.findMany({ where: { documentId: docId } });
    expect(logs.length).toBeGreaterThanOrEqual(2);
  });

  it('verifies sandbox integration retries and HMAC webhook signature validation', async () => {
    const admin = await loginAs('admin@peoplecore.local');

    // Simulated failure -> retry recovery
    const failEvt = await request(app)
      .post('/api/v1/integrations/dispatch')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        provider: 'EMAIL_SANDBOX',
        eventType: 'PAYSLIP_NOTICE',
        idempotencyKey: 'email-fail-1',
        payload: { to: 'employee@peoplecore.local' },
        simulateFailure: true,
      });
    expect(failEvt.status).toBe(201);
    expect(failEvt.body.data.status).toBe('FAILED');

    const retryRes = await request(app)
      .post(`/api/v1/integrations/events/${failEvt.body.data.id}/retry`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.status).toBe('SUCCEEDED');

    // Webhook HMAC verification
    const payload = { externalId: 'wh-evt-1', status: 'DELIVERED' };
    const raw = JSON.stringify(payload);
    const badSig = await request(app)
      .post('/api/v1/integrations/webhooks/email')
      .set('X-Webhook-Signature', 'invalid-signature')
      .send(payload);
    expect(badSig.status).toBe(401);

    const validSig = signHmacHex(
      process.env.EMAIL_WEBHOOK_SECRET || 'peoplecore_sandbox_email_webhook_secret_123',
      raw
    );
    const okSig = await request(app)
      .post('/api/v1/integrations/webhooks/email')
      .set('X-Webhook-Signature', validSig)
      .send(payload);
    expect(okSig.status).toBe(201);
  });
});
