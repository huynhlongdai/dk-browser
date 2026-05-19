# DK Browser — Setup Guide (Cross-machine)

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
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.cascade-browser-profiles",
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
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.cascade-browser-profiles",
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
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.cascade-browser-profiles",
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
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.cascade-browser-profiles",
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
        "BROWSER_PROFILES_DIR": "/Users/YOUR_NAME/.cascade-browser-profiles",
        "BASE_DEBUG_PORT": "9222"
      }
    }
  ]
}
```

### Hermes / Local LLM Agent (Ollama + qua MCP proxy)

Nếu bạn dùng **Hermes model** (NousResearch Hermes-3, v.v.) qua Ollama, cần thêm **MCP proxy client** vì Ollama tự nó không có MCP client.  
Các giải pháp:

| Tool | Cách dùng |
|------|-----------|
| **Open WebUI** (>= 0.5) | Settings → Tools → Add MCP server (HTTP/SSE) |
| **mcp-proxy** | Chạy `npx @modelcontextprotocol/server-everything` làm SSE bridge |
| **Msty** | Native MCP support, thêm dk-browser vào Tools |
| **AnythingLLM** | Settings → Agent Tools → Custom MCP |
| **Letta (MemGPT)** | Dùng `letta-client` với MCP tool plugin |

**Cách chạy dk-browser qua SSE (cho Open WebUI / Msty):**

```bash
npx @modelcontextprotocol/inspector node /PATH/TO/mcp-server/dist/index.js
# Truy cập http://localhost:6274 để test, hoặc dùng port SSE
```

Hoặc dùng `supergateway` để expose MCP stdio → SSE/HTTP:

```bash
npx supergateway --stdio "node /PATH/TO/mcp-server/dist/index.js" --port 8808
# SSE endpoint: http://localhost:8808/sse
```

---

## 4. Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|------|----------|---------|
| `BROWSER_PROFILES_DIR` | `~/.cascade-browser-profiles` | Thư mục lưu profile trình duyệt |
| `BASE_DEBUG_PORT` | `9222` | Port CDP đầu tiên (mỗi profile +1) |
| `WS_BRIDGE_PORT` | `9009` | Port WebSocket bridge với extension |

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
ext_status → kiểm tra extension bridge
ext_tabs_list → liệt kê tab đang mở
profile_list → liệt kê browser profiles
```

Nếu `ext_status` báo `connected: false` → kiểm tra extension đã được load và không có lỗi.
