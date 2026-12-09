import { Prisma } from '@prisma/client';
import { HttpError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

const FIELD_LABELS = { email: 'email address', registrationNumber: 'registration number', driverId: 'driver', assignedBusId: 'bus' };

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message, details: err.details });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request is too large (images must be under 1.5 MB).' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Malformed JSON body.' });
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const target = [].concat(err.meta?.target ?? []).join(',');
      const field = Object.keys(FIELD_LABELS).find((f) => target.includes(f));
      return res.status(409).json({ message: `This ${FIELD_LABELS[field] ?? 'value'} is already in use.` });
    }
    if (err.code === 'P2025') return res.status(404).json({ message: 'Resource not found.' });
    if (err.code === 'P2003') return res.status(400).json({ message: 'A referenced record does not exist.' });
  }
  if (err instanceof Prisma.PrismaClientValidationError) {
    logger.warn(`Prisma validation error on ${req.method} ${req.originalUrl}: ${err.message.split('\n').pop()}`);
    return res.status(400).json({ message: 'Invalid request data.' });
  }
  logger.error(`${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ message: 'Something went wrong on our side. Please try again.' });
}
