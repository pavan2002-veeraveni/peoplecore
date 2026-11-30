import { DateTime } from 'luxon';

export interface ShiftMetricsInput {
  clockInAt: Date;
  clockOutAt: Date;
  breakMinutes: number;
  attendanceDate: Date; // UTC date representing the shift's calendar start date
  timezone: string;
  shift: {
    startTime: string;
    endTime: string;
    isOvernight: boolean;
    graceMinutes: number;
    standardWorkMinutes: number;
    overtimeThresholdMinutes: number;
  };
}

export interface ComputedAttendanceMetrics {
  workedMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  status: 'PRESENT' | 'LATE' | 'HALF_DAY';
}

function parseTimeParts(hhmm: string): { hour: number; minute: number } {
  const [hStr, mStr] = hhmm.split(':');
  return { hour: Number(hStr ?? 9), minute: Number(mStr ?? 0) };
}

export function resolveLocalDateString(instant: Date, timezone: string): string {
  const dt = DateTime.fromJSDate(instant, { zone: timezone });
  return dt.toISODate() ?? instant.toISOString().slice(0, 10);
}

export function parseUtcDateOnly(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

export function computeShiftAttendanceMetrics(input: ShiftMetricsInput): ComputedAttendanceMetrics {
  const dateStr = input.attendanceDate.toISOString().slice(0, 10);
  const { hour: startH, minute: startM } = parseTimeParts(input.shift.startTime);
  const { hour: endH, minute: endM } = parseTimeParts(input.shift.endTime);

  const shiftStart = DateTime.fromISO(dateStr, { zone: input.timezone }).set({
    hour: startH,
    minute: startM,
    second: 0,
    millisecond: 0,
  });

  let shiftEnd = DateTime.fromISO(dateStr, { zone: input.timezone }).set({
    hour: endH,
    minute: endM,
    second: 0,
    millisecond: 0,
  });
  if (input.shift.isOvernight || shiftEnd <= shiftStart) {
    shiftEnd = shiftEnd.plus({ days: 1 });
  }

  const clockIn = DateTime.fromJSDate(input.clockInAt, { zone: input.timezone });
  const clockOut = DateTime.fromJSDate(input.clockOutAt, { zone: input.timezone });

  const totalElapsed = Math.max(0, Math.round(clockOut.diff(clockIn, 'minutes').minutes));
  const workedMinutes = Math.max(0, totalElapsed - input.breakMinutes);

  const rawLate = Math.round(clockIn.diff(shiftStart, 'minutes').minutes);
  const lateMinutes = rawLate > input.shift.graceMinutes ? rawLate : 0;

  const rawEarly = Math.round(shiftEnd.diff(clockOut, 'minutes').minutes);
  const earlyDepartureMinutes = rawEarly > 0 ? rawEarly : 0;

  const overtimeMinutes = Math.max(
    0,
    workedMinutes - input.shift.overtimeThresholdMinutes
  );

  let status: 'PRESENT' | 'LATE' | 'HALF_DAY' = 'PRESENT';
  if (workedMinutes > 0 && workedMinutes < Math.floor(input.shift.standardWorkMinutes / 2)) {
    status = 'HALF_DAY';
  } else if (lateMinutes > 0) {
    status = 'LATE';
  }

  return {
    workedMinutes,
    overtimeMinutes,
    lateMinutes,
    earlyDepartureMinutes,
    status,
  };
}
