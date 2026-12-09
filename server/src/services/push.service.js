import fs from 'node:fs';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

let messaging = null;
let initialised = false;

export const pushConfigured = () => Boolean(env.firebase.serviceAccount);

async function getMessagingClient() {
  if (initialised) return messaging;
  initialised = true;
  if (!pushConfigured()) return null;
  try {
    const raw = env.firebase.serviceAccount.trim();
    const credentials = JSON.parse(raw.startsWith('{') ? raw : fs.readFileSync(raw, 'utf8'));
    const { initializeApp, cert } = await import('firebase-admin/app');
    const { getMessaging } = await import('firebase-admin/messaging');
    initializeApp({ credential: cert(credentials) });
    messaging = getMessaging();
    logger.info('Firebase Cloud Messaging enabled');
  } catch (err) {
    logger.warn(`Firebase Cloud Messaging disabled: ${err.message}`);
    messaging = null;
  }
  return messaging;
}

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

/** Sends a push notification to every registered device of the given users. */
export async function sendPush(userIds, { title, body, data = {}, link = '/' }) {
  const client = await getMessagingClient();
  if (!client || !userIds.length) return;
  const users = await prisma.user.findMany({
    where: { id: { in: userIds }, isActive: true, pushNotifications: true },
    select: { id: true, fcmTokens: true },
  });
  const owners = [];
  const tokens = [];
  for (const u of users) {
    for (const t of u.fcmTokens ?? []) {
      tokens.push(t);
      owners.push(u);
    }
  }
  if (!tokens.length) return;
  const stringData = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v ?? '')]));
  for (let i = 0; i < tokens.length; i += 500) {
    const batch = tokens.slice(i, i + 500);
    const res = await client.sendEachForMulticast({
      tokens: batch,
      notification: { title, body },
      data: stringData,
      webpush: { fcmOptions: { link: `${env.clientUrls[0]}${link}` }, notification: { icon: '/bus-icon.svg' } },
    });
    const invalid = new Map();
    res.responses.forEach((r, idx) => {
      if (!r.success && INVALID_TOKEN_CODES.has(r.error?.code)) {
        const owner = owners[i + idx];
        if (!invalid.has(owner.id)) invalid.set(owner.id, new Set());
        invalid.get(owner.id).add(batch[idx]);
      }
    });
    for (const [ownerId, bad] of invalid) {
      const owner = users.find((u) => u.id === ownerId);
      await prisma.user.update({ where: { id: ownerId }, data: { fcmTokens: owner.fcmTokens.filter((t) => !bad.has(t)) } });
    }
  }
}
