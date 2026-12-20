import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type BrowserContext, type Page } from '@playwright/test';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(CURRENT_DIR, '../../../..');
export const WEB_DIST_DIR = path.resolve(REPO_ROOT, 'apps/web/dist');
export const DEFAULT_ADMIN_EMAIL = 'admin@hearthside.test';

export interface E2EServerHandle {
  readonly serverOrigin: string;
  readonly tmpDir: string;
  readonly adminEmail: string;
  readonly stop: () => Promise<void>;
}

export interface TestAuthUser {
  readonly id: string;
  readonly email: string;
  readonly nickname: string;
  readonly role: 'admin' | 'member';
  readonly status: 'approved' | 'pending' | 'denied';
  readonly isChild: boolean;
  readonly avatarSource: 'google' | 'preset';
  readonly avatarUrl?: string;
  readonly presetAvatarId: string;
  readonly accent: string;
}

export interface TestLoginInput {
  readonly email: string;
  readonly name?: string;
  readonly sub?: string;
  readonly pictureUrl?: string;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to allocate ephemeral port')));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/healthz`);
      if (res.ok) return;
    } catch {
      // Server still starting up.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for Go server healthz at ${baseUrl}`);
}

export function resolveOrBuildServerBinary(tmpDir: string): string {
  const envBin = process.env.HEARTHSIDE_E2E_SERVER_BIN?.trim();
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }
  const built = path.join(tmpDir, 'hearthside-api');
  execFileSync('go', ['build', '-o', built, './cmd/server'], {
    cwd: path.join(REPO_ROOT, 'services/api'),
    stdio: 'pipe',
  });
  return built;
}

export async function startE2EServer(opts?: {
  readonly adminEmail?: string;
  readonly extraEnv?: Readonly<Record<string, string>>;
}): Promise<E2EServerHandle> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearthside-e2e-'));
  const port = await getFreePort();
  const serverOrigin = `http://127.0.0.1:${port}`;
  const adminEmail = (opts?.adminEmail ?? DEFAULT_ADMIN_EMAIL).toLowerCase();
  const binPath = resolveOrBuildServerBinary(tmpDir);

  const serverProc: ChildProcess = spawn(binPath, [], {
    env: {
      ...process.env,
      HEARTHSIDE_ADDR: `127.0.0.1:${port}`,
      HEARTHSIDE_DB_PATH: path.join(tmpDir, 'hearthside.db'),
      HEARTHSIDE_WEB_DIR: WEB_DIST_DIR,
      HEARTHSIDE_PUBLIC_BASE_URL: serverOrigin,
      HEARTHSIDE_COOKIE_SECURE: 'false',
      HEARTHSIDE_RATE_LIMIT_ENABLED: 'false',
      HEARTHSIDE_PUZZLE_SCHEDULER_ENABLED: 'false',
      HEARTHSIDE_LOG_LEVEL: 'warn',
      HEARTHSIDE_TEST_AUTH: '1',
      HEARTHSIDE_ADMIN_EMAIL: adminEmail,
      ...(opts?.extraEnv ?? {}),
    },
    stdio: 'ignore',
  });

  await waitForHealth(serverOrigin);

  const stop = async () => {
    if (!serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        serverProc.once('exit', () => resolve());
        setTimeout(() => {
          if (!serverProc.killed) serverProc.kill('SIGKILL');
          resolve();
        }, 2000);
      });
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };

  return { serverOrigin, tmpDir, adminEmail, stop };
}

export async function testLogin(
  context: BrowserContext,
  serverOrigin: string,
  input: TestLoginInput,
): Promise<TestAuthUser> {
  const res = await context.request.post(`${serverOrigin}/api/v1/auth/test-login`, {
    headers: { Origin: serverOrigin },
    data: input,
  });
  expect(res.status(), `test-login for ${input.email} failed`).toBe(200);
  const body = (await res.json()) as { user: TestAuthUser };
  return body.user;
}

export async function preapproveEmailAsAdmin(
  adminContext: BrowserContext,
  serverOrigin: string,
  email: string,
  isChild = false,
): Promise<void> {
  const res = await adminContext.request.post(`${serverOrigin}/api/v1/admin/preapprove`, {
    headers: { Origin: serverOrigin },
    data: { email, isChild },
  });
  expect([200, 201], `preapprove ${email} failed: ${res.status()}`).toContain(res.status());
}

export async function signInAndOpenApp(
  page: Page,
  serverOrigin: string,
  input: TestLoginInput & { readonly expectPending?: boolean },
): Promise<TestAuthUser> {
  const user = await testLogin(page.context(), serverOrigin, input);
  await page.goto(serverOrigin);
  if (input.expectPending) {
    await expect(page.getByRole('heading', { name: 'Waiting for Approval' })).toBeVisible({
      timeout: 15_000,
    });
  } else {
    await expect(page.getByText(`Welcome, ${user.nickname}`)).toBeVisible({
      timeout: 15_000,
    });
  }
  return user;
}
