import { RoleName } from '@prisma/client';

export interface AuthContext {
  userId: string;
  organizationId: string;
  employeeId: string | null;
  email: string;
  roles: RoleName[];
  permissions: string[];
  primaryRole: RoleName;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthContext;
      validatedQuery?: unknown;
    }
  }
}
