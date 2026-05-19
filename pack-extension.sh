#!/bin/bash
# DK Browser — Pack extension for Chrome Web Store upload
# Usage: bash pack-extension.sh

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
VERSION=$(node -p "require('${SCRIPT_DIR}/extension/manifest.json').version")
ZIPNAME="dk-browser-v${VERSION}.zip"

echo "📦 Packing DK Browser v${VERSION}..."

cd "$(dirname "$0")"

zip -r "${ZIPNAME}" extension/ \
  --exclude "extension/.DS_Store" \
  --exclude "extension/**/.DS_Store" \
  --exclude "extension/node_modules/*" \
  --exclude "extension/*.map" \
  --exclude "extension/create-store-assets.js" \
  --exclude "extension/store-assets/*"

echo ""
echo "✅ Created: ${ZIPNAME}"
echo "   Size: $(du -sh ${ZIPNAME} | cut -f1)"
echo ""
echo "Next steps:"
echo "  1. Go to https://chrome.google.com/webstore/devconsole"
echo "  2. New Item → Upload ${ZIPNAME}"
echo "  3. Fill in details from STORE_LISTING.md"
echo "  4. Upload privacy policy at: extension/privacy-policy.html"
echo "  5. Upload screenshots from: extension/store-assets/"
