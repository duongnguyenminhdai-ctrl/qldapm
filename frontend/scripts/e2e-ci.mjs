import assert from "node:assert";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(frontendRoot, "..");
const backendRoot = path.join(repoRoot, "backend");

const requireFromBackend = createRequire(path.join(backendRoot, "package.json"));
const mongoose = requireFromBackend("mongoose");
const User = requireFromBackend("./src/models/User");

const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT || 5000);
const FRONTEND_PORT = Number(process.env.E2E_FRONTEND_PORT || 3000);
const BACKEND_URL = `http://localhost:${BACKEND_PORT}`;
const FRONTEND_URL = `http://localhost:${FRONTEND_PORT}`;
const MONGO_URI =
  process.env.CI_MONGO_URI ||
  process.env.E2E_MONGO_URI ||
  "mongodb://127.0.0.1:27017/vsr_e2e_test";

async function waitForUrl(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return res;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function run() {
  const dbName = MONGO_URI.split("/").pop().split("?")[0];
  if (!dbName.endsWith("_test")) {
    throw new Error(`Refusing to run E2E tests against non-test DB "${dbName}"`);
  }

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 8000 });
  await mongoose.connection.dropDatabase();

  const backendProc = spawn(process.execPath, ["server.js"], {
    cwd: backendRoot,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(BACKEND_PORT),
      MONGO_URI,
      JWT_SECRET: "ci-e2e-jwt-secret-key-at-least-32-chars",
      CLIENT_URL: FRONTEND_URL,
      DEFAULT_ADMIN_EMAIL: "e2e-admin@studyroom.test",
      DEFAULT_ADMIN_PASSWORD: "E2eAdminPassword!123",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const nextBin = path.join(frontendRoot, "node_modules", "next", "dist", "bin", "next");
  const frontendProc = spawn(
    process.execPath,
    [nextBin, "start", "-p", String(FRONTEND_PORT), "-H", "localhost"],
    {
      cwd: frontendRoot,
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let backendLogs = "";
  let frontendLogs = "";
  backendProc.stdout.on("data", (d) => { backendLogs += d.toString(); });
  backendProc.stderr.on("data", (d) => { backendLogs += d.toString(); });
  frontendProc.stdout.on("data", (d) => { frontendLogs += d.toString(); });
  frontendProc.stderr.on("data", (d) => { frontendLogs += d.toString(); });

  let browser = null;
  try {
    await Promise.all([
      waitForUrl(`${BACKEND_URL}/api/health`),
      waitForUrl(`${FRONTEND_URL}/`),
    ]);

    const e2eEmail = "e2e-student@studyroom.test";
    const e2ePassword = "StudentPassword!123";
    await User.create({
      name: "E2E Student",
      email: e2eEmail,
      password: e2ePassword,
      isVerified: true,
      role: "USER",
      status: "ACTIVE",
    });

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Verify framing security headers on /
    const rootRes = await page.goto(`${FRONTEND_URL}/`, { waitUntil: "domcontentloaded" });
    assert(rootRes && rootRes.ok(), "Root page must return 200");
    const headers = rootRes.headers();
    assert.strictEqual(headers["x-frame-options"], "SAMEORIGIN");
    assert(
      (headers["content-security-policy"] || "").includes("frame-ancestors 'self'"),
      "CSP header must include frame-ancestors 'self'"
    );

    // 2. Verify IntroGate blocks direct /dashboard & open-redirect callbackUrl on /login
    await page.goto(`${FRONTEND_URL}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForURL((url) => url.pathname === "/", { timeout: 10000 });

    await page.goto(`${FRONTEND_URL}/login?callbackUrl=https://evil.example.com`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForURL((url) => url.pathname === "/", { timeout: 10000 });

    // 3. Proceed through Intro (3D bookshelf) via button click -> /login
    const proceedBtn = page.getByRole("button", { name: /Đăng nhập|Vào Hệ Thống/i }).first();
    await proceedBtn.waitFor({ state: "visible", timeout: 10000 });
    await proceedBtn.click();

    await page.waitForSelector("#login-email", { timeout: 10000 });
    assert.strictEqual(new URL(page.url()).pathname, "/login");

    // 4. Log in with seeded test account -> redirects cleanly to /dashboard (never evil.example.com)
    await page.fill("#login-email", e2eEmail);
    await page.fill("#login-password", e2ePassword);
    await page.click("#btn-login-submit");

    await page.waitForURL((url) => url.pathname === "/dashboard", { timeout: 15000 });

    const storedToken = await page.evaluate(() => window.localStorage.getItem("vsr_token"));
    assert(storedToken && storedToken.length > 20, "Auth token must be saved in localStorage");

    // 4b. Verify F5 / Reload on /dashboard stays on /dashboard (does not kick back to Intro)
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector('a[href="/profile"]', { timeout: 15000 });
    assert.strictEqual(new URL(page.url()).pathname, "/dashboard", "Reloading /dashboard must stay on /dashboard");

    // 4c. Verify typing a direct URL + Enter in the SAME tab (even after login) kicks back to Intro "/"
    await page.goto(`${FRONTEND_URL}/profile`, { waitUntil: "domcontentloaded" });
    await page.waitForURL((url) => url.pathname === "/", { timeout: 10000 });

    // Re-enter via Intro -> logged-in user goes straight back to /dashboard
    const reenterBtn = page.getByRole("button", { name: /Đăng nhập|Vào Hệ Thống/i }).first();
    await reenterBtn.waitFor({ state: "visible", timeout: 10000 });
    await reenterBtn.click();
    await page.waitForURL((url) => url.pathname === "/dashboard", { timeout: 15000 });

    // 5. Navigate via SPA link in Dashboard header to /profile (preserving IntroGate session)
    const profileLink = page.locator('a[href="/profile"]').first();
    await profileLink.waitFor({ state: "visible", timeout: 15000 });
    await profileLink.click();

    await page.waitForURL((url) => url.pathname === "/profile", { timeout: 15000 });
    // 5b. Verify F5 / Reload on /profile also stays on /profile
    await page.reload({ waitUntil: "domcontentloaded" });
    const securityTabBtn = page.getByRole("button", { name: /Đổi mật khẩu & Bảo mật/i });
    await securityTabBtn.waitFor({ state: "visible", timeout: 15000 });
    assert.strictEqual(new URL(page.url()).pathname, "/profile", "Reloading /profile must stay on /profile");
    await securityTabBtn.click();
    await page.waitForSelector("input[type='password']", { timeout: 15000 });

    assert.deepStrictEqual(pageErrors, [], `Unexpected browser pageerrors: ${pageErrors.join("; ")}`);
    console.log("[E2E] All Playwright browser E2E checks passed.");
  } catch (err) {
    console.error("[E2E] FAILED:", err);
    if (backendLogs) console.error("--- Backend Logs ---\n" + backendLogs.slice(-2000));
    if (frontendLogs) console.error("--- Frontend Logs ---\n" + frontendLogs.slice(-2000));
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    try {
      backendProc.kill("SIGTERM");
    } catch (_) {}
    try {
      frontendProc.kill("SIGTERM");
    } catch (_) {}
    try {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    } catch (_) {}
  }
}

run();
