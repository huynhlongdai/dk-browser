/**
 * run-tests.mjs — Automated test suite for CascadeControl extension bridge
 * Usage: node run-tests.mjs
 *
 * Tests run sequentially, each step gated on the previous passing.
 */

import { ExtensionBridge } from "./dist/ws-bridge.js";
import { writeFileSync } from "fs";

const PASS = "✓";
const FAIL = "✗";
const SKIP = "⊘";

let passed = 0, failed = 0, skipped = 0;

function log(icon, name, detail = "") {
  console.log(`  ${icon} ${name}${detail ? "  →  " + detail : ""}`);
}

function pass(name, detail) { passed++; log(PASS, name, detail); }
function fail(name, detail) { failed++; log(FAIL, name, detail); process.exitCode = 1; }
function skip(name, reason) { skipped++; log(SKIP, name, reason); }

async function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── STEP 1: Bridge connection ─────────────────────────────────────────────

console.log("\n══════════════════════════════════════════════════════");
console.log("  CascadeControl — Automated Tests");
console.log("══════════════════════════════════════════════════════\n");

console.log("STEP 1: Bridge connection");

const bridge = new ExtensionBridge(9009);
let connected = false;

try {
  connected = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 10000);
    const i = setInterval(() => {
      if (bridge.isConnected) { clearInterval(i); clearTimeout(t); resolve(true); }
    }, 200);
  });
} catch {}

if (!connected) {
  fail("Extension connected to ws://127.0.0.1:9009",
    "Reload extension in Chrome first (chrome://extensions → Reload)");
  console.log("\n  ⚠ Cannot continue without extension. Exiting.\n");
  bridge.close();
  process.exit(1);
}
pass("Extension connected to ws://127.0.0.1:9009");

// ─── STEP 2: List tabs ─────────────────────────────────────────────────────

console.log("\nSTEP 2: tabs.query — list all tabs");

let tabs = [];
try {
  tabs = await bridge.send("tabs.query", { currentWindow: false });
  if (!Array.isArray(tabs) || tabs.length === 0) throw new Error("no tabs returned");
  pass(`Got ${tabs.length} tab(s)`);
  tabs.forEach(t => console.log(`       tabId:${String(t.id).padEnd(12)} ${t.active?"★":"·"} ${(t.title||"").slice(0,40).padEnd(40)} ${(t.url||"").slice(0,60)}`));
} catch (e) {
  fail("tabs.query", e.message);
}

// ─── STEP 3: Find a real page tab ──────────────────────────────────────────

console.log("\nSTEP 3: Find a real (non-chrome://) tab to test cursor");

const realTabs = tabs.filter(t => t.url && !t.url.startsWith("chrome") && !t.url.startsWith("about") && !t.url.startsWith("chrome-extension"));
let testTab = realTabs[0] ?? null;

if (!testTab) {
  skip("Real tab found", "All tabs are chrome:// — open any website and rerun");
  skip("cursor.show");
  skip("cursor.move (scoot)");
  skip("cursor.move (bezier)");
  skip("cursor.click");
  skip("cursor.hide");
  console.log("\n══════════════════════════════════════════════════════");
  console.log(`  Results: ${passed} passed, ${failed} failed, ${skipped} skipped`);
  console.log("══════════════════════════════════════════════════════\n");
  bridge.close();
  process.exit(failed > 0 ? 1 : 0);
}

pass(`Found tab: tabId=${testTab.id} — ${testTab.title?.slice(0, 50)}`);
console.log(`       URL: ${testTab.url?.slice(0, 80)}`);

// ─── STEP 4: Check + inject content script ────────────────────────────────

console.log("\nSTEP 4: Content script check (via scripting.evaluate)");

try {
  // Check if already injected using scripting.evaluate (works with old background.js)
  const alreadyInit = await bridge.send("scripting.evaluate", {
    tabId: testTab.id,
    expression: "window.__cascadeOverlayInit === true",
  });

  if (alreadyInit === true) {
    pass("Content script already injected in tab");
  } else {
    // Try injecting via scripting.ping (new background) or scripting.injectContentScript
    let injected = false;
    try {
      const pong = await bridge.send("scripting.ping", { tabId: testTab.id });
      injected = pong?.ok === true;
    } catch {}

    if (!injected) {
      try {
        await bridge.send("scripting.injectContentScript", {
          tabId: testTab.id,
          files: ["content-scripts/cascade-overlay.js"],
        });
        await wait(300);
        injected = true;
      } catch {}
    }

    if (injected) {
      pass("Content script injected dynamically");
    } else {
      // Last resort: tab needs a refresh
      fail("Content script not injected",
        "Reload extension in Chrome, then refresh the test tab, then rerun");
    }
  }
} catch (e) {
  if (e.message.includes("Content Security Policy") || e.message.includes("unsafe-eval")) {
    // Page has strict CSP — can't use eval to check. Skip gracefully.
    skip("Content script check", "Page CSP blocks eval — will try cursor commands directly");
  } else {
    fail("Content script check", e.message);
  }
}

// ─── STEP 5: cursor.show — appear at center ────────────────────────────────

console.log("\nSTEP 5: cursor.show — appear at center of tab");

try {
  const r = await bridge.send("cursor.show", { tabId: testTab.id, x: 400, y: 300 });
  if (r?.ok === true) pass("cursor.show at (400, 300)");
  else throw new Error(JSON.stringify(r));
} catch (e) {
  fail("cursor.show", e.message);
}
await wait(600); // let spring fade in

// ─── STEP 6: cursor.move — scoot (short distance ≤196px) ──────────────────

console.log("\nSTEP 6: cursor.move — scoot (dist=100px)");

try {
  const r = await bridge.send("cursor.move", { tabId: testTab.id, x: 500, y: 350, animate: true });
  if (r?.ok === true) pass("cursor.move scoot to (500, 350)");
  else throw new Error(JSON.stringify(r));
} catch (e) {
  fail("cursor.move scoot", e.message);
}
await wait(800);

// ─── STEP 7: cursor.move — bezier (long distance >196px) ──────────────────

console.log("\nSTEP 7: cursor.move — bezier (dist=400px)");

try {
  const r = await bridge.send("cursor.move", { tabId: testTab.id, x: 900, y: 600, animate: true });
  if (r?.ok === true) pass("cursor.move bezier to (900, 600)");
  else throw new Error(JSON.stringify(r));
} catch (e) {
  fail("cursor.move bezier", e.message);
}
await wait(1200);

// ─── STEP 8: cursor.move — teleport (animate=false) ───────────────────────

console.log("\nSTEP 8: cursor.move — teleport (animate=false)");

try {
  const r = await bridge.send("cursor.move", { tabId: testTab.id, x: 200, y: 200, animate: false });
  if (r?.ok === true) pass("cursor.move teleport to (200, 200)");
  else throw new Error(JSON.stringify(r));
} catch (e) {
  fail("cursor.move teleport", e.message);
}
await wait(400);

// ─── STEP 9: cursor.click — move + ripple ─────────────────────────────────

console.log("\nSTEP 9: cursor.click — move to element, show ripple, click");

try {
  const r = await bridge.send("cursor.click", { tabId: testTab.id, x: 600, y: 400 });
  if (r?.ok === true) pass("cursor.click at (600, 400)");
  else throw new Error(JSON.stringify(r));
} catch (e) {
  fail("cursor.click", e.message);
}
await wait(1200);

// ─── STEP 10: cursor.hide ──────────────────────────────────────────────────

console.log("\nSTEP 10: cursor.hide — fade out");

try {
  const r = await bridge.send("cursor.hide", { tabId: testTab.id });
  if (r?.ok === true) pass("cursor.hide");
  else throw new Error(JSON.stringify(r));
} catch (e) {
  fail("cursor.hide", e.message);
}
await wait(600);

// ─── STEP 11: Screenshot — verify cursor appeared and disappeared ──────────

console.log("\nSTEP 11: Screenshot to verify");

try {
  // Show cursor at known position for screenshot
  await bridge.send("cursor.show", { tabId: testTab.id, x: 300, y: 300 });
  await wait(1000); // wait for visibility spring to settle (response=0.42s)
  const dataUrl = await bridge.send("tabs.captureVisibleTab", { tabId: testTab.id });
  const b64 = dataUrl.replace(/^data:image\/\w+;base64,/, "");
  const buf = Buffer.from(b64, "base64");
  const path = `/tmp/cascade-cursor-test-${testTab.id}.png`;
  writeFileSync(path, buf);
  pass(`Screenshot saved: ${path} (${(buf.length/1024).toFixed(0)}KB)`);
  // Hide again
  await bridge.send("cursor.hide", { tabId: testTab.id });
} catch (e) {
  fail("Screenshot", e.message);
}

// ─── Summary ───────────────────────────────────────────────────────────────

bridge.close();
console.log("\n══════════════════════════════════════════════════════");
console.log(`  Results: ${passed} passed  ${failed} failed  ${skipped} skipped`);
console.log("══════════════════════════════════════════════════════\n");

if (failed > 0) process.exit(1);
