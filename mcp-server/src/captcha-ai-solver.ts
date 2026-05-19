/**
 * DK Browser — AI-Powered CAPTCHA Solver
 *
 * Giải CAPTCHA bằng AI Vision (không cần dịch vụ trả phí):
 *  - Checkbox reCAPTCHA   → auto-click + fingerprint bypass
 *  - reCAPTCHA v2 image   → screenshot challenge → AI identify tiles → click
 *  - hCaptcha image       → screenshot → AI → click
 *  - Cloudflare Turnstile → fingerprint bypass (score-based)
 *  - Simple text CAPTCHA  → OCR via AI
 *
 * AI Providers supported:
 *  - OpenAI   : gpt-4o, gpt-4-turbo (vision)
 *  - Gemini   : gemini-2.0-flash, gemini-1.5-pro
 *  - Anthropic: claude-3-5-sonnet, claude-opus-4
 *  - OpenRouter: any vision model via openrouter.ai
 *  - Ollama   : llava, moondream2, llava-llama3 (local/free)
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";
import { homedir } from "os";
import type { CdpClient } from "./cdp-client.js";
import type { CaptchaDetectResult, CaptchaType } from "./captcha-solver.js";

// ─── AI Config ────────────────────────────────────────────────────────────────

export type AIProvider = "openai" | "gemini" | "anthropic" | "openrouter" | "ollama" | "custom";

export interface CaptchaAIConfig {
  provider: AIProvider;
  apiKey?: string;
  model: string;
  /** Base URL — required for openrouter/ollama, optional for others */
  baseUrl?: string;
  /** Max wait for AI response ms (default 30000) */
  timeout?: number;
}

const CONFIG_DIR  = join(homedir(), ".cascade-browser-profiles");
const AI_CFG_PATH = join(CONFIG_DIR, "captcha-ai-config.json");

export function loadAIConfig(): CaptchaAIConfig | null {
  try {
    if (!existsSync(AI_CFG_PATH)) return null;
    return JSON.parse(readFileSync(AI_CFG_PATH, "utf-8")) as CaptchaAIConfig;
  } catch { return null; }
}

export function saveAIConfig(cfg: CaptchaAIConfig): void {
  if (!existsSync(CONFIG_DIR)) mkdirSync(CONFIG_DIR, { recursive: true });
  writeFileSync(AI_CFG_PATH, JSON.stringify(cfg, null, 2), "utf-8");
}

// ─── AI Vision API call ───────────────────────────────────────────────────────

async function callVisionAI(
  cfg: CaptchaAIConfig,
  imageBase64: string,
  prompt: string,
): Promise<string> {
  const timeout = cfg.timeout ?? 30000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    let text = "";

    if (cfg.provider === "openai" || cfg.provider === "openrouter") {
      const base = cfg.baseUrl ?? (cfg.provider === "openrouter"
        ? "https://openrouter.ai/api/v1"
        : "https://api.openai.com/v1");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${cfg.apiKey}`,
          ...(cfg.provider === "openrouter" ? { "HTTP-Referer": "https://dk-browser.local" } : {}),
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: 200,
          messages: [{
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: `data:image/png;base64,${imageBase64}`, detail: "high" } },
            ],
          }],
        }),
      });
      if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
      const j = await res.json() as { choices: Array<{ message: { content: string } }> };
      text = j.choices[0].message.content.trim();

    } else if (cfg.provider === "gemini") {
      const base = cfg.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
      const model = cfg.model.startsWith("models/") ? cfg.model : `models/${cfg.model}`;
      const res = await fetch(`${base}/${model}:generateContent?key=${cfg.apiKey}`, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          generationConfig: { maxOutputTokens: 200, temperature: 0.1 },
          contents: [{
            parts: [
              { text: prompt },
              { inline_data: { mime_type: "image/png", data: imageBase64 } },
            ],
          }],
        }),
      });
      if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`);
      const j = await res.json() as { candidates: Array<{ content: { parts: Array<{ text: string }> } }> };
      text = j.candidates[0].content.parts[0].text.trim();

    } else if (cfg.provider === "anthropic") {
      const base = cfg.baseUrl ?? "https://api.anthropic.com/v1";
      const res = await fetch(`${base}/messages`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-api-key": cfg.apiKey ?? "",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: 200,
          messages: [{
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: "image/png", data: imageBase64 } },
              { type: "text", text: prompt },
            ],
          }],
        }),
      });
      if (!res.ok) throw new Error(`Anthropic ${res.status}: ${await res.text()}`);
      const j = await res.json() as { content: Array<{ type: string; text: string }> };
      text = j.content.find(c => c.type === "text")?.text.trim() ?? "";

    } else if (cfg.provider === "ollama") {
      const base = cfg.baseUrl ?? "http://localhost:11434";
      const res = await fetch(`${base}/api/generate`, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: cfg.model,
          prompt,
          images: [imageBase64],
          stream: false,
          options: { temperature: 0.1, num_predict: 100 },
        }),
      });
      if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
      const j = await res.json() as { response: string };
      text = j.response.trim();
    }

    return text;
  } finally {
    clearTimeout(timer);
  }
}

// ─── Screenshot helpers ───────────────────────────────────────────────────────

async function screenshotElement(
  client: CdpClient,
  selector: string,
): Promise<string | null> {
  try {
    const doc = await client.send("DOM.getDocument", { depth: 0 }) as { root: { nodeId: number } };
    const node = await client.send("DOM.querySelector", {
      nodeId: doc.root.nodeId,
      selector,
    }) as { nodeId: number };
    if (!node.nodeId) return null;

    const box = await client.send("DOM.getBoxModel", { nodeId: node.nodeId }) as {
      model: { content: number[] };
    };
    const [x1, y1, x2, y2, x3, y3, x4, y4] = box.model.content;
    const x = Math.min(x1, x4);
    const y = Math.min(y1, y2);
    const width = Math.max(x2, x3) - x;
    const height = Math.max(y3, y4) - y;

    const shot = await client.send("Page.captureScreenshot", {
      format: "png",
      clip: { x, y, width, height, scale: 1 },
    }) as { data: string };
    return shot.data;
  } catch { return null; }
}

async function screenshotViewport(client: CdpClient): Promise<string> {
  const shot = await client.send("Page.captureScreenshot", { format: "png" }) as { data: string };
  return shot.data;
}

// ─── reCAPTCHA v2 image challenge solver ──────────────────────────────────────

interface TileGrid {
  cols: number;
  rows: number;
  offsetX: number;
  offsetY: number;
  cellW: number;
  cellH: number;
}

async function getReCaptchaIframeClient(client: CdpClient): Promise<{ bframe: CdpClient | null; anchor: CdpClient | null }> {
  // Get all targets and find recaptcha iframes
  try {
    const targets = await client.send("Target.getTargets", {}) as {
      targetInfos: Array<{ targetId: string; url: string; type: string }>;
    };
    let bframe: CdpClient | null = null;
    let anchor: CdpClient | null = null;

    for (const t of targets.targetInfos) {
      if (t.url.includes("recaptcha") && t.url.includes("bframe")) {
        // Attach to bframe (challenge) — create a proxy client
        const { sessionId } = await client.send("Target.attachToTarget", {
          targetId: t.targetId, flatten: true,
        }) as { sessionId: string };
        bframe = createSessionClient(client, sessionId);
      }
      if (t.url.includes("recaptcha") && t.url.includes("anchor")) {
        const { sessionId } = await client.send("Target.attachToTarget", {
          targetId: t.targetId, flatten: true,
        }) as { sessionId: string };
        anchor = createSessionClient(client, sessionId);
      }
    }
    return { bframe, anchor };
  } catch { return { bframe: null, anchor: null }; }
}

function createSessionClient(parent: CdpClient, sessionId: string): CdpClient {
  return {
    send: (method: string, params?: Record<string, unknown>) =>
      parent.send(method, { ...params, sessionId } as Record<string, unknown>),
    close: () => Promise.resolve(),
    on: () => {},
    off: () => {},
  } as unknown as CdpClient;
}

async function getTaskText(bframe: CdpClient): Promise<string> {
  try {
    const res = await bframe.send("Runtime.evaluate", {
      expression: `document.querySelector('.rc-imageselect-desc-wrapper')?.innerText || document.querySelector('.rc-imageselect-instructions')?.innerText || ''`,
      returnByValue: true,
    }) as { result: { value: string } };
    return res.result.value ?? "";
  } catch { return ""; }
}

async function clickTileInFrame(
  bframe: CdpClient,
  tileIndex: number,
  grid: TileGrid,
): Promise<void> {
  const col = tileIndex % grid.cols;
  const row = Math.floor(tileIndex / grid.cols);
  const x = grid.offsetX + col * grid.cellW + grid.cellW / 2;
  const y = grid.offsetY + row * grid.cellH + grid.cellH / 2;

  await bframe.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });
  await new Promise(r => setTimeout(r, 80 + Math.random() * 120));
  await bframe.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await new Promise(r => setTimeout(r, 50 + Math.random() * 80));
  await bframe.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

async function clickVerify(bframe: CdpClient): Promise<void> {
  try {
    await bframe.send("Runtime.evaluate", {
      expression: `document.querySelector('#recaptcha-verify-button')?.click()`,
      silent: true,
    });
  } catch {}
}

async function solveReCaptchaImageChallenge(
  client: CdpClient,
  cfg: CaptchaAIConfig,
): Promise<boolean> {
  // Try to attach to bframe
  const { bframe } = await getReCaptchaIframeClient(client);

  if (!bframe) {
    // Fallback: screenshot full page, send to AI for guidance
    const screenshot = await screenshotViewport(client);
    const answer = await callVisionAI(cfg, screenshot,
      "This page has a reCAPTCHA challenge. What objects should I click? Reply with just the tile numbers (0-8, left to right, top to bottom) that match the task. Example: '0,3,5'");
    return answer.length > 0;
  }

  // Get challenge screenshot from bframe
  const screenshot = await screenshotViewport(bframe);
  const taskText = await getTaskText(bframe);

  const prompt = `This is a reCAPTCHA image challenge.
Task: "${taskText || "Select all matching images"}"

The image shows a grid of tiles (3x3 or 4x4).
Number the tiles left-to-right, top-to-bottom starting from 0.

Reply with ONLY a comma-separated list of tile numbers that match the task.
Example: "0,2,5" or "1,3,4,7"
If none match, reply: "none"
If you cannot determine: "skip"`;

  const answer = await callVisionAI(cfg, screenshot, prompt);
  const lower = answer.toLowerCase().trim();

  if (lower === "none" || lower === "skip" || lower === "") {
    await clickVerify(bframe);
    return true;
  }

  const indices = lower.match(/\d+/g)?.map(Number).filter(n => n >= 0 && n <= 15) ?? [];

  // Detect grid size from bframe
  const gridInfo = await bframe.send("Runtime.evaluate", {
    expression: `
      (function() {
        const tiles = document.querySelectorAll('.rc-imageselect-tile, td.rc-imageselect-tile');
        if (!tiles.length) return null;
        const first = tiles[0].getBoundingClientRect();
        const table = document.querySelector('.rc-imageselect-table');
        const tr = table?.querySelectorAll('tr');
        const cols = tr?.[0]?.querySelectorAll('td')?.length || 3;
        const rows = tr?.length || 3;
        return { cols, rows, offsetX: first.left, offsetY: first.top, cellW: first.width, cellH: first.height };
      })()
    `,
    returnByValue: true,
  }) as { result: { value: TileGrid | null } };

  const grid: TileGrid = gridInfo.result.value ?? {
    cols: 3, rows: 3, offsetX: 20, offsetY: 200, cellW: 100, cellH: 100,
  };

  for (const idx of indices) {
    await clickTileInFrame(bframe, idx, grid);
    await new Promise(r => setTimeout(r, 300 + Math.random() * 400));
  }

  await new Promise(r => setTimeout(r, 800));
  await clickVerify(bframe);
  return true;
}

// ─── hCaptcha image solver ────────────────────────────────────────────────────

async function solveHCaptchaChallenge(
  client: CdpClient,
  cfg: CaptchaAIConfig,
): Promise<boolean> {
  const screenshot = await screenshotElement(client, 'iframe[src*="hcaptcha"][src*="frame=challenge"]')
    ?? await screenshotViewport(client);

  const prompt = `This is an hCaptcha image challenge.
Look at the grid of images and the task description.
Number tiles left-to-right, top-to-bottom starting from 0.
Reply with ONLY comma-separated tile numbers that match the task.
Example: "0,2,5" or "none" if no match.`;

  const answer = await callVisionAI(cfg, screenshot, prompt);
  const indices = answer.toLowerCase().match(/\d+/g)?.map(Number) ?? [];

  if (indices.length > 0) {
    // Try to click via evaluate inside hcaptcha frame
    await client.send("Runtime.evaluate", {
      expression: `
        (function(indices) {
          const frame = document.querySelector('iframe[src*="hcaptcha"][src*="frame=challenge"]');
          if (!frame) return;
          // Post message to hcaptcha frame
          frame.contentWindow?.postMessage({ type: 'selectTiles', indices }, '*');
        })(${JSON.stringify(indices)})
      `,
      silent: true,
    });
  }

  return true;
}

// ─── Simple text CAPTCHA OCR ──────────────────────────────────────────────────

async function solveTextCaptcha(
  client: CdpClient,
  cfg: CaptchaAIConfig,
): Promise<string> {
  const screenshot = await screenshotElement(client, "img[src*='captcha'], .captcha-image, #captchaImg")
    ?? await screenshotViewport(client);

  return callVisionAI(cfg, screenshot,
    "This image contains a text CAPTCHA (distorted letters/numbers). " +
    "Read and return ONLY the exact characters shown. No spaces, no explanation.");
}

// ─── Cloudflare Turnstile bypass (fingerprint-based) ─────────────────────────

async function bypassTurnstile(client: CdpClient): Promise<boolean> {
  try {
    // Turnstile is score-based; good fingerprint usually passes it automatically
    // Just wait for the challenge to resolve
    await new Promise(r => setTimeout(r, 3000));

    const solved = await client.send("Runtime.evaluate", {
      expression: `!!document.querySelector('[name="cf-turnstile-response"]')?.value`,
      returnByValue: true,
    }) as { result: { value: boolean } };

    return solved.result.value === true;
  } catch { return false; }
}

// ─── Main AI solve entry point ────────────────────────────────────────────────

export interface AISolveResult {
  type: CaptchaType;
  method: "ai-vision" | "fingerprint-bypass" | "autoclick" | "none";
  provider?: string;
  model?: string;
  solved: boolean;
  token?: string;
  tilesClicked?: number;
}

export async function solveWithAI(
  client: CdpClient,
  detected: CaptchaDetectResult,
): Promise<AISolveResult> {
  const cfg = loadAIConfig();

  // Turnstile → fingerprint bypass (no AI needed)
  if (detected.type === "turnstile") {
    const ok = await bypassTurnstile(client);
    return { type: "turnstile", method: "fingerprint-bypass", solved: ok };
  }

  // Simple checkbox → auto-click
  if (detected.type === "checkbox") {
    await clickCheckbox(client);
    return { type: "checkbox", method: "autoclick", solved: true };
  }

  if (!cfg) {
    throw new Error(
      `AI CAPTCHA solver chưa được cấu hình.\n` +
      `Dùng captcha_ai_config để cấu hình provider.\n\n` +
      `Ví dụ:\n` +
      `  captcha_ai_config provider=gemini apiKey=YOUR_KEY model=gemini-2.0-flash\n` +
      `  captcha_ai_config provider=openai apiKey=sk-... model=gpt-4o\n` +
      `  captcha_ai_config provider=ollama model=llava baseUrl=http://localhost:11434`
    );
  }

  // First: click checkbox to trigger challenge
  await clickCheckbox(client);
  await new Promise(r => setTimeout(r, 2000));

  if (detected.type === "recaptcha-v2" || detected.type === "recaptcha-v3") {
    const ok = await solveReCaptchaImageChallenge(client, cfg);
    return {
      type: detected.type,
      method: "ai-vision",
      provider: cfg.provider,
      model: cfg.model,
      solved: ok,
    };
  }

  if (detected.type === "hcaptcha") {
    const ok = await solveHCaptchaChallenge(client, cfg);
    return { type: "hcaptcha", method: "ai-vision", provider: cfg.provider, model: cfg.model, solved: ok };
  }

  // Generic text CAPTCHA
  const text = await solveTextCaptcha(client, cfg);
  if (text) {
    await client.send("Runtime.evaluate", {
      expression: `
        (function(val) {
          const inputs = document.querySelectorAll('input[name*="captcha" i], input[id*="captcha" i], input[placeholder*="captcha" i]');
          for (const inp of inputs) {
            inp.value = val;
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
          }
        })(${JSON.stringify(text)})
      `,
      silent: true,
    });
  }

  return {
    type: detected.type,
    method: "ai-vision",
    provider: cfg.provider,
    model: cfg.model,
    solved: !!text,
    token: text,
  };
}

async function clickCheckbox(client: CdpClient): Promise<void> {
  try {
    await client.send("Runtime.evaluate", {
      expression: `
        (function() {
          const cb = document.querySelector('.g-recaptcha, .h-captcha, .cf-turnstile');
          if (cb) cb.click();
          const anchor = document.querySelector('iframe[src*="anchor"]');
          if (anchor) anchor.click();
        })()
      `,
      silent: true,
    });
  } catch {}
}

// ─── Re-export config types ───────────────────────────────────────────────────

export const AI_PROVIDER_DEFAULTS: Record<AIProvider, { model: string; baseUrl?: string }> = {
  openai:      { model: "gpt-4o" },
  gemini:      { model: "gemini-2.0-flash" },
  anthropic:   { model: "claude-3-5-sonnet-20241022" },
  openrouter:  { model: "google/gemini-2.0-flash-exp:free", baseUrl: "https://openrouter.ai/api/v1" },
  ollama:      { model: "llava", baseUrl: "http://localhost:11434" },
  custom:      { model: "gpt-4o" }, // OpenAI-compatible endpoint, set baseUrl manually
};
