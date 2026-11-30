import { AuditOutcome, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';

export interface AuditInput {
  organizationId: string;
  actorUserId?: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  requestId: string;
  ipAddress?: string | null;
  beforeState?: unknown;
  afterState?: unknown;
  outcome?: AuditOutcome;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'accesstoken',
  'refreshtoken',
  'token',
  'tokenhash',
  'accountnumberenc',
  'secret',
]);

export function sanitizeAuditPayload(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') return value as Prisma.InputJsonValue;
  if (Array.isArray(value)) {
    return value.map((v) => sanitizeAuditPayload(v) ?? null) as Prisma.InputJsonValue;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else if (v !== undefined) {
      out[k] = sanitizeAuditPayload(v) ?? null;
    }
  }
  return out as Prisma.InputJsonValue;
}

export async function recordAuditLog(
  input: AuditInput,
  tx?: Prisma.TransactionClient
): Promise<void> {
  const client = tx ?? prisma;
  await client.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      requestId: input.requestId,
      ipAddress: input.ipAddress ?? null,
      beforeState: sanitizeAuditPayload(input.beforeState),
      afterState: sanitizeAuditPayload(input.afterState),
      outcome: input.outcome ?? 'SUCCESS',
    },
  });
}
