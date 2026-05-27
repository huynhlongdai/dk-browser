# DK Browser

> **Tự động hóa trình duyệt đa profile qua MCP — tích hợp với Windsurf, Cursor, VS Code, Claude Desktop và mọi AI agent hỗ trợ MCP.**

[![version](https://img.shields.io/badge/version-0.4.0-blue)](https://github.com/huynhlongdai/dk-browser)
[![MCP](https://img.shields.io/badge/protocol-MCP%20stdio%20%7C%20SSE-green)](https://modelcontextprotocol.io)
[![license](https://img.shields.io/badge/license-MIT-lightgrey)](#)

---

## Giới thiệu

**DK Browser** là bộ công cụ gồm hai thành phần phối hợp với nhau:

1. **MCP Server** (Node.js) — Cung cấp hơn 90 MCP tools để AI agent điều khiển trình duyệt qua Chrome DevTools Protocol (CDP) và WebSocket bridge.
2. **Chrome Extension** — Cầu nối WebSocket giữa MCP server và trình duyệt; cung cấp UI overlay, cursor animation, và các tính năng nâng cao không thể thực hiện qua CDP thuần.

```
AI Agent (Windsurf / Cursor / Claude / ...)
    ↓  MCP tools  (stdio)
DK Browser MCP Server  (Node.js)
    ├─ CDP  ──────────────────────────────→  Chrome/Edge/Brave (multi-profile)
    └─ WebSocket ws://127.0.0.1:9009  ───→  DK Browser Extension
                                                 ├─ Cursor overlay (Bezier animation)
                                                 ├─ Console / Network capture
                                                 ├─ DOM Snapshot (accessibility tree)
                                                 ├─ Mouse hold / drag / file upload
                                                 ├─ Recipe executor
                                                 └─ Alert / cookie / frame control

# SSE mode (cho Hermes/Ollama/Open WebUI)
DK_HTTP_PORT=8808 node mcp-server/dist/index.js
→  http://0.0.0.0:8808/sse   (SSE endpoint)
→  http://0.0.0.0:8808/health (status)
```

---

## Tính năng nổi bật

| Nhóm | Tính năng |
|------|-----------|
| **Multi-profile** | Tạo, khởi chạy, quản lý nhiều Chrome instance độc lập cùng lúc |
| **CDP direct** | Navigate, click, type, screenshot, evaluate JS, extract, scroll |
| **Extension bridge** | Mouse hold/drag, file upload, alert handling, cookie import/export |
| **Element ops** | Wait element, getAttribute, getText, countElement, getAllText |
| **Scroll** | scrollToTop/Bottom/Element, randomScroll (human-like) |
| **Frame / Popup** | switchToFrame, inFrameEval, switchToPopup |
| **Cookie** | getCookies, setCookies, clearCookies theo domain |
| **Alert** | accept/cancel/detect alert qua Chrome Debugger API |
| **AntiDetect** | Fingerprint spoofing: Canvas, WebGL, Audio, ClientRects, Fonts |
| **CAPTCHA** | AI vision solver (OpenAI/Gemini/Anthropic/Ollama) + API solver (2captcha/capsolver) |
| **Recipe system** | Lưu và replay automation flow không cần gọi AI |
| **Slash commands** | 40+ `@dk` commands cho workflow phổ biến |
| **Cursor animation** | Spring physics Bezier arc — giống Codex của OpenAI |
| **Scheduler** | Đặt lịch chạy recipe tự động theo cron |
| **Human behavior** | Random delays, mouse jitter, scroll simulation |
| **Network** | Block/mock network requests |
| **Device emulation** | Emulate mobile/desktop device viewport |
| **Console capture** | Intercept console.log/warn/error + JS errors + unhandled rejections |
| **Network monitor** | Capture fetch + XHR requests (URL, method, status, duration) |
| **DOM Snapshot** | Lightweight accessibility tree — thay thế raw HTML, tiết kiệm 90% token |
| **Lighthouse** | Audit SEO, Performance (LCP/FCP/CLS), Accessibility (WCAG), Best Practices |
| **SSE transport** | Expose MCP qua HTTP/SSE — kết nối Hermes, Ollama, Open WebUI |

---

## Cài đặt nhanh

```bash
git clone https://github.com/huynhlongdai/dk-browser.git
cd dk-browser
bash install.sh
```

Script tự động build MCP server và in ra config entry cần copy vào IDE.

---

## Setup thủ công

### 1. Build MCP Server

```bash
cd mcp-server
npm install
npm run build
```

### 2. Cài Chrome Extension

1. Mở `chrome://extensions`
2. Bật **Developer mode**
3. Nhấn **Load unpacked** → chọn thư mục `extension/`
4. Extension **DK Browser** xuất hiện trên toolbar

### 3. Cấu hình MCP cho IDE

**Windsurf** — `~/.codeium/windsurf/mcp_config.json`

```json
{
  "mcpServers": {
    "dk-browser": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/dk-browser/mcp-server/dist/index.js"],
      "env": {
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.dk-browser-profiles",
        "BASE_DEBUG_PORT": "9222"
      }
    }
  }
}
```

**Cursor** — `~/.cursor/mcp.json` | **Claude Desktop** — `~/Library/Application Support/Claude/claude_desktop_config.json` | **VS Code** — `.vscode/mcp.json`

→ Xem chi tiết tại [SETUP.md](./SETUP.md)

---

## Các MCP Tools chính

### Profile & Browser (CDP)

| Tool | Mô tả |
|------|-------|
| `profile_create` | Tạo profile mới |
| `profile_launch` | Mở Chrome với profile |
| `profile_list` | Liệt kê profiles |
| `profile_stop` | Đóng Chrome instance |
| `browser_navigate` | Điều hướng URL |
| `browser_screenshot` | Chụp ảnh trang |
| `browser_click` | Click element/toạ độ |
| `browser_type` | Gõ văn bản |
| `browser_evaluate` | Chạy JavaScript |
| `browser_run_parallel` | Điều khiển nhiều profile đồng thởi |

### Extension Bridge (ext_*)

| Tool | Mô tả |
|------|-------|
| `ext_tabs_list` | Liệt kê tab đang mở |
| `ext_navigate` | Điều hướng tab |
| `ext_click` / `ext_type` | Click, gõ qua extension |
| `ext_wait_element` | Chờ CSS selector xuất hiện |
| `ext_get_text` / `ext_get_attribute` | Đọc nội dung/thuộc tính |
| `ext_count_element` | Đếm số element |
| `ext_scroll_to_top/bottom/element` | Cuộn trang |
| `ext_random_scroll` | Cuộn ngẫu nhiên như người dùng thật |
| `ext_mouse_hold` | Giữ chuột (CAPTCHA press-hold) |
| `ext_drag` | Kéo thả |
| `ext_select_dropdown` | Chọn option trong `<select>` |
| `ext_file_upload` | Upload file |
| `ext_get_cookies` / `ext_set_cookies` | Export/import cookies |
| `ext_accept_alert` / `ext_cancel_alert` | Xử lý alert/confirm/prompt |
| `ext_switch_to_frame` / `ext_in_frame_eval` | Tương tác với iframe |
| `ext_switch_to_popup` | Chờ popup/OAuth window mở |
| `ext_wait_url_changed` | Chờ URL thay đổi |
| `ext_screenshot` | Chụp ảnh qua extension |
| `ext_cursor_move` / `ext_cursor_click` | Điều khiển cursor animation |
| `ext_inject_console_capture` | Bật capture console.log/warn/error + JS errors |
| `ext_get_console_logs` | Đọc logs đã bắt được (clear tùy chọn) |
| `ext_get_page_errors` | Chỉ lấy error-level logs |
| `ext_inject_network_capture` | Bật capture fetch/XHR requests |
| `ext_get_network_logs` | Đọc requests (filter URL/status) |
| `ext_get_dom_snapshot` | Accessibility tree nhẹ — role/selector/label/value |

### Lighthouse & Audits

| Tool | Mô tả |
|------|-------|
| `lighthouse_audit` | Chạy Lighthouse: Performance (LCP/FCP/CLS), Accessibility (WCAG), SEO, Best Practices |

### Recipe System

| Tool | Mô tả |
|------|-------|
| `ext_recipe_save` | Lưu automation flow |
| `ext_recipe_run` | Replay recipe (không cần AI) |
| `ext_recipe_list` | Liệt kê recipes |
| `ext_recipe_export` / `ext_recipe_import` | Chia sẻ recipes |

### GPMLogin / GPMGlobal (Antidetect Browser)

| Tool | Mô tả |
|------|-------|
| `gpm_list_providers` | Liệt kê GPM providers (GPMLogin, GPMGlobal) và trạng thái |
| `gpm_list_profiles` | Liệt kê profiles từ GPMLogin/GPMGlobal |
| `gpm_start_profile` | Mở profile antidetect và kết nối CDP |
| `gpm_stop_profile` | Đóng profile antidetect |
| `gpm_connect_existing` | Kết nối vào profile GPM đang chạy sẵn (theo debug port) |

### Action Recorder (Ghi thao tác → Workflow)

| Tool | Mô tả |
|------|-------|
| `recorder_start` | Bắt đầu ghi thao tác trên browser |
| `recorder_stop` | Dừng ghi và trả về workflow steps |
| `recorder_pause` / `recorder_resume` | Tạm dừng / tiếp tục ghi |
| `recorder_get_actions` | Lấy thao tác đã ghi (format: workflow, flow, raw) |
| `recorder_list_sessions` | Liệt kê các phiên ghi |

---

## Ví dụ sử dụng

**Tạo profile và mở trang web:**
```
Tạo profile "work", mở Chrome và vào https://github.com
```

**Điều khiển tab hiện tại qua extension:**
```
Lấy danh sách tab đang mở, cuộn xuống dưới tab đầu tiên, chụp ảnh
```

**Lưu automation flow:**
```
Lưu lại các bước vừa thực hiện thành recipe tên "daily-check"
```

**Replay không cần AI:**
```
Chạy recipe "daily-check"
```

**Dùng GPMLogin profile:**
```
Liệt kê profiles từ GPMLogin, mở profile "abc123", vào https://x.com
```

**Ghi thao tác tạo workflow:**
```
Bắt đầu ghi thao tác trên profile "work". Tôi sẽ thao tác trong browser, sau đó dừng ghi và cho tôi workflow JSON.
```

**AI tự thao tác và sinh workflow:**
```
Dùng GPMLogin mở profile "test1", vào https://x.com, thực hiện đăng nhập và ghi lại tất cả thao tác thành workflow.
```

---

## Biến môi trường

| Biến | Mặc định | Mô tả |
|------|----------|-------|
| `BROWSER_PROFILES_DIR` | `~/.dk-browser-profiles` | Thư mục lưu Chrome profiles |
| `BASE_DEBUG_PORT` | `9222` | Port CDP đầu tiên (tăng dần theo profile) |
| `WS_BRIDGE_PORT` | `9009` | Port WebSocket bridge với extension |
| `DK_HTTP_PORT` | *(unset)* | Set để expose SSE endpoint thay vì stdio (ví dụ: `8808`) |
| `GPMLOGIN_API_URL` | `http://127.0.0.1:19995` | GPMLogin API endpoint |
| `GPMLOGIN_API_VERSION` | `v3` | GPMLogin API version |
| `GPMGLOBAL_API_URL` | `http://127.0.0.1:9495` | GPMGlobal API endpoint |
| `GPMGLOBAL_API_VERSION` | `v1` | GPMGlobal API version |

---

## Yêu cầu hệ thống

- **Node.js** >= 18
- **Chrome** (hoặc Edge, Brave)
- **macOS** / **Linux** (Windows: chưa test đầy đủ)

---

## Phát triển

```bash
cd mcp-server
npm run dev        # hot reload với tsx watch
npm run build      # build production
```

---

## License

MIT © [huynhlongdai](https://github.com/huynhlongdai)
