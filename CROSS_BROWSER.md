# DK Browser — Cross-Browser Extension Support

## Tổng Quan

DK Browser extension (v0.3.0) được thiết kế theo MV3 (Manifest V3), tương thích với mọi trình duyệt Chromium.

Tích hợp tính năng từ Antigravity Browser Extension: `data-dk-tab-id` injection, RPC bridge (postMessage ↔ chrome.runtime), screen recording, CSP `frame-src http://localhost:*`. Dưới đây là bảng tương thích và hướng dẫn cho từng trình duyệt.

## Bảng Tương Thích

| Trình duyệt | Extension MV3 | CDP Support | WebSocket Bridge | Ghi chú |
|---|---|---|---|---|
| **Chrome** | ✓ Native | ✓ | ✓ | Hỗ trợ đầy đủ |
| **Edge** | ✓ Native | ✓ | ✓ | Dùng chung extension Chrome |
| **Brave** | ✓ Native | ✓ | ✓ | Cần tắt Brave Shields cho CDP |
| **Opera** | ✓ Native | ✓ | ✓ | Dùng chung extension Chrome |
| **Vivaldi** | ✓ Native | ✓ | ✓ | Dùng chung extension Chrome |
| **Firefox** | ✗ (cần port) | ✗ (dùng WebDriver BiDi) | ✗ (cần adapter riêng) | Xem mục Firefox bên dưới |
| **Safari** | ✗ (cần port) | ✗ (dùng WebDriver) | ✗ (cần adapter riêng) | Xem mục Safari bên dưới |

## Chromium (Chrome / Edge / Brave / Opera / Vivaldi)

Tất cả trình duyệt Chromium dùng chung một extension. Các bước:

### 1. Load Extension

```
1. Mở trình duyệt → chrome://extensions (hoặc edge://extensions, brave://extensions...)
2. Bật "Developer mode"
3. Click "Load unpacked"
4. Chọn thư mục extension/ — tên hiển thị **DK Browser**
```

### 2. Extension Tự Động Kết Nối

Extension tự động kết nối WebSocket đến `ws://127.0.0.1:9009` (MCP bridge server). Khi MCP server chạy, extension sẽ hiển thị trạng thái "Connected".

### 3. Tính Năng Được Hỗ Trợ

- **ext_tabs_list**: Liệt kê tất cả tab đang mở
- **ext_navigate**: Điều hướng tab
- **ext_click / ext_type**: Tương tác với trang
- **ext_screenshot**: Chụp màn hình tab
- **ext_extract**: Trích xuất nội dung
- **ext_cursor_***: Điều khiển con trỏ ảo
- **ext_find_element**: Tìm element với fallback selectors

---

## Firefox

Firefox dùng WebExtensions API (tương tự MV2/MV3 nhưng có khác biệt). Cần port extension riêng.

### Khác Biệt Chính

| Chrome API | Firefox API |
|---|---|
| `chrome.tabs` | `browser.tabs` |
| `chrome.windows` | `browser.windows` |
| `chrome.storage` | `browser.storage` |
| `chrome.scripting` | `browser.scripting` (FF 128+) |
| `chrome.debugger` | ✗ Không hỗ trợ |
| `chrome.webRequest` | `browser.webRequest` |
| `service_worker` | `background.scripts` (MV2) hoặc `background.service_worker` (MV3 experimental) |

### Port Extension Sang Firefox

```bash
# 1. Tạo bản copy cho Firefox
cp -r extension/ extension-firefox/

# 2. Sửa manifest.json
# - Đổi "service_worker" thành "scripts": ["background.js"]
# - Thêm "browser_specific_settings": {"gecko": {"id": "dk-browser@control.dev"}}
# - Bỏ "offscreen" permission (không hỗ trợ)

# 3. Load vào Firefox
# Mở about:debugging → This Firefox → Load Temporary Add-on
# Chọn manifest.json trong extension-firefox/
```

### Firefox CDP Thay Thế

Firefox không hỗ trợ CDP. Thay vào đó dùng **WebDriver BiDi**:

```typescript
// Kết nối Firefox qua WebDriver BiDi
// Launch Firefox với --remote-debugging-port (geckodriver)
// Dùng WebDriver BiDi protocol thay vì CDP
```

---

## Safari

Safari dùng Safari Web Extensions (khác biệt lớn nhất). Cần Xcode để build.

### Khác Biệt Chính

- Extension phải được đóng gói qua Xcode project
- Dùng `browser.*` API (giống Firefox)
- Không hỗ trợ `chrome.debugger`
- Không hỗ trợ `webRequest` blocking
- Không hỗ trợ `offscreen`
- Content scripts bị giới hạn hơn

### Port Extension Sang Safari

```bash
# 1. Cài đặt Xcode + Safari
# 2. Dùng safari-web-extension-converter
xcrun safari-web-extension-converter extension/

# 3. Mở project Xcode được tạo
# 4. Build & Run lên Safari
# 5. Enable extension trong Safari → Preferences → Extensions
```

### Safari Automation Thay Thế

Safari không hỗ trợ CDP. Dùng **WebDriver** (safaridriver):

```bash
# Enable Safari remote automation
safaridriver --enable

# Kết nối qua WebDriver protocol
# Port: thường là random, cần parse từ output
```

---

## Kiến Trúc Adapter Cho Multi-Browser Extension

```
┌──────────────────────────────────────────────┐
│              MCP Server                       │
│  ┌──────────────────────────────────────────┐│
│  │        ExtensionBridge (WS 9009)         ││
│  │  ┌─────────┐ ┌─────────┐ ┌───────────┐  ││
│  │  │ Chrome  │ │ Firefox │ │  Safari   │  ││
│  │  │ Adapter │ │ Adapter │ │  Adapter  │  ││
│  │  └────┬────┘ └────┬────┘ └─────┬─────┘  ││
│  └───────┼───────────┼────────────┼────────┘│
│          │           │            │          │
│    ┌─────▼─────┐ ┌──▼────┐ ┌────▼──────┐    │
│    │ Chrome    │ │Firefox│ │  Safari   │    │
│    │ Extension │ │ Addon │ │ Extension │    │
│    │ (MV3)     │ │ (MV2) │ │ (Xcode)   │    │
│    └───────────┘ └───────┘ └───────────┘    │
└──────────────────────────────────────────────┘
```

## Khuyến Nghị

1. **Ưu tiên Chromium** — Chrome/Edge/Brave/Opera/Vivaldi dùng chung extension, hỗ trợ đầy đủ nhất
2. **Firefox** — Port khi cần, dùng WebDriver BiDi thay CDP
3. **Safari** — Chỉ port khi thực sự cần, giới hạn tính năng nhiều nhất

## Tham Khảo

- **Antigravity Browser Extension v1.11.3**: MV3, `externally_connectable`, `document_start` + `all_frames`, tab ID injection, RPC bridge
- Antigravity-inspired features đã tích hợp vào DK Browser v0.3.0
- GPM Login Global: Multi-profile với port tùy chỉnh
- Playwright: Cross-browser automation API (tham khảo cách họ abstract browser differences)
