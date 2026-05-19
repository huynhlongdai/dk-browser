# DK Browser — Chrome Web Store Submission Guide

## 1. Basic Info

| Field | Value |
|---|---|
| **Name** | DK Browser |
| **Short description** (132 chars max) | Multi-profile browser automation for AI agents. Control Chrome via MCP — compatible with Windsurf, Cursor, VS Code. |
| **Category** | Developer Tools |
| **Language** | English (+ Vietnamese) |
| **Version** | 0.3.0 |

---

## 2. Detailed Description (Chrome Web Store listing)

```
DK Browser — AI-Powered Browser Automation Agent

DK Browser connects your AI coding assistant (Windsurf, Cursor, VS Code) to Chrome via the Model Context Protocol (MCP), enabling fully automated browser control without any manual interaction.

✅ KEY FEATURES

• Multi-Profile Management — Create isolated Chrome profiles for different tasks (work, personal, bots). Each profile runs on its own debug port.
• AI Agent Control — Your AI assistant can click, type, scroll, screenshot, and extract data from any webpage.
• Visual Cursor Simulation — Codex-style animated cursor shows exactly where the AI is clicking (great for demos and recordings).
• Recipe Automation — Save multi-step browser workflows as reusable recipes. Run them instantly with @dk task {name}.
• Slash Commands — @dk prefix commands work across all IDEs: @dk go, @dk click, @dk shot, @dk task, and 40+ more.
• Extension Bridge — Real-time WebSocket bridge between the MCP server and extension for tab management, screenshots, and recipe execution without CDP.
• Screen Recording — Built-in screen recording support for capturing automation sessions.
• Tab ID Injection — Every page automatically knows its own Chrome tab ID (data-dk-tab-id attribute).
• Network Interception — Mock API responses, block trackers, and intercept network requests.
• Device Emulation — Emulate iPhone, Pixel, and other devices with one command.
• Schedule Automation — Cron-based task scheduling for recurring workflows.
• Team Sharing — Share automation recipes via Supabase cloud sync.

🔧 HOW IT WORKS

1. Install DK Browser extension
2. Configure MCP server in your IDE (one-time setup)
3. Chat with your AI assistant using @dk commands
4. The AI controls Chrome on your behalf

📖 SLASH COMMANDS (40+ commands)

@dk profile          — List all profiles
@dk create work      — Create new profile
@dk launch work      — Launch Chrome profile  
@dk go https://...   — Navigate to URL
@dk click #selector  — Click element
@dk type #id text    — Type text
@dk shot             — Take screenshot
@dk shot full        — Full page screenshot
@dk extract h1       — Extract text from page
@dk task {name}      — Run saved recipe
@dk save {name}      — Save current workflow
@dk help all         — Show all 44 commands

🛠 TECHNICAL

• Manifest V3 (MV3) — Latest Chrome extension standard
• WebSocket Bridge — ws://127.0.0.1:9009 for real-time communication  
• Chrome DevTools Protocol (CDP) — Direct browser control
• Compatible: Chrome, Edge, Brave, Opera, Vivaldi

📋 REQUIREMENTS

• Node.js 18+ (for MCP server)
• Windsurf / Cursor / VS Code with MCP support
• Setup guide: https://github.com/[your-repo]/cascade-browser-control
```

---

## 3. Permission Justifications

Chrome Web Store yêu cầu giải thích cho các permission nhạy cảm:

### `debugger`
> DK Browser uses the Chrome Debugger API to implement the Chrome DevTools Protocol (CDP) bridge. This enables AI agents to control browser tabs programmatically — including navigation, DOM interaction, network interception, and screenshot capture. Without this permission, automated browser control is not possible.

### `webRequest`
> Used to intercept and optionally mock network requests during automated testing workflows. Allows AI agents to block ads/trackers and simulate API responses for testing purposes.

### `scripting`
> Required to inject the visual cursor overlay and tab ID markers into web pages. The cursor overlay provides visual feedback showing where the AI agent is interacting. Tab ID injection enables the RPC bridge between web pages and the extension.

### `tabs` + `windows`
> Needed to list, create, and manage browser tabs and windows across multiple profiles. Core functionality for multi-profile automation.

### `storage`
> Used to persist profile configurations, saved recipes, connection status, and user preferences between browser sessions.

### `notifications`
> Used to notify users when long-running automation tasks complete or when errors occur.

### `alarms`
> Used for the cron-based task scheduler (schedule automation at specific times).

---

## 4. Privacy Policy

Host trên GitHub Pages hoặc tạo file `privacy-policy.html`:

```
DK Browser Privacy Policy

Last updated: May 2026

DATA COLLECTION
DK Browser does not collect, transmit, or store any personal data on external servers.

All data processed by DK Browser:
- Profile configurations (stored locally in chrome.storage.local)
- Saved automation recipes (stored locally, optionally synced via user's own Supabase instance)
- Execution logs (stored locally at ~/.dk-browser-logs/)

PERMISSIONS USAGE
- All Chrome API permissions are used solely for browser automation functionality
- No data is sent to third-party services without explicit user configuration
- WebSocket connection (ws://127.0.0.1:9009) only communicates with the local MCP server on the user's machine

CONTACT
For questions: [your-email@domain.com]
```

---

## 5. Screenshots (1280x800 hoặc 640x400)

Cần chụp tối thiểu 1 ảnh, tối đa 5 ảnh:

| # | Nội dung |
|---|---|
| 1 | Extension popup — profile list với status badges |
| 2 | Windsurf chat với `@dk` commands + Chrome tự động navigate |
| 3 | Visual cursor animation đang click trên trang web |
| 4 | chrome://extensions với DK Browser installed + enabled |
| 5 | `@dk help all` output trong IDE |

### Script chụp màn hình tự động:
```bash
# Sau khi load extension và launch profile work:
# 1. Chụp popup
# 2. Chụp trang google.com với cursor overlay
# 3. Chụp chrome://extensions
```

---

## 6. Store Assets Checklist

- [ ] **Icon 128x128** — `extension/images/icon128.png` ✅
- [ ] **Promotional tile 440x280** — Cần tạo
- [ ] **Screenshots** (1-5 ảnh) — Cần chụp  
- [ ] **Privacy policy URL** — Cần host
- [ ] **Homepage URL** — GitHub repo
- [ ] **Support URL** — GitHub Issues

---

## 7. Developer Dashboard

1. Truy cập: https://chrome.google.com/webstore/devconsole
2. Pay one-time $5 developer registration fee (nếu chưa có)
3. **New Item** → Upload ZIP file
4. Điền form theo template trên

### Tạo ZIP để upload:
```bash
cd /Users/longx/ExtenWindsurf/cascade-browser-control
zip -r dk-browser-extension-v0.3.0.zip extension/ \
  --exclude "extension/.DS_Store" \
  --exclude "extension/node_modules/*" \
  --exclude "extension/*.map"
```

---

## 8. Promotional Tile (440x280) — Spec

Tạo ảnh với:
- Background: `#0f0f13` (dark)
- Logo: ⚡ icon + "DK Browser" text (white, bold)
- Subtitle: "AI Browser Automation" (gray)
- Accent: purple gradient `#6366f1 → #8b5cf6`

---

## 9. Review Timeline

| Stage | Thời gian |
|---|---|
| Initial review | 1-3 ngày |
| If manual review triggered | 1-2 tuần |
| `debugger` permission thường bị flag | Cần justification rõ ràng |

**Tips để pass review nhanh:**
- Mô tả permission justification thật cụ thể
- Không dùng generic phrases
- Privacy policy phải accessible (không 404)
- Extension phải hoạt động đúng như mô tả
