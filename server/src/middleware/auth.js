import jwt from 'jsonwebtoken';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { forbidden, unauthorized } from '../utils/errors.js';

export function signToken(user, remember = false) {
  return jwt.sign({ sub: user.id, role: user.role, tv: user.tokenVersion ?? 0 }, env.jwtSecret, {
    expiresIn: remember ? '30d' : '12h',
  });
}

/** Verifies a JWT and loads the (still active) user it belongs to. */
export async function verifyToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw unauthorized('Your session has expired. Please sign in again.');
  }
  const user = typeof payload.sub === 'string' ? await prisma.user.findUnique({ where: { id: payload.sub } }) : null;
  if (!user || !user.isActive || user.tokenVersion !== payload.tv) {
    throw unauthorized('Your session is no longer valid. Please sign in again.');
  }
  return user;
}

export async function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) throw unauthorized();
  req.user = await verifyToken(header.slice(7));
  next();
}

export const authorize =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
    next();
  };
