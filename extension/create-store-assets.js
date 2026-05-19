/**
 * DK Browser — Generate Chrome Web Store assets
 * Run: node create-store-assets.js
 * Requires: npm install canvas
 */
const { createCanvas } = require("canvas");
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "store-assets");
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT);

function drawPromoTile(w, h, filename) {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");

  // Background
  ctx.fillStyle = "#0f0f13";
  ctx.fillRect(0, 0, w, h);

  // Gradient accent bar (top)
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, "#6366f1");
  grad.addColorStop(1, "#8b5cf6");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, 4);

  // Icon circle with DK initials
  const cx = w / 2, cy = h / 2 - 20;
  ctx.beginPath();
  ctx.arc(cx, cy - 30, 36, 0, Math.PI * 2);
  const iconGrad = ctx.createLinearGradient(cx - 36, cy - 66, cx + 36, cy + 6);
  iconGrad.addColorStop(0, "#6366f1");
  iconGrad.addColorStop(1, "#8b5cf6");
  ctx.fillStyle = iconGrad;
  ctx.fill();

  // DK text inside circle
  ctx.font = `bold ${Math.round(w * 0.065)}px -apple-system, Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.fillText("DK", cx, cy - 30);

  // Title
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold ${Math.round(w * 0.075)}px -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("DK Browser", cx, cy + 28);

  // Subtitle
  ctx.fillStyle = "#8b8fa8";
  ctx.font = `${Math.round(w * 0.034)}px -apple-system, Arial, sans-serif`;
  ctx.fillText("AI Browser Automation via MCP", cx, cy + 64);

  // Bottom tag
  const tagW = Math.round(w * 0.75);
  ctx.fillStyle = "#6366f118";
  ctx.fillRect(cx - tagW/2, h - 34, tagW, 22);
  ctx.fillStyle = "#6366f1";
  ctx.font = `${Math.round(w * 0.026)}px -apple-system, Arial, monospace`;
  ctx.fillText("@dk  |  Windsurf  |  Cursor  |  VS Code", cx, h - 23);

  const buffer = canvas.toBuffer("image/png");
  const filepath = path.join(OUT, filename);
  fs.writeFileSync(filepath, buffer);
  console.log(`✅ Created: ${filepath} (${w}x${h})`);
}

function drawScreenshot(w, h, filename, content) {
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#0f0f13";
  ctx.fillRect(0, 0, w, h);

  // Mock terminal/IDE window
  ctx.fillStyle = "#1a1a24";
  ctx.roundRect?.(40, 40, w - 80, h - 80, 12);
  ctx.fill?.();

  // Title bar
  const grad = ctx.createLinearGradient(0, 40, 0, 80);
  grad.addColorStop(0, "#6366f1");
  grad.addColorStop(1, "#4f46e5");
  ctx.fillStyle = grad;
  ctx.fillRect(40, 40, w - 80, 40);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 14px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(content.title, 60, 60);

  // Content lines
  ctx.font = "13px monospace";
  content.lines.forEach((line, i) => {
    ctx.fillStyle = line.color || "#c8c8d4";
    ctx.fillText(line.text, 60, 110 + i * 24);
  });

  const buffer = canvas.toBuffer("image/png");
  fs.writeFileSync(path.join(OUT, filename), buffer);
  console.log(`✅ Created: ${path.join(OUT, filename)}`);
}

// 1. Promotional tile 440x280
drawPromoTile(440, 280, "promo-440x280.png");

// 2. Large promo 920x680 — custom layout
(function() {
  const w = 920, h = 680;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");

  // Background
  ctx.fillStyle = "#0b0b10";
  ctx.fillRect(0, 0, w, h);

  // Gradient accent bar top
  const topGrad = ctx.createLinearGradient(0, 0, w, 0);
  topGrad.addColorStop(0, "#6366f1"); topGrad.addColorStop(1, "#8b5cf6");
  ctx.fillStyle = topGrad; ctx.fillRect(0, 0, w, 5);

  // Subtle grid
  ctx.strokeStyle = "#ffffff08"; ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y < h; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  // Left column — logo + title
  const lx = 120;
  ctx.beginPath(); ctx.arc(lx, 180, 50, 0, Math.PI*2);
  const ig = ctx.createLinearGradient(lx-50, 130, lx+50, 230);
  ig.addColorStop(0, "#6366f1"); ig.addColorStop(1, "#8b5cf6");
  ctx.fillStyle = ig; ctx.fill();
  ctx.fillStyle = "#fff"; ctx.font = "bold 28px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("DK", lx, 180);

  ctx.fillStyle = "#fff"; ctx.font = "bold 48px Arial"; ctx.textAlign = "left"; ctx.textBaseline = "top";
  ctx.fillText("DK Browser", 60, 260);
  ctx.fillStyle = "#8b8fa8"; ctx.font = "22px Arial";
  ctx.fillText("AI Browser Automation via MCP", 60, 318);

  // Divider
  ctx.strokeStyle = "#6366f140"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(60, 360); ctx.lineTo(420, 360); ctx.stroke();

  // Feature list
  const features = [
    "Multi-Profile Chrome Management",
    "44+ @dk Slash Commands",
    "Visual Cursor Simulation",
    "Recipe Automation & Scheduling",
    "Network Interception & Mocking",
    "Team Recipe Sharing via Supabase",
  ];
  features.forEach((f, i) => {
    const fy = 385 + i * 40;
    ctx.fillStyle = "#6366f1"; ctx.font = "bold 16px Arial"; ctx.textAlign = "left";
    ctx.fillText("▸", 60, fy);
    ctx.fillStyle = "#c8c8d4"; ctx.font = "16px Arial";
    ctx.fillText(f, 84, fy);
  });

  // Right column — code window
  const rx = 480, rw = 400, rh = 460, ry = 80;
  ctx.fillStyle = "#13131e"; ctx.beginPath();
  ctx.rect(rx, ry, rw, rh); ctx.fill();
  ctx.strokeStyle = "#6366f140"; ctx.lineWidth = 1; ctx.stroke();

  // Window title bar
  const wg = ctx.createLinearGradient(rx, ry, rx, ry+36);
  wg.addColorStop(0, "#6366f1"); wg.addColorStop(1, "#4f46e5");
  ctx.fillStyle = wg; ctx.fillRect(rx, ry, rw, 36);
  ctx.fillStyle = "#fff"; ctx.font = "bold 13px monospace"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.fillText("  @dk commands", rx+10, ry+18);

  const lines = [
    { t: "> @dk create work --port 9230", c: "#6366f1" },
    { t: "✓ Profile created", c: "#22c55e" },
    { t: "> @dk launch work", c: "#6366f1" },
    { t: "✓ Launched on port 9230", c: "#22c55e" },
    { t: "> @dk go https://google.com", c: "#6366f1" },
    { t: "✓ Navigated", c: "#22c55e" },
    { t: "> @dk click input[name=q]", c: "#6366f1" },
    { t: "✓ Clicked element", c: "#22c55e" },
    { t: "> @dk type 'hello world'", c: "#6366f1" },
    { t: "✓ Typed successfully", c: "#22c55e" },
    { t: "> @dk shot full", c: "#6366f1" },
    { t: "✓ Screenshot 1920x1080", c: "#22c55e" },
    { t: "> @dk save my-workflow", c: "#6366f1" },
    { t: "✓ Recipe saved", c: "#22c55e" },
  ];
  ctx.font = "13px monospace"; ctx.textBaseline = "top";
  lines.forEach((l, i) => {
    ctx.fillStyle = l.c;
    ctx.fillText(l.t, rx+16, ry+46+i*28);
  });

  // Bottom bar
  const tagW = 600;
  ctx.fillStyle = "#6366f115"; ctx.fillRect(w/2 - tagW/2, h-38, tagW, 26);
  ctx.fillStyle = "#6366f1"; ctx.font = "14px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("@dk  |  Windsurf  |  Cursor  |  VS Code  |  MCP Protocol", w/2, h-25);

  fs.writeFileSync(path.join(OUT, "promo-920x680.png"), canvas.toBuffer("image/png"));
  console.log(`✅ Created: ${path.join(OUT, "promo-920x680.png")} (920x680)`);
})();

// 3. Screenshot mockups 1280x800
drawScreenshot(1280, 800, "screenshot-1-commands.png", {
  title: "DK Browser — @dk Slash Commands",
  lines: [
    { text: "> @dk create work \"Công Việc\" --port 9230", color: "#6366f1" },
    { text: "✅ Profile 'work' created (chrome, port 9230)", color: "#22c55e" },
    { text: "> @dk launch work", color: "#6366f1" },
    { text: "✅ Profile 'Công Việc' launched on port 9230", color: "#22c55e" },
    { text: "> @dk go https://google.com", color: "#6366f1" },
    { text: "✅ Navigated to https://google.com", color: "#22c55e" },
    { text: "> @dk click input[name=q]", color: "#6366f1" },
    { text: "✅ Clicked element", color: "#22c55e" },
    { text: "> @dk type 'DK Browser automation'", color: "#6366f1" },
    { text: "✅ Typed text successfully", color: "#22c55e" },
    { text: "> @dk shot full", color: "#6366f1" },
    { text: "✅ Screenshot captured (1920x1080)", color: "#22c55e" },
  ],
});

drawScreenshot(1280, 800, "screenshot-2-profiles.png", {
  title: "DK Browser — Multi-Profile Management",
  lines: [
    { text: "> @dk profiles", color: "#6366f1" },
    { text: "[RUNNING] work    (Công Việc)   — port 9230", color: "#22c55e" },
    { text: "[RUNNING] shop    (Shopping)    — port 9231", color: "#22c55e" },
    { text: "[STOPPED] bot1    (Bot Account) — port 9232", color: "#8b8fa8" },
    { text: "> @dk broadcast go https://example.com", color: "#6366f1" },
    { text: "✅ Sent to 2 running profiles", color: "#22c55e" },
    { text: "> @dk health", color: "#6366f1" },
    { text: "work:  ✅ healthy  (mem: 45MB)", color: "#22c55e" },
    { text: "shop:  ✅ healthy  (mem: 52MB)", color: "#22c55e" },
    { text: "bot1:  ⚫ stopped", color: "#8b8fa8" },
  ],
});

console.log("\n📦 Store assets ready in:", OUT);
console.log("\nNext steps:");
console.log("1. Review assets in store-assets/ folder");
console.log("2. Upload to https://chrome.google.com/webstore/devconsole");
console.log("3. Fill in details from STORE_LISTING.md");
