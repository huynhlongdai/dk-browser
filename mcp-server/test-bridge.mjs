/**
 * test-bridge.mjs
 * Khởi động WS bridge, đợi extension kết nối, rồi chạy ext_tabs_list + ext_screenshot
 * Usage: node test-bridge.mjs
 */

import { ExtensionBridge } from "./dist/ws-bridge.js";

const bridge = new ExtensionBridge(9009);

console.log("═══════════════════════════════════════════════════════");
console.log("  CascadeControl — Extension Bridge Test");
console.log("═══════════════════════════════════════════════════════\n");
console.log(`✓ WS Bridge listening on ws://127.0.0.1:9009`);
console.log(`  Đang đợi CascadeControl extension kết nối...`);
console.log(`  (Nếu chưa load: Chrome → chrome://extensions → Load unpacked → extension/)\n`);

// Đợi extension kết nối tối đa 30 giây
async function waitForExtension(timeoutMs = 30000) {
  const start = Date.now();
  while (!bridge.isConnected && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 500));
    process.stdout.write(`\r  Chờ... ${Math.round((Date.now() - start) / 1000)}s`);
  }
  process.stdout.write("\n");
  return bridge.isConnected;
}

const connected = await waitForExtension(30000);

if (!connected) {
  console.log("\n✗ Extension không kết nối trong 30s.");
  console.log("  Hãy chắc chắn:");
  console.log("  1. Chrome đang mở");
  console.log("  2. Extension CascadeControl đã được load (chrome://extensions)");
  console.log("  3. Extension được Enable (toggle ON)\n");
  bridge.close();
  process.exit(1);
}

console.log("\n✓ Extension đã kết nối!\n");

// ── Bước 1: Liệt kê tất cả tabs ─────────────────────────────────────────────
console.log("[1] Lấy danh sách tất cả tabs...");
let tabs;
try {
  tabs = await bridge.send("tabs.query", { currentWindow: false });
  console.log(`    ✓ Tìm thấy ${tabs.length} tab(s):\n`);
  for (const t of tabs) {
    const star = t.active ? " ★ [ACTIVE]" : "          ";
    console.log(`    tabId:${String(t.id).padEnd(6)}${star} winId:${t.windowId}  ${(t.title || "(no title)").slice(0, 50)}`);
    console.log(`    ${"".padEnd(12)}  URL: ${(t.url || "").slice(0, 80)}`);
  }
} catch (e) {
  console.error(`    ✗ Lỗi: ${e.message}`);
  bridge.close();
  process.exit(1);
}

console.log();

// ── Bước 2: Chụp screenshot mỗi tab active ───────────────────────────────────
const activeTabs = tabs.filter((t) => t.active);
console.log(`[2] Chụp screenshot ${activeTabs.length} tab active...\n`);

import { writeFileSync } from "fs";

for (const tab of activeTabs) {
  console.log(`    Chụp tabId:${tab.id} — "${tab.title}"...`);
  try {
    const dataUrl = await bridge.send("tabs.captureVisibleTab", { tabId: tab.id });
    const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, "");
    const buf = Buffer.from(base64, "base64");
    const outPath = `/tmp/cascade-ext-tab-${tab.id}.png`;
    writeFileSync(outPath, buf);
    console.log(`    ✓ Saved: ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
  } catch (e) {
    console.error(`    ✗ Screenshot lỗi: ${e.message}`);
  }
}

console.log("\n═══════════════════════════════════════════════════════");
console.log("  BRIDGE TEST COMPLETE ✓");
console.log("═══════════════════════════════════════════════════════\n");
console.log("Bridge vẫn đang mở. Nhấn Ctrl+C để tắt.\n");

// Giữ server sống để tiếp tục test
process.on("SIGINT", () => {
  bridge.close();
  process.exit(0);
});
