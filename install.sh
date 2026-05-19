#!/bin/bash
# DK Browser — Quick Install Script
# Usage: bash install.sh

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MCP_DIR="$SCRIPT_DIR/mcp-server"
DIST="$MCP_DIR/dist/index.js"
PROFILES_DIR="$HOME/.cascade-browser-profiles"

echo "=== DK Browser Install ==="
echo ""

# Check Node
if ! command -v node &>/dev/null; then
  echo "❌ Node.js not found. Install from https://nodejs.org (>=18)"
  exit 1
fi
NODE_VER=$(node -e "process.stdout.write(process.versions.node)")
echo "✅ Node.js $NODE_VER"

# Build MCP server
echo ""
echo "📦 Building MCP server..."
cd "$MCP_DIR"
npm install --silent
npm run build --silent
echo "✅ Built: $DIST"

# Create profiles dir
mkdir -p "$PROFILES_DIR"
echo "✅ Profiles dir: $PROFILES_DIR"

# Detect OS / IDE config paths
WINDSURF_CFG="$HOME/.codeium/windsurf/mcp_config.json"
CURSOR_CFG="$HOME/.cursor/mcp.json"
CLAUDE_CFG="$HOME/Library/Application Support/Claude/claude_desktop_config.json"

MCP_ENTRY=$(cat <<EOF
    "dk-browser": {
      "command": "node",
      "args": ["$DIST"],
      "env": {
        "BROWSER_PROFILES_DIR": "$PROFILES_DIR",
        "BASE_DEBUG_PORT": "9222"
      }
    }
EOF
)

echo ""
echo "=== MCP Config Entry ==="
echo ""
echo "$MCP_ENTRY"
echo ""
echo "Copy entry trên vào file config MCP của IDE bạn đang dùng:"
echo ""

[ -f "$WINDSURF_CFG" ]  && echo "  Windsurf  → $WINDSURF_CFG"
[ -f "$CURSOR_CFG" ]    && echo "  Cursor    → $CURSOR_CFG"
[ -f "$CLAUDE_CFG" ]    && echo "  Claude    → $CLAUDE_CFG"

echo ""
echo "=== Extension Chrome ==="
echo "  1. Mở chrome://extensions"
echo "  2. Bật Developer mode"
echo "  3. Load unpacked → chọn: $SCRIPT_DIR/extension/"
echo ""
echo "=== Done! Restart IDE/agent để load MCP tools ==="
