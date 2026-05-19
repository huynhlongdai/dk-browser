/**
 * DK Browser — Flow Executor
 *
 * Executes a sequence of browser steps atomically, in order, with:
 *  - Human-like inter-step delays (thinking pause + reading pause)
 *  - Optional screenshot after each step
 *  - Full step log returned to caller
 *  - No AI shortcutting: ALL steps must be declared upfront
 */

import type { CdpClient } from "./cdp-client.js";
import {
  navigate,
  click,
  typeText,
  scroll,
  screenshot,
  extractContent,
  getPageInfo,
  keyPress,
  waitForElement,
  scrollToElement,
  evaluateJs,
  reload,
  goBack,
  goForward,
  delay,
} from "./browser-actions.js";
import { microPause, readingPause } from "./human-behavior.js";

export interface FlowStep {
  description: string;
  action: string;
  params: Record<string, unknown>;
  screenshot?: boolean;
  pauseAfter?: number;
  /** Skip this step entirely (useful to comment out a step without removing it) */
  skip?: boolean;
  /** Continue flow even if this step fails (don't halt on error) */
  optional?: boolean;
  /** Use minimal delay after this step instead of human-like pause */
  fast?: boolean;
}

export interface FlowStepResult {
  step: number;
  description: string;
  action: string;
  status: "ok" | "error" | "skipped";
  result?: unknown;
  screenshot?: string;
  error?: string;
  durationMs: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function rand(min: number, max: number) {
  return Math.random() * (max - min) + min;
}

/**
 * Inter-step delay — simulates human thinking/reading between actions.
 * Varies by action type to be realistic.
 * Pass fast=true for minimal delay (shortcut mode).
 */
async function interStepDelay(action: string, pauseAfter?: number, fast?: boolean): Promise<void> {
  if (pauseAfter !== undefined) {
    await sleep(pauseAfter);
    return;
  }
  // Fast/shortcut mode: just a minimal yield
  if (fast) {
    await sleep(rand(50, 150));
    return;
  }

  switch (action) {
    case "navigate":
      await sleep(rand(1200, 2500));
      break;
    case "type":
      await sleep(rand(400, 900));
      break;
    case "click":
      await sleep(rand(600, 1400));
      break;
    case "scroll":
      await sleep(rand(300, 700));
      break;
    case "wait_for_element":
      await sleep(rand(200, 500));
      break;
    case "key_press":
      await sleep(rand(800, 2000));
      break;
    default:
      await microPause();
  }
}

export async function executeFlow(
  client: CdpClient,
  profileId: string,
  steps: FlowStep[]
): Promise<FlowStepResult[]> {
  const results: FlowStepResult[] = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const start = Date.now();
    const p = { profileId, ...step.params };
    let status: "ok" | "error" | "skipped" = "ok";
    let result: unknown;
    let screenshotData: string | undefined;
    let errorMsg: string | undefined;

    // Skip flag: record and continue immediately
    if (step.skip) {
      results.push({
        step: i + 1,
        description: step.description,
        action: step.action,
        status: "skipped",
        durationMs: 0,
      });
      continue;
    }

    // Pre-step thinking pause (except first step, skip if fast)
    if (i > 0 && !step.fast) {
      await sleep(rand(200, 600));
    }

    try {
      switch (step.action) {
        case "navigate":
          result = await navigate(client, {
            profileId,
            url: step.params.url as string,
            waitUntil: (step.params.waitUntil as "load" | "domcontentloaded") ?? "load",
          });
          break;

        case "click":
          result = await click(client, {
            profileId,
            selector: step.params.selector as string | undefined,
            x: step.params.x as number | undefined,
            y: step.params.y as number | undefined,
            button: step.params.button as "left" | "right" | "middle" | undefined,
          });
          break;

        case "type":
          result = await typeText(client, {
            profileId,
            selector: step.params.selector as string | undefined,
            text: step.params.text as string,
            delay: step.params.delay as number | undefined,
          });
          break;

        case "key_press":
          result = await keyPress(client, {
            profileId,
            key: step.params.key as string,
          });
          break;

        case "scroll":
          result = await scroll(client, {
            profileId,
            x: step.params.x as number | undefined,
            y: step.params.y as number | undefined,
            deltaX: step.params.deltaX as number | undefined,
            deltaY: step.params.deltaY as number | undefined,
          });
          break;

        case "wait_for_element":
          result = await waitForElement(client, {
            profileId,
            selector: step.params.selector as string,
            timeout: step.params.timeout as number | undefined,
          });
          break;

        case "scroll_to_element":
          result = await scrollToElement(client, {
            profileId,
            selector: step.params.selector as string,
          });
          break;

        case "extract":
          result = await extractContent(client, {
            profileId,
            selector: step.params.selector as string | undefined,
            attribute: step.params.attribute as string | undefined,
          });
          break;

        case "evaluate":
          result = await evaluateJs(client, step.params.expression as string);
          break;

        case "reload":
          result = await reload(client);
          break;

        case "back":
          result = await goBack(client);
          break;

        case "forward":
          result = await goForward(client);
          break;

        case "delay":
          await delay(step.params.ms as number);
          result = { waited: step.params.ms };
          break;

        case "page_info":
          result = await getPageInfo(client);
          break;

        default:
          throw new Error(`Unknown flow action: "${step.action}"`);
      }

      // Optional screenshot after step
      if (step.screenshot) {
        const ss = await screenshot(client, { profileId });
        screenshotData = ss.data;
      }

    } catch (err) {
      status = "error";
      errorMsg = err instanceof Error ? err.message : String(err);
    }

    results.push({
      step: i + 1,
      description: step.description,
      action: step.action,
      status,
      result: status === "ok" ? result : undefined,
      screenshot: screenshotData,
      error: errorMsg,
      durationMs: Date.now() - start,
    });

    // Inter-step delay after each action
    await interStepDelay(step.action, step.pauseAfter, step.fast);

    // Stop flow on error — unless step is optional
    if (status === "error" && !step.optional) {
      results.push({
        step: i + 2,
        description: "Flow halted",
        action: "halt",
        status: "error",
        error: `Stopped at step ${i + 1}: ${errorMsg}`,
        durationMs: 0,
      });
      break;
    }
  }

  return results;
}
