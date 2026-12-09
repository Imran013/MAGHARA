import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { z } from 'zod';
import { createDb, type DbHandle } from '../../src/db/driver';
import { bootstrapOwner, ProvisionError, recoverStaff } from '../../src/server/staff';
import { parseStaffCliEnv } from './env';

export interface CliIo {
  /** Machine-readable result lines (the invite link). Terminal only, never a log. */
  out(line: string): void;
  err(line: string): void;
  /** Interactive confirmation; `undefined` when stdin is not a terminal. */
  prompt?: ((question: string) => Promise<string>) | undefined;
}

export interface CliRuntime {
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  io: CliIo;
  now?: () => Date;
  /** Test seam: use an existing database handle instead of connecting from `DATABASE_URL`. */
  handle?: DbHandle;
}

const emailSchema = z.email().max(254);

async function withDb<T>(rt: CliRuntime, run: (handle: DbHandle) => Promise<T>): Promise<T> {
  if (rt.handle) return run(rt.handle);
  const env = parseStaffCliEnv(rt.env);
  const handle = await createDb(env.DATABASE_URL, { poolMax: 1 });
  try {
    return await run(handle);
  } finally {
    await handle.close();
  }
}

function fail(rt: CliRuntime, error: unknown): number {
  // Operator-facing messages only: provisioning refusals and the key-names-only env error.
  const safe =
    error instanceof ProvisionError ||
    (error instanceof Error && error.message.startsWith('Invalid environment.'));
  rt.io.err(
    safe && error instanceof Error
      ? error.message
      : 'Command failed. Check the arguments and the environment.',
  );
  return 1;
}

/** `npm run staff:bootstrap -- --email <e> [--name <n>]` (ADR-018). */
export async function runBootstrap(rt: CliRuntime): Promise<number> {
  try {
    const { values } = parseArgs({
      args: [...rt.argv],
      options: { email: { type: 'string' }, name: { type: 'string' } },
      strict: true,
    });
    const email = emailSchema.safeParse(values.email);
    if (!email.success) {
      rt.io.err('Usage: staff:bootstrap --email <email> [--name <full name>]');
      return 2;
    }
    const adminOrigin = rt.handle
      ? (rt.env.ADMIN_ORIGIN ?? '')
      : parseStaffCliEnv(rt.env).ADMIN_ORIGIN;
    const result = await withDb(rt, (handle) =>
      bootstrapOwner(handle.db, {
        email: email.data,
        ...(values.name ? { fullName: values.name } : {}),
        adminOrigin,
        now: rt.now?.() ?? new Date(),
      }),
    );
    rt.io.err(
      `Owner invite created (valid until ${result.expiresAt.toISOString()}). Open the link below once, set a password, then sign in to enrol two-factor.`,
    );
    rt.io.out(result.inviteUrl);
    return 0;
  } catch (error) {
    return fail(rt, error);
  }
}

/** `npm run staff:recover -- --email <e> [--confirm <e>]` (ADR-018, break-glass). */
export async function runRecover(rt: CliRuntime): Promise<number> {
  try {
    const { values } = parseArgs({
      args: [...rt.argv],
      options: {
        email: { type: 'string' },
        confirm: { type: 'string' },
        'issue-reset-link': { type: 'boolean' },
      },
      strict: true,
    });
    const email = emailSchema.safeParse(values.email);
    if (!email.success) {
      rt.io.err(
        'Usage: staff:recover --email <email> [--issue-reset-link] [--confirm <same email>]',
      );
      return 2;
    }
    let confirmation = values.confirm;
    if (confirmation === undefined && rt.io.prompt) {
      confirmation = await rt.io.prompt(
        `This clears two-factor, recovery codes, sessions and the lock for ${email.data}.\nType the email address again to confirm: `,
      );
    }
    if (
      confirmation === undefined ||
      confirmation.trim().toLowerCase() !== email.data.toLowerCase()
    ) {
      rt.io.err('Not confirmed: pass --confirm <same email>, or run in a terminal and retype it.');
      return 2;
    }
    const issue = values['issue-reset-link'] === true;
    const adminOrigin = issue
      ? rt.handle
        ? (rt.env.ADMIN_ORIGIN ?? '')
        : parseStaffCliEnv(rt.env).ADMIN_ORIGIN
      : '';
    const result = await withDb(rt, (handle) =>
      recoverStaff(handle.db, {
        email: email.data,
        now: rt.now?.() ?? new Date(),
        ...(issue ? { issueResetLink: { adminOrigin } } : {}),
      }),
    );
    rt.io.err(
      `Recovered: two-factor reset, ${result.sessionsRevoked} session(s) revoked, ${result.recoveryCodesDeleted} recovery code(s) deleted, lock cleared. The next sign-in forces two-factor enrolment.`,
    );
    if (result.resetLink) {
      rt.io.err(
        `One-time password reset link (valid until ${result.resetLink.expiresAt.toISOString()}, works once, no second factor needed). Treat it like a password.`,
      );
      rt.io.out(result.resetLink.url);
    }
    return 0;
  } catch (error) {
    return fail(rt, error);
  }
}

export async function terminalPrompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}
