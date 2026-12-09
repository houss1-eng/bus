import { prisma } from '../config/db.js';
import { emitToAdmins } from './realtime.js';
import { logger } from '../utils/logger.js';

/**
 * Records an important action. `actor` is a user (or null for system actions).
 * Never throws – auditing must not break the request that triggered it.
 */
export async function audit(actor, action, { entityType = '', entityId = '', summary = '', meta, ip = '' } = {}) {
  try {
    const entry = await prisma.auditLog.create({
      data: {
        actorId: actor?.id ?? null,
        actorName: actor?.fullName ?? 'System',
        actorRole: actor?.role ?? 'system',
        action,
        entityType,
        entityId: entityId ? String(entityId) : '',
        summary,
        meta: meta ?? undefined,
        ip: ip ?? '',
      },
    });
    emitToAdmins('audit:new', entry);
  } catch (err) {
    logger.warn(`Audit log failed (${action}): ${err.message}`);
  }
}

export const auditReq = (req, action, details = {}) => audit(req.user, action, { ...details, ip: req.ip });
