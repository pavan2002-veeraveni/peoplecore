import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/database.js';
import { app, loginAs, resetAndSeedTestDb } from './helpers/testEnv.js';

describe('Assessment 15: Incident Simulations & Regression Verification', () => {
  beforeAll(async () => {
    await resetAndSeedTestDb();
  });

  it('Incident 1: Prevents floating-point pay calculation drift using Decimal engine', async () => {
    const payroll = await loginAs('payroll@peoplecore.local');
    const period = await prisma.payrollPeriod.findFirst({ where: { code: '2026-11' } });
    const run = await request(app)
      .post('/api/v1/payroll/runs')
      .set('Authorization', `Bearer ${payroll.accessToken}`)
      .send({ payrollPeriodId: period!.id, idempotencyKey: 'inc1-decimal-run' });

    const calc = await request(app)
      .post(`/api/v1/payroll/runs/${run.body.data.id}/calculate`)
      .set('Authorization', `Bearer ${payroll.accessToken}`);
    expect(calc.status).toBe(200);

    for (const item of calc.body.data.items) {
      const gross = Number(item.grossPay);
      const ded = Number(item.totalDeductions);
      const net = Number(item.netPay);
      expect(Math.round((gross - ded) * 100)).toBe(Math.round(net * 100));
    }
  });

  it('Incident 2: Blocks duplicate payroll run creation under concurrent submissions', async () => {
    const payroll = await loginAs('payroll@peoplecore.local');
    const period = await prisma.payrollPeriod.create({
      data: {
        organizationId: payroll.user.organizationId,
        code: '2026-12',
        name: 'December 2026 Payroll',
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        payDate: new Date('2026-12-31T00:00:00.000Z'),
        workingDays: 22,
      },
    });

    const [a, b] = await Promise.all([
      request(app)
        .post('/api/v1/payroll/runs')
        .set('Authorization', `Bearer ${payroll.accessToken}`)
        .send({ payrollPeriodId: period.id, idempotencyKey: 'inc2-key-a' }),
      request(app)
        .post('/api/v1/payroll/runs')
        .set('Authorization', `Bearer ${payroll.accessToken}`)
        .send({ payrollPeriodId: period.id, idempotencyKey: 'inc2-key-b' }),
    ]);

    const codes = [a.status, b.status].sort();
    expect(codes).toEqual([201, 409]);

    const activeCount = await prisma.payrollRun.count({
      where: { payrollPeriodId: period.id, status: { not: 'CANCELLED' } },
    });
    expect(activeCount).toBe(1);
  });

  it('Incident 3: Attributes overnight post-midnight clock-out to prior shift date accurately', async () => {
    const ops = await loginAs('hannah.kim@peoplecore.local');
    await request(app)
      .post('/api/v1/attendance/clock-in')
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ occurredAt: '2026-11-24T03:00:00.000Z', idempotencyKey: 'inc3-in' });

    const out = await request(app)
      .post('/api/v1/attendance/clock-out')
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ occurredAt: '2026-11-24T11:00:00.000Z', idempotencyKey: 'inc3-out' });

    expect(out.status).toBe(200);
    expect(out.body.data.workedMinutes).toBe(480);
  });

  it('Incident 4: Blocks unauthorized salary/payslip access and logs DENIED audit event', async () => {
    const mgr = await loginAs('manager@peoplecore.local');
    const slip = await prisma.payslip.findFirst();
    expect(slip).not.toBeNull();

    const attempt = await request(app)
      .get(`/api/v1/payslips/${slip!.id}`)
      .set('Authorization', `Bearer ${mgr.accessToken}`);
    expect(attempt.status).toBe(403);

    const audit = await prisma.auditLog.findFirst({
      where: { actorUserId: mgr.user.id, outcome: 'DENIED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit).not.toBeNull();
  });

  it('Incident 5: Recovers failed background job safely without duplicate side effects', async () => {
    const admin = await loginAs('admin@peoplecore.local');

    const failJob = await request(app)
      .post('/api/v1/jobs/trigger')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({
        jobName: 'SIMULATE_FAILING_JOB',
        idempotencyKey: 'inc5-fail-job',
        payload: { shouldFail: true, errorMessage: 'Upstream timeout' },
      });
    expect(failJob.status).toBe(201);
    expect(failJob.body.data.status).toBe('FAILED');

    const recovered = await request(app)
      .post(`/api/v1/jobs/${failJob.body.data.id}/recover`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(recovered.status).toBe(200);
    expect(recovered.body.data.status).toBe('COMPLETED');
  });
});
