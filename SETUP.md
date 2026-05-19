# DK Browser — Hướng dẫn Setup (Cross-machine)

## Yêu cầu

- **Node.js** >= 18  
- **Chrome** (hoặc Chromium, Edge, Brave)  
- **Git** (để clone repo)

---

## 1. Clone & Build

```bash
git clone <repo-url> dk-browser
cd dk-browser/mcp-server
npm install
npm run build
```

Sau khi build xong, file chạy sẽ ở: `mcp-server/dist/index.js`

---

## 2. Cài Extension Chrome

1. Mở `chrome://extensions`
2. Bật **Developer mode** (góc trên phải)
3. Nhấn **Load unpacked** → chọn thư mục `extension/`
4. Extension **DK Browser** sẽ xuất hiện

> Mỗi lần thay đổi `background.js` hoặc `manifest.json` cần **Reload** extension.

---

## 3. Cấu hình MCP cho từng tool

### Windsurf / Codeium

File: `~/.codeium/windsurf/mcp_config.json`

```json
{
  "mcpServers": {
    "dk-browser": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/mcp-server/dist/index.js"],
      "env": {
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.dk-browser-profiles",
        "BASE_DEBUG_PORT": "9222"
      }
    }
  }
}
```

### Cursor

File: `~/.cursor/mcp.json`

```json
{
  "mcpServers": {
    "dk-browser": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/mcp-server/dist/index.js"],
      "env": {
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.dk-browser-profiles",
        "BASE_DEBUG_PORT": "9222"
      }
    }
  }
}
```

### Claude Desktop

File: `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS)  
File: `%APPDATA%\Claude\claude_desktop_config.json` (Windows)

```json
{
  "mcpServers": {
    "dk-browser": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/mcp-server/dist/index.js"],
      "env": {
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.dk-browser-profiles",
        "BASE_DEBUG_PORT": "9222"
      }
    }
  }
}
```

### VS Code (GitHub Copilot Agent Mode)

File: `.vscode/mcp.json` (trong workspace)

```json
{
  "servers": {
    "dk-browser": {
      "type": "stdio",
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/mcp-server/dist/index.js"],
      "env": {
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.dk-browser-profiles",
        "BASE_DEBUG_PORT": "9222"
      }
    }
  }
}
```

### Continue.dev (VS Code extension)

File: `~/.continue/config.json` — thêm vào `mcpServers`:

```json
{
  "mcpServers": [
    {
      "name": "dk-browser",
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/mcp-server/dist/index.js"],
      "env": {
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.dk-browser-profiles",
        "BASE_DEBUG_PORT": "9222"
      }
    }
  ]
}
```

### Hermes / Ollama / Open WebUI (SSE transport)

DK Browser có **SSE transport tích hợp sẵn** — không cần proxy hay supergateway.

**Bước 1**: Chạy server với `DK_HTTP_PORT`:

```bash
DK_HTTP_PORT=8808 node /PATH/TO/mcp-server/dist/index.js
# SSE endpoint:    http://0.0.0.0:8808/sse
# Health endpoint: http://0.0.0.0:8808/health
```

**Bước 2**: Thêm vào client:

| Tool | Config |
|------|--------|
| **Open WebUI** (>= 0.5) | Settings → Tools → Add MCP → URL: `http://localhost:8808/sse` |
| **Msty** | Tools → Add MCP → SSE URL: `http://localhost:8808/sse` |
| **AnythingLLM** | Settings → Agent Tools → Custom MCP → SSE |
| **Cursor / Continue.dev** | Thêm entry kiểu `url: "http://localhost:8808/sse"` |

**Ví dụ config Cursor với SSE:**

```json
{
  "mcpServers": {
    "dk-browser-sse": {
      "url": "http://localhost:8808/sse"
    }
  }
}
```

> **Lưu ý**: Cả stdio và SSE đều dùng chung toàn bộ tools — không có giới hạn tính năng.

---

## 4. Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|------|----------|---------|
| `BROWSER_PROFILES_DIR` | `~/.dk-browser-profiles` | Thư mục lưu profile trình duyệt |
| `BASE_DEBUG_PORT` | `9222` | Port CDP đầu tiên (mỗi profile +1) |
| `WS_BRIDGE_PORT` | `9009` | Port WebSocket bridge với extension |
| `DK_HTTP_PORT` | *(không set)* | Khi set, khởi động SSE server tại port này thay vì stdio |

---

## 5. Script cài nhanh (macOS/Linux)

```bash
#!/bin/bash
# install.sh
cd mcp-server
npm install
npm run build
echo "✅ Build done: mcp-server/dist/index.js"
echo ""
echo "📌 Add to your MCP config:"
echo "   command: node"
echo "   args: [\"$(pwd)/dist/index.js\"]"
```

---

## 6. Kiểm tra kết nối

Sau khi cấu hình xong, restart IDE/agent rồi gọi tool:

```
ext_status          → kiểm tra extension bridge
ext_tabs_list       → liệt kê tab đang mở
profile_list        → liệt kê browser profiles
lighthouse_audit    → audit url bất kỳ (không cần extension)
```

Nếu `ext_status` báo `connected: false` → kiểm tra extension đã được load và không có lỗi.

---

## 7. Tính năng mới (v0.4.0)

### Console & Network Capture (qua Extension)

```
1. ext_inject_console_capture  → bật bắt log
2. ext_inject_network_capture  → bật bắt request
3. (thực hiện thao tác trên trang...)
4. ext_get_console_logs        → đọc log
5. ext_get_network_logs        → đọc requests (filter theo URL/status)
6. ext_get_page_errors         → chỉ xem JS errors
```

### DOM Snapshot (token-efficient)

```
ext_get_dom_snapshot  → trả về role, selector, label cho mọi element hiển thị
                        Tiết kiệm ~90% token so với full HTML
```

### Lighthouse Audit

```
lighthouse_audit url="https://example.com" categories=["performance","seo"]
→ Trả về điểm và danh sách vấn đề cụ thể
```

> Yêu cầu Chrome được cài trên máy. Không cần extension hay profile.

### SSE Transport

```bash
DK_HTTP_PORT=8808 node mcp-server/dist/index.js
# Kết nối từ bất kỳ HTTP/SSE MCP client
curl http://localhost:8808/health
```
