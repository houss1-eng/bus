import { z } from 'zod';
import { badRequest } from '../utils/errors.js';
import { HM_REGEX } from '../utils/time.js';

/** Validates req.body (replacing it with the parsed value) or req.query (exposed as req.validQuery). */
export const validate =
  (schema, source = 'body') =>
  (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = issue?.path?.join('.') || 'input';
      return next(badRequest(`Invalid ${field}: ${issue?.message ?? 'validation failed'}`, result.error.flatten()));
    }
    if (source === 'body') req.body = result.data;
    else req.validQuery = result.data;
    next();
  };

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v) => typeof v === 'string' && UUID_REGEX.test(v);

// ─── Shared schema helpers ──────────────────────────────────────────────
export const idSchema = z.string().refine(isId, 'must be a valid id');
export const nullableId = z.union([idSchema, z.literal(''), z.null()]).transform((v) => (v ? v : null));
export const hhmm = z.string().regex(HM_REGEX, 'must be HH:MM');
export const optionalHhmm = z.union([hhmm, z.literal('')]).optional();
export const email = z.string().trim().toLowerCase().email('must be a valid email').max(160);
export const password = z
  .string()
  .min(8, 'must be at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'must contain a letter')
  .regex(/\d/, 'must contain a number');
const phoneString = z
  .string()
  .trim()
  .max(30)
  .regex(/^[+\d\s().-]*$/, 'must be a valid phone number');
/** For create payloads (defaults to empty). */
export const phone = phoneString.optional().default('');
/** For update payloads (absent = unchanged). */
export const optionalPhone = phoneString.optional();
// Images are stored as small, client-resized data URLs (max ~1.5 MB)
export const imageDataUrl = z
  .string()
  .max(1_500_000, 'image is too large')
  .refine((v) => v === '' || /^data:image\/(png|jpe?g|webp|gif);base64,/.test(v) || /^https?:\/\//.test(v), 'must be an image')
  .optional();
export const latitude = z.number().finite().min(-90).max(90);
export const longitude = z.number().finite().min(-180).max(180);

export const paramId =
  (name = 'id') =>
  (req, _res, next) => {
    if (!isId(req.params[name])) return next(badRequest(`Invalid ${name}`));
    next();
  };
