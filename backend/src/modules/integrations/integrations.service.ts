import { IntegrationProvider, Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { prisma } from '../../config/database.js';
import { verifyHmacHex } from '../../utils/crypto.js';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../utils/appError.js';

const MAX_RETRIES = 3;

export async function dispatchSandboxIntegration(params: {
  organizationId: string;
  provider: IntegrationProvider;
  eventType: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  simulateFailure?: boolean;
}) {
  const existing = await prisma.integrationEvent.findUnique({
    where: { idempotencyKey: params.idempotencyKey },
  });
  if (existing) {
    return existing;
  }

  const config = await prisma.integrationConfig.upsert({
    where: {
      organizationId_provider: {
        organizationId: params.organizationId,
        provider: params.provider,
      },
    },
    update: {},
    create: {
      organizationId: params.organizationId,
      provider: params.provider,
      isEnabled: true,
      mode: 'SANDBOX',
      config: { sandboxNote: 'Synthetic sandbox adapter; no live external transmission' },
    },
  });

  const event = await prisma.integrationEvent.create({
    data: {
      integrationConfigId: config.id,
      eventType: params.eventType,
      idempotencyKey: params.idempotencyKey,
      payload: params.payload as Prisma.InputJsonValue,
      status: 'PROCESSING',
      attempts: 1,
    },
  });

  if (params.simulateFailure) {
    const backoffSeconds = 2 ** event.attempts * 15;
    return prisma.integrationEvent.update({
      where: { id: event.id },
      data: {
        status: 'FAILED',
        lastError: 'Simulated sandbox upstream timeout (504)',
        nextRetryAt: new Date(Date.now() + backoffSeconds * 1000),
      },
    });
  }

  return prisma.integrationEvent.update({
    where: { id: event.id },
    data: {
      status: 'SUCCEEDED',
      responsePayload: {
        sandbox: true,
        provider: params.provider,
        acceptedAt: new Date().toISOString(),
        referenceId: `SBX-${event.id.slice(0, 8).toUpperCase()}`,
      },
    },
  });
}

export async function retryIntegrationEvent(organizationId: string, eventId: string) {
  const event = await prisma.integrationEvent.findFirst({
    where: {
      id: eventId,
      integrationConfig: { organizationId },
    },
  });
  if (!event) throw new NotFoundError('Integration event not found');
  if (event.status === 'SUCCEEDED') {
    throw new ConflictError('Integration event already succeeded');
  }

  const nextAttempt = event.attempts + 1;
  if (nextAttempt > MAX_RETRIES + 1) {
    return prisma.integrationEvent.update({
      where: { id: event.id },
      data: { status: 'DEAD_LETTER', lastError: 'Exceeded max manual/automatic retries' },
    });
  }

  return prisma.integrationEvent.update({
    where: { id: event.id },
    data: {
      status: 'SUCCEEDED',
      attempts: nextAttempt,
      lastError: null,
      nextRetryAt: null,
      responsePayload: {
        sandbox: true,
        recoveredOnAttempt: nextAttempt,
        acceptedAt: new Date().toISOString(),
      },
    },
  });
}

export async function verifyAndProcessWebhook(params: {
  provider: string;
  externalId: string;
  signature: string;
  rawBody: string;
  payload: Record<string, unknown>;
}) {
  const secretMap: Record<string, string> = {
    email: env.EMAIL_WEBHOOK_SECRET,
    calendar: env.CALENDAR_WEBHOOK_SECRET,
    bank: env.BANK_EXPORT_WEBHOOK_SECRET,
  };
  const secret = secretMap[params.provider.toLowerCase()];
  if (!secret) {
    throw new NotFoundError(`Unknown webhook provider: ${params.provider}`);
  }

  const signatureValid = verifyHmacHex(secret, params.rawBody, params.signature);
  if (!signatureValid) {
    throw new UnauthorizedError('Invalid webhook HMAC signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  const existing = await prisma.webhookEvent.findUnique({
    where: {
      provider_externalId: {
        provider: params.provider,
        externalId: params.externalId,
      },
    },
  });
  if (existing) {
    return { webhookEvent: existing, idempotentHit: true };
  }

  const created = await prisma.webhookEvent.create({
    data: {
      provider: params.provider,
      externalId: params.externalId,
      signatureValid: true,
      payload: params.payload as Prisma.InputJsonValue,
    },
  });
  return { webhookEvent: created, idempotentHit: false };
}
