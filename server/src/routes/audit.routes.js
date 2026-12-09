import { Router } from 'express';
import { prisma } from '../config/db.js';
import { ilike, pagination } from '../utils/serializers.js';

const router = Router();

router.get('/', async (req, res) => {
  const where = {};
  if (req.query.action) where.action = { startsWith: String(req.query.action) };
  if (req.query.entityType) where.entityType = String(req.query.entityType);
  if (req.query.search) where.OR = [{ summary: ilike(req.query.search) }, { actorName: ilike(req.query.search) }];
  const { page, limit, skip } = pagination(req.query, { defaultLimit: 25, maxLimit: 100 });
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    prisma.auditLog.count({ where }),
  ]);
  res.json({ items, total, page, limit });
});

export default router;
