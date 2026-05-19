/**
 * DK Browser — Human-like behavior utilities
 * Simulates realistic mouse movement, typing cadence, and scroll patterns
 * to reduce bot detection fingerprints.
 */

import type { CdpClient } from "./cdp-client.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ─── Random helpers ────────────────────────────────────────────────────────

function rand(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

function randInt(min: number, max: number): number {
  return Math.floor(rand(min, max + 1));
}

function jitter(value: number, amount = 2): number {
  return value + rand(-amount, amount);
}

// ─── Mouse Movement ────────────────────────────────────────────────────────

/** Generate cubic Bezier curve points from (x1,y1) → (x2,y2) */
function bezierPoints(
  x1: number, y1: number,
  x2: number, y2: number,
  steps: number
): Array<{ x: number; y: number }> {
  // Control points with slight randomness for natural arc
  const cp1x = x1 + (x2 - x1) * rand(0.2, 0.4) + rand(-30, 30);
  const cp1y = y1 + (y2 - y1) * rand(0.1, 0.3) + rand(-30, 30);
  const cp2x = x1 + (x2 - x1) * rand(0.6, 0.8) + rand(-30, 30);
  const cp2y = y1 + (y2 - y1) * rand(0.7, 0.9) + rand(-30, 30);

  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * x1 +
      3 * mt * mt * t * cp1x +
      3 * mt * t * t * cp2x +
      t * t * t * x2;
    const y =
      mt * mt * mt * y1 +
      3 * mt * mt * t * cp1y +
      3 * mt * t * t * cp2y +
      t * t * t * y2;
    points.push({ x: Math.round(x), y: Math.round(y) });
  }
  return points;
}

/** Move mouse along a Bezier curve from (fromX,fromY) to (toX,toY) */
export async function humanMouseMove(
  client: CdpClient,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number
): Promise<void> {
  const dist = Math.hypot(toX - fromX, toY - fromY);
  // More steps for longer distances, faster for short
  const steps = Math.max(8, Math.min(40, Math.floor(dist / 12)));
  const points = bezierPoints(fromX, fromY, toX, toY, steps);

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    await client.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: jitter(p.x, 1),
      y: jitter(p.y, 1),
    });
    // Variable speed: slow at start/end, fast in middle (ease-in-out)
    const progress = i / points.length;
    const speedFactor = Math.sin(progress * Math.PI); // 0→1→0
    const baseDelay = dist > 200 ? 8 : 5;
    await sleep(rand(baseDelay * (1 - speedFactor * 0.7), baseDelay * 1.5));
  }
}

// Tracks last known mouse position per client
const mousePositions = new Map<string, { x: number; y: number }>();

/** Human-like click: move cursor → hover → click */
export async function humanClick(
  client: CdpClient,
  x: number,
  y: number,
  button: "left" | "right" | "middle" = "left"
): Promise<void> {
  const last = mousePositions.get(client.profileId) ?? {
    x: randInt(300, 700),
    y: randInt(200, 500),
  };

  // Move cursor to target
  await humanMouseMove(client, last.x, last.y, x, y);

  // Brief hover before click (50-200ms)
  await sleep(rand(50, 200));

  // Small final adjustment jitter
  const fx = jitter(x, 2);
  const fy = jitter(y, 2);

  await client.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: fx, y: fy });
  await sleep(rand(20, 60));

  await client.send("Input.dispatchMouseEvent", {
    type: "mousePressed", x: fx, y: fy, button, clickCount: 1,
  });
  await sleep(rand(40, 120));
  await client.send("Input.dispatchMouseEvent", {
    type: "mouseReleased", x: fx, y: fy, button, clickCount: 1,
  });

  mousePositions.set(client.profileId, { x: fx, y: fy });
}

// ─── Human Typing ──────────────────────────────────────────────────────────

/** Typing speed profiles */
const TYPING_PROFILES = {
  fast:   { base: 40,  jitter: 30,  pauseChance: 0.02, pauseMs: [200, 500]  },
  normal: { base: 80,  jitter: 60,  pauseChance: 0.04, pauseMs: [300, 800]  },
  slow:   { base: 150, jitter: 100, pauseChance: 0.06, pauseMs: [400, 1200] },
};

type TypingSpeed = keyof typeof TYPING_PROFILES;

/**
 * Type text character-by-character with human-like cadence:
 * - Variable delay per keystroke
 * - Occasional thinking pauses
 * - Slower after punctuation/spaces
 * - Uses insertText for Unicode (Vietnamese, emoji)
 */
export async function humanType(
  client: CdpClient,
  text: string,
  speed: TypingSpeed = "normal"
): Promise<void> {
  const profile = TYPING_PROFILES[speed];

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    // Use insertText for Unicode characters (handles Vietnamese diacritics)
    await client.send("Input.insertText", { text: char });

    // Base delay with jitter
    let delay = rand(
      Math.max(20, profile.base - profile.jitter),
      profile.base + profile.jitter
    );

    // Slower after space (word boundary)
    if (char === " ") delay *= rand(1.2, 1.8);

    // Slower after punctuation
    if (".,!?;:".includes(char)) delay *= rand(1.5, 2.5);

    // Occasional thinking pause (e.g., recalling next word)
    if (Math.random() < profile.pauseChance) {
      delay += rand(profile.pauseMs[0], profile.pauseMs[1]);
    }

    await sleep(delay);
  }
}

// ─── Human Scroll ──────────────────────────────────────────────────────────

/**
 * Smooth incremental scroll with easing instead of single large jump.
 * Mimics mousewheel scroll behavior with acceleration/deceleration.
 */
export async function humanScroll(
  client: CdpClient,
  deltaY: number,
  x = 512,
  y = 300
): Promise<void> {
  const direction = deltaY > 0 ? 1 : -1;
  const totalAbs = Math.abs(deltaY);

  // Break into small increments with easing
  const steps = Math.max(3, Math.floor(totalAbs / 80));
  let scrolled = 0;

  for (let i = 0; i < steps; i++) {
    // Ease-in-out curve
    const t = i / (steps - 1);
    const eased = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    const stepSize = (totalAbs / steps) * (0.7 + eased * 0.6);
    const actualStep = Math.min(stepSize, totalAbs - scrolled);

    await client.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: jitter(x, 5),
      y: jitter(y, 5),
      deltaX: 0,
      deltaY: direction * actualStep,
    });

    scrolled += actualStep;
    await sleep(rand(30, 80));
  }
}

// ─── Reading pause ─────────────────────────────────────────────────────────

/** Simulate reading time before next action (based on approximate word count) */
export async function readingPause(text: string): Promise<void> {
  const words = text.split(/\s+/).length;
  // Average reading speed ~250 wpm = ~240ms/word, scaled down for AI
  const ms = Math.min(words * rand(40, 100), 3000);
  await sleep(ms);
}

/** Short random pause between actions (100-500ms) */
export async function microPause(): Promise<void> {
  await sleep(rand(100, 500));
}
