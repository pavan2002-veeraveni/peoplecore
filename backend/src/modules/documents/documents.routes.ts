import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { DocumentAccessScope } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../utils/appError.js';
import { sha256Hex } from '../../utils/crypto.js';
import { param } from '../../utils/request.js';
import { recordAuditLog } from '../audit/audit.service.js';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.DOCUMENT_MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new ValidationError(`Unsupported file type: ${file.mimetype}`));
      return;
    }
    cb(null, true);
  },
});

const uploadMetaSchema = z.object({
  employeeId: z.string().uuid().optional(),
  categoryId: z.string().uuid(),
  title: z.string().min(2).max(160),
  accessScope: z.nativeEnum(DocumentAccessScope).default('PRIVATE_OWNER_AND_HR'),
  expiresAt: z.coerce.date().optional(),
});

function resolvePrivateStorageRoot(): string {
  if (process.env.VERCEL && !env.DOCUMENT_STORAGE_PATH.startsWith('/tmp')) {
    return path.join(os.tmpdir(), 'peoplecore-documents');
  }
  return path.resolve(process.cwd(), env.DOCUMENT_STORAGE_PATH);
}

const router = Router();
router.use(authenticate);

router.get(
  '/categories',
  requirePermission('document:read_self', 'document:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const categories = await prisma.documentCategory.findMany({
        where: { organizationId: req.auth!.organizationId },
        orderBy: { name: 'asc' },
      });
      return sendSuccess(res, categories, 'Document categories retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/',
  requirePermission('document:read_self', 'document:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const canAll = req.auth!.permissions.includes('document:read_all');
      const docs = await prisma.document.findMany({
        where: {
          employee: { organizationId: req.auth!.organizationId },
          deletedAt: null,
          ...(!canAll
            ? {
                OR: [
                  {
                    employeeId: req.auth!.employeeId ?? '00000000-0000-0000-0000-000000000000',
                    accessScope: { in: ['PRIVATE_OWNER_AND_HR', 'PUBLIC_ORG'] },
                  },
                  { accessScope: 'PUBLIC_ORG' },
                ],
              }
            : {}),
        },
        include: {
          category: { select: { id: true, code: true, name: true } },
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return sendSuccess(res, docs, 'Documents retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('document:upload_self', 'document:manage'),
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new ValidationError('A document file is required');
      }
      const parsed = uploadMetaSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid document metadata', parsed.error.errors);
      }
      const meta = parsed.data;
      const targetEmployeeId = meta.employeeId ?? req.auth!.employeeId;
      if (!targetEmployeeId) {
        throw new ValidationError('employeeId is required');
      }

      const canManage = req.auth!.permissions.includes('document:manage');
      if (targetEmployeeId !== req.auth!.employeeId && !canManage) {
        throw new ForbiddenError('Not authorized to upload documents for another employee');
      }

      const storageRoot = resolvePrivateStorageRoot();
      await fs.mkdir(storageRoot, { recursive: true });
      const safeExt = path.extname(req.file.originalname).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
      const storageKey = `${req.auth!.organizationId}/${targetEmployeeId}/${uuidv4()}${safeExt}`;
      const fullPath = path.join(storageRoot, storageKey);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, req.file.buffer);

      const checksum = sha256Hex(req.file.buffer);

      const doc = await prisma.$transaction(async (tx) => {
        const created = await tx.document.create({
          data: {
            employeeId: targetEmployeeId,
            categoryId: meta.categoryId,
            title: meta.title,
            originalFilename: req.file!.originalname.slice(0, 255),
            mimeType: req.file!.mimetype,
            sizeBytes: req.file!.size,
            storageKey,
            sha256: checksum,
            accessScope: meta.accessScope,
            expiresAt: meta.expiresAt,
            uploadedByUserId: req.auth!.userId,
          },
          include: { category: true },
        });
        await tx.documentAccessLog.create({
          data: {
            documentId: created.id,
            actorUserId: req.auth!.userId,
            action: 'UPLOAD',
            ipAddress: req.ip,
            requestId: req.requestId ?? 'unknown',
          },
        });
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'DOCUMENT_UPLOADED',
            resourceType: 'DOCUMENT',
            resourceId: created.id,
            requestId: req.requestId ?? 'unknown',
            afterState: { title: created.title, sha256: checksum, accessScope: created.accessScope },
          },
          tx
        );
        return created;
      });

      return sendSuccess(res, doc, 'Document uploaded securely', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id/download',
  requirePermission('document:read_self', 'document:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const doc = await prisma.document.findFirst({
        where: {
          id: param(req, 'id'),
          deletedAt: null,
          employee: { organizationId: req.auth!.organizationId },
        },
      });
      if (!doc) throw new NotFoundError('Document not found');

      const isOwner = req.auth!.employeeId === doc.employeeId;
      const isHr = req.auth!.permissions.includes('document:read_all');
      const allowed =
        doc.accessScope === 'PUBLIC_ORG' ||
        (doc.accessScope === 'PRIVATE_OWNER_AND_HR' && (isOwner || isHr)) ||
        (doc.accessScope === 'HR_ONLY' && isHr);

      if (!allowed) {
        await recordAuditLog({
          organizationId: req.auth!.organizationId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.primaryRole,
          action: 'DOCUMENT_IDOR_BLOCKED',
          resourceType: 'DOCUMENT',
          resourceId: doc.id,
          requestId: req.requestId ?? 'unknown',
          ipAddress: req.ip,
          outcome: 'DENIED',
        });
        throw new ForbiddenError('Not authorized to download this document');
      }

      const fullPath = path.join(resolvePrivateStorageRoot(), doc.storageKey);
      const buffer = await fs.readFile(fullPath).catch(() => null);
      if (!buffer) {
        throw new NotFoundError('Stored document file not found in private storage');
      }

      await prisma.documentAccessLog.create({
        data: {
          documentId: doc.id,
          actorUserId: req.auth!.userId,
          action: 'DOWNLOAD',
          ipAddress: req.ip,
          requestId: req.requestId ?? 'unknown',
        },
      });

      res.setHeader('Content-Type', doc.mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${path.basename(doc.originalFilename)}"`
      );
      return res.send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id/access-logs',
  requirePermission('document:read_all', 'audit:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const logs = await prisma.documentAccessLog.findMany({
        where: {
          documentId: param(req, 'id'),
          document: { employee: { organizationId: req.auth!.organizationId } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return sendSuccess(res, logs, 'Document access logs retrieved');
    } catch (err) {
      next(err);
    }
  }
);

export default router;
