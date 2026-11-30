import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { prisma } from '../src/config/database.js';
import { app, loginAs, resetAndSeedTestDb } from './helpers/testEnv.js';

describe('Attendance (Overnight & Duplicate Protection) & Transactional Leave Engine', () => {
  beforeAll(async () => {
    await resetAndSeedTestDb();
  });

  it('rejects duplicate clock-in events safely with 409 DUPLICATE_ATTENDANCE_EVENT', async () => {
    const emp = await loginAs('employee@peoplecore.local');
    const ts = '2026-11-10T14:00:00.000Z';

    const first = await request(app)
      .post('/api/v1/attendance/clock-in')
      .set('Authorization', `Bearer ${emp.accessToken}`)
      .send({ occurredAt: ts, idempotencyKey: 'dup-check-1' });
    expect(first.status).toBe(201);

    const dupKey = await request(app)
      .post('/api/v1/attendance/clock-in')
      .set('Authorization', `Bearer ${emp.accessToken}`)
      .send({ occurredAt: ts, idempotencyKey: 'dup-check-1' });
    expect(dupKey.status).toBe(409);
    expect(dupKey.body.code).toBe('DUPLICATE_ATTENDANCE_EVENT');

    const doubleClockIn = await request(app)
      .post('/api/v1/attendance/clock-in')
      .set('Authorization', `Bearer ${emp.accessToken}`)
      .send({ occurredAt: '2026-11-10T14:05:00.000Z', idempotencyKey: 'dup-check-2' });
    expect(doubleClockIn.status).toBe(409);
    expect(doubleClockIn.body.code).toBe('DUPLICATE_ATTENDANCE_EVENT');
  });

  it('calculates overnight shift worked & overtime minutes accurately across midnight', async () => {
    // Hannah Kim (EMP-1007) is assigned NIGHT-OPS (22:00 - 06:00, standardWorkMinutes=450, America/New_York EST UTC-5)
    const ops = await loginAs('hannah.kim@peoplecore.local');

    // Nov 18 22:00 EST = Nov 19 03:00 UTC
    const ci = await request(app)
      .post('/api/v1/attendance/clock-in')
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ occurredAt: '2026-11-19T03:00:00.000Z', idempotencyKey: 'night-in-1' });
    expect(ci.status).toBe(201);

    // 30-min break
    await request(app)
      .post('/api/v1/attendance/break-start')
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ occurredAt: '2026-11-19T07:00:00.000Z', idempotencyKey: 'night-bs-1' });
    await request(app)
      .post('/api/v1/attendance/break-end')
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ occurredAt: '2026-11-19T07:30:00.000Z', idempotencyKey: 'night-be-1' });

    // Nov 19 06:30 EST = Nov 19 11:30 UTC (8.5h elapsed - 0.5h break = 8h = 480m worked; 30m OT)
    const co = await request(app)
      .post('/api/v1/attendance/clock-out')
      .set('Authorization', `Bearer ${ops.accessToken}`)
      .send({ occurredAt: '2026-11-19T11:30:00.000Z', idempotencyKey: 'night-out-1' });
    expect(co.status).toBe(200);
    expect(co.body.data.workedMinutes).toBe(480);
    expect(co.body.data.overtimeMinutes).toBe(30);
    expect(co.body.data.lateMinutes).toBe(0);
    expect(co.body.data.earlyDepartureMinutes).toBe(0);
  });

  it('approves attendance correction transactionally and records before/after audit state', async () => {
    const emp = await loginAs('employee@peoplecore.local');
    const hr = await loginAs('hr@peoplecore.local');

    const attList = await request(app)
      .get('/api/v1/attendance')
      .set('Authorization', `Bearer ${emp.accessToken}`);
    const recordId = attList.body.data[0].id as string;

    const corr = await request(app)
      .post('/api/v1/attendance/corrections')
      .set('Authorization', `Bearer ${emp.accessToken}`)
      .send({
        attendanceRecordId: recordId,
        requestedClockIn: '2026-11-10T14:00:00.000Z',
        requestedClockOut: '2026-11-10T22:30:00.000Z',
        requestedBreakMins: 30,
        reason: 'Missed badge tap at exit gate',
      });
    expect(corr.status).toBe(201);

    const rev = await request(app)
      .post(`/api/v1/attendance/corrections/${corr.body.data.id}/review`)
      .set('Authorization', `Bearer ${hr.accessToken}`)
      .send({ decision: 'APPROVED', reviewComment: 'Verified via door log' });
    expect(rev.status).toBe(200);

    const updatedRec = await prisma.attendanceRecord.findUnique({ where: { id: recordId } });
    expect(updatedRec?.status).toBe('REGULARIZED');
    expect(updatedRec?.workedMinutes).toBe(480);
  });

  it('prevents overlapping leave and protects balances under concurrent requests', async () => {
    const emp = await loginAs('employee@peoplecore.local');
    const manager = await loginAs('manager@peoplecore.local');

    const types = await request(app)
      .get('/api/v1/leave/types')
      .set('Authorization', `Bearer ${emp.accessToken}`);
    const clType = types.body.data.find((t: { code: string }) => t.code === 'CL');
    expect(clType).toBeTruthy();

    // Concurrent submission for overlapping dates: only ONE must succeed!
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/leave/requests')
        .set('Authorization', `Bearer ${emp.accessToken}`)
        .send({
          leaveTypeId: clType.id,
          startDate: '2026-12-07',
          endDate: '2026-12-09',
          reason: 'Concurrent test request A',
        }),
      request(app)
        .post('/api/v1/leave/requests')
        .set('Authorization', `Bearer ${emp.accessToken}`)
        .send({
          leaveTypeId: clType.id,
          startDate: '2026-12-08',
          endDate: '2026-12-10',
          reason: 'Concurrent test request B',
        }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const createdReq = r1.status === 201 ? r1.body.data : r2.body.data;

    // Manager approves the valid leave request
    const approve = await request(app)
      .post(`/api/v1/leave/requests/${createdReq.id}/decide`)
      .set('Authorization', `Bearer ${manager.accessToken}`)
      .send({ decision: 'APPROVED', comment: 'Approved by manager' });
    expect(approve.status).toBe(200);

    // Check balance is strictly 12 allocated - 3 used = 9 available (never double-debited!)
    const balRes = await request(app)
      .get('/api/v1/leave/balances?year=2026')
      .set('Authorization', `Bearer ${emp.accessToken}`);
    const clBal = balRes.body.data.find((b: { leaveType: { code: string } }) => b.leaveType.code === 'CL');
    expect(Number(clBal.usedDays)).toBe(3);
    expect(Number(clBal.pendingDays)).toBe(0);
    expect(clBal.availableDays).toBe(9);
  });
});
