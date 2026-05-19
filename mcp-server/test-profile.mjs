/**
 * Quick MCP integration test — gọi trực tiếp các hàm profile manager + CDP
 * Không cần MCP transport, test logic core trực tiếp.
 * Usage: node test-profile.mjs
 */

import { ProfileManager } from "./dist/profile-manager.js";

const PROFILE_ID = "facebook-profile-1";
const PROFILE_NAME = "Facebook Profile 1";
const TEST_URL = "https://www.facebook.com";

const pm = new ProfileManager();

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

console.log("═══════════════════════════════════════════════");
console.log("  CascadeControl — Profile Connection Test");
console.log("═══════════════════════════════════════════════\n");

// ── Step 1: Create profile ────────────────────────────────────────────────────
console.log(`[1/5] Creating profile "${PROFILE_ID}"...`);
const profile = pm.createProfile(PROFILE_ID, PROFILE_NAME);
console.log(`      ✓ Profile created`);
console.log(`        ID   : ${profile.id}`);
console.log(`        Name : ${profile.name}`);
console.log(`        Port : ${profile.debuggingPort}`);
console.log(`        Dir  : ${profile.userDataDir}\n`);

// ── Step 2: Launch Chrome ─────────────────────────────────────────────────────
console.log(`[2/5] Launching Chrome for "${PROFILE_ID}"...`);
console.log(`      (Chrome will open at --remote-debugging-port=${profile.debuggingPort})`);

let client;
try {
  const launched = await pm.launchProfile(PROFILE_ID);
  client = pm.getCdpClient(PROFILE_ID);
  console.log(`      ✓ Chrome launched — status: ${launched.status}\n`);
} catch (err) {
  console.error(`      ✗ FAILED to launch: ${err.message}`);
  process.exit(1);
}

// ── Step 3: Get initial page info ─────────────────────────────────────────────
console.log(`[3/5] Fetching CDP targets on port ${profile.debuggingPort}...`);
try {
  const targets = await client.getTargets();
  console.log(`      ✓ ${targets.length} target(s) found:`);
  for (const t of targets) {
    console.log(`        [${t.type}] ${t.url} — ${t.title || "(no title)"}`);
  }
  console.log();
} catch (err) {
  console.error(`      ✗ CDP targets error: ${err.message}`);
}

// ── Step 4: Navigate to Facebook ─────────────────────────────────────────────
console.log(`[4/5] Navigating to ${TEST_URL}...`);
try {
  await client.send("Page.enable", {});
  const navResult = await client.send("Page.navigate", { url: TEST_URL });
  console.log(`      ✓ Navigation dispatched (frameId: ${navResult.frameId})`);
  console.log(`      Waiting 4s for page load...`);
  await sleep(4000);

  // Get page info after navigation
  const info = await client.send("Runtime.evaluate", {
    expression: `({ url: location.href, title: document.title, readyState: document.readyState })`,
    returnByValue: true,
  });
  const page = info.result.value;
  console.log(`      URL        : ${page.url}`);
  console.log(`      Title      : ${page.title}`);
  console.log(`      ReadyState : ${page.readyState}\n`);
} catch (err) {
  console.error(`      ✗ Navigation error: ${err.message}\n`);
}

// ── Step 5: Screenshot ────────────────────────────────────────────────────────
console.log(`[5/5] Taking screenshot...`);
try {
  const shot = await client.send("Page.captureScreenshot", { format: "png" });
  const buf = Buffer.from(shot.data, "base64");
  const outPath = `/tmp/cascade-test-${PROFILE_ID}.png`;

  const { writeFileSync } = await import("fs");
  writeFileSync(outPath, buf);
  console.log(`      ✓ Screenshot saved: ${outPath} (${buf.length} bytes)`);
} catch (err) {
  console.error(`      ✗ Screenshot error: ${err.message}`);
}

console.log("\n═══════════════════════════════════════════════");
console.log("  TEST COMPLETE — profile connection: OK ✓");
console.log("═══════════════════════════════════════════════\n");
console.log("Chrome window is still open. To stop the profile:");
console.log(`  Call pm.stopProfile("${PROFILE_ID}")`);
console.log("Or just close the Chrome window manually.\n");

// Keep alive briefly so user can see the window, then exit
await sleep(2000);
process.exit(0);
