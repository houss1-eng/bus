/**
 * Creates the first administrator of a fresh (production) database, or resets an
 * administrator's password:
 *
 *   npm run create-admin -w server -- --email it@your-school.tn --name "Amira Belhadj"
 *
 * The password is read from the ADMIN_PASSWORD environment variable, otherwise it is
 * asked for (hidden) in the terminal. Other administrators can then be managed in the app.
 */
import readline from 'node:readline';
import { connectDatabase, prisma, runMigrations } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { email as emailRule, password as passwordRule } from '../src/middleware/validate.js';
import { hashPassword } from '../src/routes/auth.routes.js';
import { audit } from '../src/services/audit.service.js';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    rl._writeToOutput = (text) => {
      if (!muted) rl.output.write(text);
    };
    rl.question(question, (answer) => {
      rl.output.write('\n');
      rl.close();
      resolve(answer);
    });
    muted = true;
  });
}

const parsedEmail = emailRule.safeParse(arg('email') ?? '');
const email = parsedEmail.success ? parsedEmail.data : '';
const fullName = String(arg('name') ?? '').trim();
if (!email || fullName.length < 2 || fullName.length > 120) {
  console.error('Usage: npm run create-admin -w server -- --email admin@your-school.tn --name "Full Name"');
  process.exit(1);
}

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  if (!process.stdin.isTTY) {
    console.error('Set ADMIN_PASSWORD or run this command in an interactive terminal.');
    process.exit(1);
  }
  password = await askHidden('Password (min. 8 characters, with a letter and a number): ');
  const again = await askHidden('Repeat the password: ');
  if (password !== again) {
    console.error('The passwords do not match.');
    process.exit(1);
  }
}
if (!passwordRule.safeParse(password).success) {
  console.error('The password needs at least 8 characters, including a letter and a number.');
  process.exit(1);
}

try {
  await connectDatabase();
  if (env.runMigrations) runMigrations();
  const hash = await hashPassword(password);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.role !== 'admin') {
    console.error(`${email} belongs to a ${existing.role} account. Use another email address for the administrator.`);
    process.exitCode = 1;
  } else if (existing) {
    // A new password also signs the administrator out everywhere.
    await prisma.user.update({ where: { id: existing.id }, data: { password: hash, isActive: true, tokenVersion: { increment: 1 } } });
    await audit(null, 'user.update', { entityType: 'user', entityId: existing.id, summary: `Reset the password of administrator ${existing.fullName} (command line)` });
    console.log(`Password updated for administrator ${existing.fullName} <${email}>.`);
  } else {
    const user = await prisma.user.create({ data: { fullName, email, password: hash, role: 'admin' } });
    await audit(null, 'user.create', { entityType: 'user', entityId: user.id, summary: `Created administrator ${fullName} (command line)` });
    console.log(`Administrator ${fullName} <${email}> created. Sign in at ${env.clientUrls[0] ?? 'the app'}.`);
  }
} catch (err) {
  console.error(`Could not create the administrator: ${err.message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
