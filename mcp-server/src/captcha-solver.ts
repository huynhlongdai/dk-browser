/**
 * DK Browser — CAPTCHA Solver Module
 *
 * Tầng 1 — Prevention:   fingerprint tốt → Google/CF ít trigger CAPTCHA
 * Tầng 2 — Auto-click:   checkbox "I'm not a robot" đơn giản
 * Tầng 3 — API solving:  2captcha / CapSolver / AntiCaptcha → token injection
 *
 * Supported types:
 *  - reCAPTCHA v2 (checkbox + image challenge)
 *  - reCAPTCHA v3 (invisible, score-based)
 *  - hCaptcha
 *  - Cloudflare Turnstile
 *  - Simple checkbox / basic text
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";
import { homedir } from "os";
import type { CdpClient } from "./cdp-client.js";

// ─── Config ──────────────────────────────────────────────────────────────────

const CONFIG_DIR  = join(homedir(), ".cascade-browser-profiles");
const CONFIG_PATH = join(CONFIG_DIR, "captcha-config.json");

export type CaptchaBackend = "2captcha" | "capsolver" | "anticaptcha";

export interface CaptchaConfig {
  backend: CaptchaBackend;
  apiKey: string;
  /** Max wait for solution in ms (default 120000) */
  timeout?: number;
}

export function loadCaptchaConfig(): CaptchaConfig | null {
  try {
    if (!existsSync(CONFIG_PATH)) return null;
    return JSON.parse(readFileSync(CONFIG_PATH, "utf-8")) as CaptchaConfig;
  } catch { return null; }
}

export function saveCaptchaConfig(cfg: CaptchaConfig): void {
  if (!existsSync(CONFIG_DIR)) mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf-8");
}

// ─── Detection ───────────────────────────────────────────────────────────────

export type CaptchaType =
  | "recaptcha-v2"
  | "recaptcha-v3"
  | "hcaptcha"
  | "turnstile"
  | "checkbox"
  | "none";

export interface CaptchaDetectResult {
  type: CaptchaType;
  siteKey?: string;
  action?: string;       // reCAPTCHA v3 action
  frameUrl?: string;
}

const DETECT_SCRIPT = `
(function() {
  // reCAPTCHA v2
  const rc2 = document.querySelector('.g-recaptcha[data-sitekey], [data-widget-type="RECAPTCHA"]');
  if (rc2) {
    return { type: 'recaptcha-v2', siteKey: rc2.getAttribute('data-sitekey') || '' };
  }
  // reCAPTCHA v2 inside iframe
  const iframes = [...document.querySelectorAll('iframe[src*="recaptcha"]')];
  if (iframes.length) {
    const src = iframes[0].src;
    const m = src.match(/[?&]k=([^&]+)/);
    return { type: 'recaptcha-v2', siteKey: m ? m[1] : '' };
  }
  // reCAPTCHA v3
  if (window.grecaptcha && window.grecaptcha.execute) {
    const scripts = [...document.querySelectorAll('script[src*="recaptcha"]')];
    for (const s of scripts) {
      const m = s.src.match(/render=([^&]+)/);
      if (m && m[1] !== 'explicit') return { type: 'recaptcha-v3', siteKey: m[1] };
    }
  }
  // hCaptcha
  const hc = document.querySelector('.h-captcha[data-sitekey], iframe[src*="hcaptcha"]');
  if (hc) {
    const sk = hc.getAttribute('data-sitekey') ||
      (hc.tagName === 'IFRAME' ? (hc.src.match(/[?&]sitekey=([^&]+)/)||[])[1] : '');
    return { type: 'hcaptcha', siteKey: sk || '' };
  }
  // Cloudflare Turnstile
  const ts = document.querySelector('.cf-turnstile[data-sitekey], iframe[src*="turnstile"]');
  if (ts) {
    const sk = ts.getAttribute('data-sitekey') ||
      (ts.tagName === 'IFRAME' ? (ts.src.match(/[?&]sitekey=([^&]+)/)||[])[1] : '');
    return { type: 'turnstile', siteKey: sk || '' };
  }
  // Simple checkbox (reCAPTCHA checkbox rendered)
  const cb = document.querySelector('.recaptcha-checkbox, #recaptcha-anchor');
  if (cb) return { type: 'checkbox', siteKey: '' };
  return { type: 'none' };
})()
`;

export async function detectCaptcha(client: CdpClient): Promise<CaptchaDetectResult> {
  try {
    const result = await client.send("Runtime.evaluate", {
      expression: DETECT_SCRIPT,
      returnByValue: true,
    }) as { result: { value: CaptchaDetectResult } };
    return result.result.value ?? { type: "none" };
  } catch {
    return { type: "none" };
  }
}

// ─── Auto-click (tầng 2 — không cần API) ─────────────────────────────────────

const AUTOCLICK_SCRIPT = `
(async function() {
  // Wait for reCAPTCHA iframe to load
  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  // Try to click reCAPTCHA checkbox inside iframe
  const frames = document.querySelectorAll('iframe[src*="recaptcha/api2/anchor"], iframe[src*="recaptcha/enterprise/anchor"]');
  if (frames.length) {
    // Can't access cross-origin iframe directly — signal parent to simulate click
    const anchor = document.querySelector('.g-recaptcha');
    if (anchor) { anchor.click(); await wait(500); }
  }
  // Direct checkbox click
  const checkbox = document.querySelector('#recaptcha-anchor, .recaptcha-checkbox-border');
  if (checkbox) { checkbox.click(); await wait(500); }

  // hCaptcha checkbox
  const hcFrame = document.querySelector('iframe[src*="hcaptcha"][src*="/checkbox"]');
  if (hcFrame) {
    // Trigger hcaptcha programmatically
    if (window.hcaptcha) {
      try { window.hcaptcha.execute(); } catch(e) {}
    }
  }

  return 'clicked';
})()
`;

export async function autoClickCaptcha(client: CdpClient): Promise<boolean> {
  try {
    await client.send("Runtime.evaluate", {
      expression: AUTOCLICK_SCRIPT,
      awaitPromise: true,
      silent: true,
    });
    return true;
  } catch { return false; }
}

// ─── Token injection ──────────────────────────────────────────────────────────

function buildInjectScript(type: CaptchaType, token: string): string {
  if (type === "recaptcha-v2" || type === "recaptcha-v3") {
    return `
(function(token) {
  // Set hidden textarea value
  const ta = document.getElementById('g-recaptcha-response') ||
             document.querySelector('[name="g-recaptcha-response"]');
  if (ta) { ta.value = token; ta.dispatchEvent(new Event('change')); }

  // Trigger grecaptcha callback
  if (window.___grecaptcha_cfg) {
    const clients = window.___grecaptcha_cfg.clients || {};
    for (const k of Object.keys(clients)) {
      const client = clients[k];
      for (const key of Object.keys(client)) {
        const obj = client[key];
        if (obj && typeof obj.callback === 'function') {
          try { obj.callback(token); } catch(e) {}
        }
      }
    }
  }
  // reCAPTCHA v3 resolve
  if (window.__grecaptcha_cfg && window.__grecaptcha_cfg.fns) {
    for (const fn of window.__grecaptcha_cfg.fns) {
      try { fn(token); } catch(e) {}
    }
  }
})(${JSON.stringify(token)})
`;
  }
  if (type === "hcaptcha") {
    return `
(function(token) {
  const r = document.querySelector('[name="h-captcha-response"]') ||
            document.querySelector('textarea[name="h-captcha-response"]');
  if (r) { r.value = token; r.dispatchEvent(new Event('change')); }
  // Trigger callback
  if (window.hcaptcha && window.hcaptcha.getResponse) {
    const widgets = document.querySelectorAll('.h-captcha[data-hcaptcha-widget-id]');
    for (const w of widgets) {
      const id = w.getAttribute('data-hcaptcha-widget-id');
      if (id && window.hcaptcha.getResponse(id) === '') {
        try {
          const cfg = window.hcaptcha.__cfg || {};
          const cb = cfg.callback;
          if (typeof cb === 'function') cb(token);
        } catch(e) {}
      }
    }
  }
})(${JSON.stringify(token)})
`;
  }
  if (type === "turnstile") {
    return `
(function(token) {
  const r = document.querySelector('[name="cf-turnstile-response"]');
  if (r) { r.value = token; r.dispatchEvent(new Event('change')); }
  // Trigger Turnstile callback
  if (window.turnstile) {
    const widgets = document.querySelectorAll('.cf-turnstile[data-cf-turnstile-uid]');
    for (const w of widgets) {
      const id = w.getAttribute('data-cf-turnstile-uid');
      if (id) {
        try { window.turnstile.__cf_chl_opt?.chlApiWidgetManager?.getWidget(id)?.verifyCallback?.(token); } catch(e) {}
      }
    }
  }
})(${JSON.stringify(token)})
`;
  }
  return "";
}

export async function injectToken(client: CdpClient, type: CaptchaType, token: string): Promise<void> {
  const script = buildInjectScript(type, token);
  if (!script) return;
  await client.send("Runtime.evaluate", { expression: script, silent: true });
}

// ─── API backends ─────────────────────────────────────────────────────────────

async function fetchJson(url: string, opts?: RequestInit): Promise<unknown> {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

async function pollUntil<T>(
  fn: () => Promise<T | null>,
  timeout = 120000,
  interval = 5000,
): Promise<T> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await fn();
    if (result !== null) return result;
    await new Promise(r => setTimeout(r, interval));
  }
  throw new Error("CAPTCHA solve timeout");
}

// ── 2captcha ─────────────────────────────────────────────────────────────────

async function solve2Captcha(
  cfg: CaptchaConfig,
  detected: CaptchaDetectResult,
  pageUrl: string,
): Promise<string> {
  const base = "https://2captcha.com";

  // Build submit params
  const params = new URLSearchParams({ key: cfg.apiKey, json: "1", pageurl: pageUrl });
  if (detected.type === "recaptcha-v2" || detected.type === "checkbox") {
    params.set("method", "userrecaptcha");
    params.set("googlekey", detected.siteKey ?? "");
  } else if (detected.type === "recaptcha-v3") {
    params.set("method", "userrecaptcha");
    params.set("googlekey", detected.siteKey ?? "");
    params.set("version", "v3");
    params.set("action", detected.action ?? "submit");
    params.set("min_score", "0.7");
  } else if (detected.type === "hcaptcha") {
    params.set("method", "hcaptcha");
    params.set("sitekey", detected.siteKey ?? "");
  } else if (detected.type === "turnstile") {
    params.set("method", "turnstile");
    params.set("sitekey", detected.siteKey ?? "");
  }

  const submit = await fetchJson(`${base}/in.php?${params}`) as { status: number; request: string };
  if (submit.status !== 1) throw new Error(`2captcha submit failed: ${submit.request}`);
  const taskId = submit.request;

  return pollUntil(async () => {
    const res = await fetchJson(
      `${base}/res.php?key=${cfg.apiKey}&action=get&id=${taskId}&json=1`
    ) as { status: number; request: string };
    if (res.status === 1) return res.request;
    if (res.request === "ERROR_CAPTCHA_UNSOLVABLE") throw new Error("CAPTCHA unsolvable");
    return null;
  }, cfg.timeout ?? 120000);
}

// ── CapSolver ─────────────────────────────────────────────────────────────────

async function solveCapSolver(
  cfg: CaptchaConfig,
  detected: CaptchaDetectResult,
  pageUrl: string,
): Promise<string> {
  const base = "https://api.capsolver.com";

  let taskType = "";
  if (detected.type === "recaptcha-v2" || detected.type === "checkbox") taskType = "ReCaptchaV2TaskProxyless";
  else if (detected.type === "recaptcha-v3") taskType = "ReCaptchaV3TaskProxyless";
  else if (detected.type === "hcaptcha") taskType = "HCaptchaTaskProxyless";
  else if (detected.type === "turnstile") taskType = "AntiTurnstileTaskProxyless";
  else throw new Error(`CapSolver: unsupported type ${detected.type}`);

  const taskPayload: Record<string, unknown> = {
    type: taskType,
    websiteURL: pageUrl,
    websiteKey: detected.siteKey ?? "",
  };
  if (detected.type === "recaptcha-v3") {
    taskPayload.pageAction = detected.action ?? "submit";
    taskPayload.minScore = 0.7;
  }

  const create = await fetchJson(`${base}/createTask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientKey: cfg.apiKey, task: taskPayload }),
  }) as { errorId: number; taskId?: string; errorDescription?: string };

  if (create.errorId !== 0) throw new Error(`CapSolver error: ${create.errorDescription}`);
  const taskId = create.taskId!;

  return pollUntil(async () => {
    const res = await fetchJson(`${base}/getTaskResult`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientKey: cfg.apiKey, taskId }),
    }) as { errorId: number; status: string; solution?: { gRecaptchaResponse?: string; token?: string; userAgent?: string } };
    if (res.errorId !== 0) throw new Error(`CapSolver poll error: ${JSON.stringify(res)}`);
    if (res.status === "ready") {
      return res.solution?.gRecaptchaResponse ?? res.solution?.token ?? "";
    }
    return null;
  }, cfg.timeout ?? 120000);
}

// ── AntiCaptcha ───────────────────────────────────────────────────────────────

async function solveAntiCaptcha(
  cfg: CaptchaConfig,
  detected: CaptchaDetectResult,
  pageUrl: string,
): Promise<string> {
  const base = "https://api.anti-captcha.com";

  let taskType = "";
  if (detected.type === "recaptcha-v2" || detected.type === "checkbox") taskType = "NoCaptchaTaskProxyless";
  else if (detected.type === "recaptcha-v3") taskType = "RecaptchaV3TaskProxyless";
  else if (detected.type === "hcaptcha") taskType = "HCaptchaTaskProxyless";
  else if (detected.type === "turnstile") taskType = "AntiTurnstileTaskProxyless";
  else throw new Error(`AntiCaptcha: unsupported type ${detected.type}`);

  const taskPayload: Record<string, unknown> = {
    type: taskType,
    websiteURL: pageUrl,
    websiteKey: detected.siteKey ?? "",
  };
  if (detected.type === "recaptcha-v3") {
    taskPayload.pageAction = detected.action ?? "submit";
    taskPayload.minScore = 0.7;
  }

  const create = await fetchJson(`${base}/createTask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientKey: cfg.apiKey, task: taskPayload }),
  }) as { errorId: number; taskId?: number; errorDescription?: string };

  if (create.errorId !== 0) throw new Error(`AntiCaptcha error: ${create.errorDescription}`);
  const taskId = create.taskId!;

  return pollUntil(async () => {
    const res = await fetchJson(`${base}/getTaskResult`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientKey: cfg.apiKey, taskId }),
    }) as { errorId: number; status: string; solution?: { gRecaptchaResponse?: string; token?: string } };
    if (res.errorId !== 0) throw new Error(`AntiCaptcha poll error`);
    if (res.status === "ready") {
      return res.solution?.gRecaptchaResponse ?? res.solution?.token ?? "";
    }
    return null;
  }, cfg.timeout ?? 120000);
}

// ─── Main solve entry point ───────────────────────────────────────────────────

export interface SolveResult {
  type: CaptchaType;
  token: string;
  method: "api" | "autoclick" | "none";
  backend?: string;
}

export async function solveCaptcha(
  client: CdpClient,
  pageUrl: string,
  opts?: { forceBackend?: boolean },
): Promise<SolveResult> {
  const detected = await detectCaptcha(client);

  if (detected.type === "none") {
    return { type: "none", token: "", method: "none" };
  }

  const cfg = loadCaptchaConfig();

  // Tầng 2: auto-click for simple checkbox (no API needed)
  if (detected.type === "checkbox" && !opts?.forceBackend) {
    await autoClickCaptcha(client);
    return { type: "checkbox", token: "", method: "autoclick" };
  }

  // Tầng 3: API solving
  if (!cfg) {
    // Try auto-click as last resort
    await autoClickCaptcha(client);
    throw new Error(
      `CAPTCHA detected (${detected.type}, sitekey: ${detected.siteKey}) but no API key configured.\n` +
      `Use captcha_config to set your 2captcha/CapSolver/AntiCaptcha API key.`
    );
  }

  let token: string;
  if (cfg.backend === "2captcha") {
    token = await solve2Captcha(cfg, detected, pageUrl);
  } else if (cfg.backend === "capsolver") {
    token = await solveCapSolver(cfg, detected, pageUrl);
  } else {
    token = await solveAntiCaptcha(cfg, detected, pageUrl);
  }

  await injectToken(client, detected.type, token);

  return { type: detected.type, token, method: "api", backend: cfg.backend };
}
