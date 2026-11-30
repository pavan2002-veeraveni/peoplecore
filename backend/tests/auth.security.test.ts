import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/database.js';
import { app, loginAs, resetAndSeedTestDb } from './helpers/testEnv.js';

describe('Authentication, Refresh Token Rotation, RBAC & IDOR Security', () => {
  beforeAll(async () => {
    await resetAndSeedTestDb();
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await request(app).get('/api/v1/employees');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('MISSING_TOKEN');
  });

  it('rotates refresh tokens and revokes entire family on reuse detection', async () => {
    const login = await loginAs('employee@peoplecore.local');

    // First refresh rotates cleanly
    const rot1 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login.refreshToken });
    expect(rot1.status).toBe(200);
    const rotatedToken = rot1.body.data.refreshToken as string;
    expect(rotatedToken).not.toBe(login.refreshToken);

    // Replaying the old refresh token triggers reuse detection & revokes the whole family!
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: login.refreshToken });
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('TOKEN_REUSE_DETECTED');

    // Even the newer rotatedToken in the same family is now revoked
    const afterCompromise = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotatedToken });
    expect(afterCompromise.status).toBe(401);
  });

  it('supports password reset flow and revokes active sessions', async () => {
    const forgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'lucas.romero@peoplecore.local' });
    expect(forgot.status).toBe(200);
    const token = forgot.body.data.sandboxResetToken as string;
    expect(token).toBeTruthy();

    const reset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, newPassword: 'NewStrongPassword1' });
    expect(reset.status).toBe(200);

    const newLogin = await loginAs('lucas.romero@peoplecore.local', 'NewStrongPassword1');
    expect(newLogin.accessToken).toBeTruthy();
  });

  it('blocks employee from viewing another employee payslip (IDOR) and records audit log', async () => {
    const aisha = await loginAs('employee@peoplecore.local');
    const lucas = await loginAs('lucas.romero@peoplecore.local', 'NewStrongPassword1');

    // Aisha owns a seeded payslip PS-2026-10-EMP-1005
    const aishaSlips = await request(app)
      .get('/api/v1/payslips')
      .set('Authorization', `Bearer ${aisha.accessToken}`);
    expect(aishaSlips.status).toBe(200);
    expect(aishaSlips.body.data.length).toBeGreaterThanOrEqual(1);
    const aishaSlipId = aishaSlips.body.data[0].id as string;

    // Lucas tries to read Aisha's payslip & download its PDF -> 403!
    const idorJson = await request(app)
      .get(`/api/v1/payslips/${aishaSlipId}`)
      .set('Authorization', `Bearer ${lucas.accessToken}`);
    expect(idorJson.status).toBe(403);

    const idorPdf = await request(app)
      .get(`/api/v1/payslips/${aishaSlipId}/pdf`)
      .set('Authorization', `Bearer ${lucas.accessToken}`);
    expect(idorPdf.status).toBe(403);

    const deniedAudit = await prisma.auditLog.findFirst({
      where: { action: 'PAYSLIP_IDOR_BLOCKED', outcome: 'DENIED' },
    });
    expect(deniedAudit).not.toBeNull();
  });

  it('restricts manager from unrestricted salary data & payroll approval', async () => {
    const manager = await loginAs('manager@peoplecore.local');

    // Manager can view subordinate employee profile, but salaryAssignments & bankDetails MUST be omitted
    const empRes = await request(app)
      .get('/api/v1/employees')
      .set('Authorization', `Bearer ${manager.accessToken}`);
    expect(empRes.status).toBe(200);
    const aishaRow = empRes.body.data.find((e: { employeeCode: string }) => e.employeeCode === 'EMP-1005');
    expect(aishaRow).toBeTruthy();

    const detail = await request(app)
      .get(`/api/v1/employees/${aishaRow.id}`)
      .set('Authorization', `Bearer ${manager.accessToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.salaryAssignments).toBeUndefined();
    expect(detail.body.data.bankDetails).toBeUndefined();

    // Manager cannot view salary structures
    const salRes = await request(app)
      .get('/api/v1/salary/structures')
      .set('Authorization', `Bearer ${manager.accessToken}`);
    expect(salRes.status).toBe(403);

    // Manager & HR Officer cannot approve payroll
    const runs = await prisma.payrollRun.findMany();
    const hr = await loginAs('hr@peoplecore.local');
    const approveAttemptMgr = await request(app)
      .post(`/api/v1/payroll/runs/${runs[0]!.id}/transition`)
      .set('Authorization', `Bearer ${manager.accessToken}`)
      .send({ targetStatus: 'APPROVED' });
    expect(approveAttemptMgr.status).toBe(403);

    const approveAttemptHr = await request(app)
      .post(`/api/v1/payroll/runs/${runs[0]!.id}/transition`)
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .send({ targetStatus: 'APPROVED' });
    expect(approveAttemptHr.status).toBe(403);
  });
});
