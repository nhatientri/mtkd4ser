/**
 * Capture authentic, post-round-20 screenshots of the live React QA Dashboard
 * (fig_4_11.png Overview + live WS escalation banner, fig_4_12.png Session Detail
 * with Source: chrome_extension, fig_4_13.png Admin & Escalation Rules with Reset Password)
 * against an isolated temporary SQLite backend + Vite preview server.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const FIG_DIR = path.join(REPO_ROOT, "local", "thesis", "latex", "Images");
const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const require = createRequire(path.join(REPO_ROOT, "chrome-extension", "package.json"));
const puppeteer = require("puppeteer-core");

const API_PORT = 18766;
const UI_PORT = 15173;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const UI_URL = `http://127.0.0.1:${UI_PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function apiJson(method, p, token, body) {
  const res = await fetch(`${API_URL}${p}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtkd4ser-shot-"));
  const dbPath = path.join(tmpDir, "demo.db");

  // 1. Start isolated backend
  const backend = spawn(
    path.join(REPO_ROOT, "backend", ".venv", "bin", "python"),
    ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(API_PORT), "--ws-max-size", "65536", "--no-proxy-headers", "--log-level", "warning"],
    {
      cwd: path.join(REPO_ROOT, "backend"),
      env: {
        ...process.env,
        DATABASE_URL: `sqlite:///${dbPath}`,
        JWT_SECRET: "screenshot-secret-key-at-least-32-characters-long-ok",
        SEED_DEMO_DATA: "true",
        CORS_ORIGINS: `${UI_URL},http://localhost:${UI_PORT}`,
        ALLOWED_HOSTS: "localhost,127.0.0.1,[::1]",
      },
      stdio: "ignore",
    }
  );

  // 2. Start Vite dev server pointing to our isolated backend
  const frontend = spawn(
    "npx",
    ["vite", "--host", "127.0.0.1", "--port", String(UI_PORT), "--strictPort"],
    {
      cwd: path.join(REPO_ROOT, "dashboard"),
      env: { ...process.env, VITE_API_URL: API_URL },
      stdio: "ignore",
    }
  );

  let browser;
  try {
    await waitForHttp(`${API_URL}/health`);
    await waitForHttp(UI_URL);

    // Seed a rich chrome_extension completed call with realistic 4-emotion trajectory
    const agentLogin = await apiJson("POST", "/api/auth/login", null, {
      email: "agent@mtkd4ser.com",
      password: "agent123",
    });
    const agentTok = agentLogin.access_token;

    const sess = await apiJson("POST", "/api/sessions", agentTok, {
      title: "Live Support Call #5012 (EN)",
      language: "en",
      source: "chrome_extension",
      client_key: "chrome:1797230000000",
    });

    const trajectory = [
      ["neutral",   0.74, { anger: 0.05, happiness: 0.14, neutral: 0.74, sadness: 0.07 }],
      ["happiness", 0.68, { anger: 0.04, happiness: 0.68, neutral: 0.22, sadness: 0.06 }],
      ["neutral",   0.64, { anger: 0.12, happiness: 0.16, neutral: 0.64, sadness: 0.08 }],
      ["sadness",   0.62, { anger: 0.14, happiness: 0.05, neutral: 0.19, sadness: 0.62 }],
      ["anger",     0.79, { anger: 0.79, happiness: 0.03, neutral: 0.11, sadness: 0.07 }],
      ["anger",     0.88, { anger: 0.88, happiness: 0.02, neutral: 0.06, sadness: 0.04 }],
      ["anger",     0.84, { anger: 0.84, happiness: 0.02, neutral: 0.09, sadness: 0.05 }],
      ["neutral",   0.69, { anger: 0.15, happiness: 0.08, neutral: 0.69, sadness: 0.08 }],
      ["happiness", 0.72, { anger: 0.04, happiness: 0.72, neutral: 0.19, sadness: 0.05 }],
      ["happiness", 0.78, { anger: 0.03, happiness: 0.78, neutral: 0.15, sadness: 0.04 }],
    ];
    const events = trajectory.map(([emotion, confidence, probs], i) => ({
      start_s: i * 2.0,
      end_s: i * 2.0 + 6.0,
      state: "emotion",
      emotion,
      confidence,
      probs,
    }));
    await apiJson("POST", `/api/sessions/${sess.id}/events`, agentTok, { events });
    await apiJson("POST", `/api/sessions/${sess.id}/complete`, agentTok, { duration_s: 24.0, speech_s: 24.0 });

    // Launch browser and log in as Admin (can view Overview, SessionDetail, and Admin)
    browser = await puppeteer.launch({
      executablePath: CHROME_BIN,
      headless: "new",
      args: ["--no-sandbox", "--disable-gpu"],
      defaultViewport: { width: 1360, height: 860, deviceScaleFactor: 2 },
    });
    const page = await browser.newPage();

    await page.goto(`${UI_URL}/login`, { waitUntil: "networkidle0" });
    await page.type('input[type="email"]', "admin@mtkd4ser.com");
    await page.type('input[type="password"]', "admin123");
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle0" }),
      page.click('button[type="submit"]'),
    ]);
    await sleep(900);

    // Trigger a live WebSocket escalation alert from an active chrome_extension call so the red toast appears on Overview!
    const liveSess = await apiJson("POST", "/api/sessions", agentTok, {
      title: "Live Billing Escalation #5018 (FR)",
      language: "fr",
      source: "chrome_extension",
      client_key: "chrome:1797230099000",
    });
    await apiJson("POST", `/api/sessions/${liveSess.id}/events`, agentTok, {
      events: [
        { start_s: 0.0, end_s: 6.0, state: "emotion", emotion: "anger", confidence: 0.87, probs: { anger: 0.87, happiness: 0.02, neutral: 0.07, sadness: 0.04 } },
        { start_s: 2.0, end_s: 8.0, state: "emotion", emotion: "anger", confidence: 0.91, probs: { anger: 0.91, happiness: 0.01, neutral: 0.05, sadness: 0.03 } },
      ],
    });
    await sleep(800);
    // Refresh Overview so KPI card & sidebar badge match cleanly
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Refresh"));
      btn?.click();
    });
    await sleep(700);

    // fig_4_11: Overview Analytics + live WebSocket alert toast
    await page.screenshot({ path: path.join(FIG_DIR, "fig_4_11.png") });
    console.log("Captured fig_4_11.png");

    // fig_4_12: Session Detail for our completed chrome_extension session
    await page.goto(`${UI_URL}/sessions/${sess.id}`, { waitUntil: "networkidle0" });
    await sleep(800);
    await page.screenshot({ path: path.join(FIG_DIR, "fig_4_12.png") });
    console.log("Captured fig_4_12.png");

    // fig_4_13: Admin & Escalation Rules (click sidebar nav to preserve SPA state)
    await page.evaluate(() => {
      const link = [...document.querySelectorAll("a")].find((a) => a.textContent?.includes("Admin & Rules"));
      link?.click();
    });
    await sleep(900);
    await page.screenshot({ path: path.join(FIG_DIR, "fig_4_13.png") });
    console.log("Captured fig_4_13.png");
  } finally {
    if (browser) await browser.close();
    backend.kill("SIGTERM");
    frontend.kill("SIGTERM");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
