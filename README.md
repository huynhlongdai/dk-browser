# DK Browser

**Multi-profile browser automation via MCP — compatible with Windsurf, Cursor, VS Code.**

Inspired by the [Codex Chrome extension](https://chromewebstore.google.com/detail/codex/...) by OpenAI, re-architected for Windsurf's MCP-based Cascade agent with native multi-profile support.

---

## Architecture

```
Windsurf IDE (Cascade Agent)
    ↓ MCP tools (stdio)
cascade-browser MCP Server  (Node.js)
    ↓ Chrome DevTools Protocol (CDP) via HTTP/WebSocket
Chrome Browser Instances (one per profile, each on a unique debug port)
    ↑ Visual feedback
Chrome Extension (DK Browser)  — profile registry + overlay UI + Antigravity RPC bridge
```

---

## Setup

### 1. Install MCP Server

```bash
cd mcp-server
npm install
npm run build
```

### 2. Configure Windsurf

Copy the config into your Windsurf MCP settings:

```bash
# macOS
cp windsurf-mcp-config.json ~/.codeium/windsurf/mcp_config.json
```

Or **merge** the `mcpServers` block into your existing `mcp_config.json`.

> Adjust the path in `windsurf-mcp-config.json` if your project is in a different location.

### 3. Install Chrome Extension

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked** → select the `extension/` folder
4. Pin the **DK Browser** extension to the toolbar

### 4. Generate Icons (optional)

```bash
cd extension
npm install canvas   # one-time
node generate-icons.js
```

---

## Usage with Cascade

### Create and launch browser profiles

Ask Cascade in the chat:

```
Create a browser profile called "work" and navigate it to https://github.com
```

Cascade will call:
1. `profile_create` → registers profile
2. `profile_launch` → opens Chrome with `--remote-debugging-port=9222 --user-data-dir=~/.cascade-browser-profiles/work`
3. `browser_navigate` → goes to GitHub

### Multi-profile parallel actions

```
Open profiles "work" and "personal", then navigate both to google.com simultaneously
```

Cascade will call `browser_run_parallel` with two navigate actions.

### Screenshot

```
Take a screenshot of the "work" profile
```

Returns a base64 PNG image displayed in the Cascade chat.

---

## Available MCP Tools

| Tool | Description |
|------|-------------|
| `profile_create` | Register a new profile with unique ID |
| `profile_launch` | Launch Chrome instance for a profile |
| `profile_list` | List all profiles + status |
| `profile_stop` | Close a Chrome instance |
| `browser_navigate` | Navigate to URL |
| `browser_screenshot` | Capture page screenshot (returns image) |
| `browser_click` | Click element or coordinates |
| `browser_type` | Type text into input |
| `browser_scroll` | Scroll the page |
| `browser_extract` | Extract text/attributes from elements |
| `browser_evaluate` | Run arbitrary JavaScript |
| `browser_page_info` | Get current URL + title |
| `browser_run_parallel` | Run actions across multiple profiles simultaneously |

---

## Chrome Extension Features

- **Profile↔Window mapping** — assign any Chrome window to a named profile
- **Visual overlay badge** — purple badge shows which profile controls each window
- **Animated cursor** — visual feedback during automated actions (Bezier animation)
- **Element highlight** — highlights clicked elements with a glow effect
- **Auto-refresh** — popup updates in real-time as windows open/close

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `BROWSER_PROFILES_DIR` | `~/.cascade-browser-profiles` | Base dir for Chrome user-data-dirs |
| `BASE_DEBUG_PORT` | `9222` | Starting CDP port (increments per profile) |

---

## Development

```bash
# Run MCP server in dev mode (hot reload)
cd mcp-server
npm run dev
```

---

## Differences from Codex Extension

| | Codex | DK Browser |
|---|---|---|
| Agent | OpenAI Codex CLI | Windsurf Cascade (MCP) |
| Communication | Native Messaging | MCP stdio + CDP direct |
| Multi-profile | ❌ | ✅ (isolated Chrome instances) |
| Protocol | JSON-RPC over NM | MCP over stdio |
| Platform | macOS/Win/Linux | macOS/Linux (Win: untested) |
