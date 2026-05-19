# DK Browser — Hướng Dẫn Sử Dụng

> **Phiên bản:** 0.3.0 | **Cập nhật:** 2026-05-14

DK Browser là bộ công cụ tự động hóa trình duyệt qua MCP (Model Context Protocol), hỗ trợ đa trình duyệt, điều khiển từ xa, và workflow tự động. Tích hợp Antigravity RPC bridge, `@dk` slash commands, và đổi tên hoàn toàn từ CascadeControl.

---

## Mục Lục

1. [Cài Đặt](#1-cài-đặt)
2. [Quản Lý Profile](#2-quản-lý-profile)
3. [Điều Khiển Trình Duyệt](#3-điều-khiển-trình-duyệt)
4. [Extension Bridge](#4-extension-bridge)
5. [Slash Commands](#5-slash-commands)
6. [Recipe & Workflow](#6-recipe--workflow)
7. [Error Recovery & Self-Healing](#7-error-recovery--self-healing)
8. [Tính Năng Nâng Cao](#8-tính-năng-nâng-cao)
9. [Tham Chiếu Tool](#9-tham-chiếu-tool)
10. [Biến Môi Trường](#10-biến-môi-trường)

---

## 1. Cài Đặt

### Yêu cầu

- **Node.js** ≥ 18
- **npm** ≥ 9
- Trình duyệt Chromium (Chrome/Edge/Brave/Opera/Vivaldi) hoặc Firefox

### Build

```bash
cd cascade-browser-control/mcp-server
npm install
npm run build
```

### Cấu hình MCP trong Windsurf

Thêm vào file cấu hình MCP của Windsurf:

```json
{
  "mcpServers": {
    "dk-browser": {
      "command": "node",
      "args": ["/Users/longx/ExtenWindsurf/cascade-browser-control/mcp-server/dist/index.js"]
    }
  }
}
```

Sau đó **restart Windsurf** để load MCP server.

---

## 2. Quản Lý Profile

Mỗi profile là một instance trình duyệt riêng biệt với user data, cookie, extension độc lập.

### Tạo Profile

```
profile_create --id "work" --name "Công Việc"
```

**Tham số:**

| Param | Kiểu | Bắt buộc | Mô tả |
|---|---|---|---|
| `id` | string | ✓ | ID duy nhất (vd: `work`, `personal`, `test1`) |
| `name` | string | ✓ | Tên hiển thị |
| `browser` | enum | ✗ | `chrome` (mặc định), `edge`, `brave`, `firefox`, `opera`, `vivaldi` |
| `debuggingPort` | number | ✗ | Port debug tùy chỉnh (mặc định: auto từ 9222) |

### Chỉ Định Port Tùy Chỉnh (Remote Debugging)

Tương tự GPM Login Global, bạn có thể gán port cố định cho từng profile:

```
profile_create --id "server-1" --name "Server 1" --debuggingPort 9230
```

**Lợi ích:**
- Kết nối từ máy khác qua `http://<IP>:9230`
- Tích hợp với công cụ external (Postman, curl, script riêng)
- Port cố định giúp firewall/port forwarding dễ quản lý

> **Lưu ý bảo mật:** Mặc định `--remote-debugging-address=127.0.0.1` chỉ cho phép kết nối local. Để mở remote, thêm `--remote-debugging-address=0.0.0.0` qua biến môi trường hoặc extra args.

### Launch / Stop Profile

```
profile_launch --profileId "work"
profile_stop --profileId "work"
```

### Kiểm Tra Browser Đã Cài

```
browser_list
```

Trả về danh sách browser được hỗ trợ + trạng thái đã cài đặt.

---

## 3. Điều Khiển Trình Duyệt

Tất cả tool `browser_*` yêu cầu `profileId` đã được launch.

### Điều Hướng

```
browser_navigate --profileId "work" --url "https://example.com"
browser_reload --profileId "work"
browser_back --profileId "work"
browser_forward --profileId "work"
browser_close_tab --profileId "work"
```

### Tương Tác

```
browser_click --profileId "work" --selector "#login-btn"
browser_click --profileId "work" --x 500 --y 300
browser_type --profileId "work" --selector "#email" --text "user@example.com"
browser_key_press --profileId "work" --key "Enter"
browser_scroll --profileId "work" --deltaY 500
browser_scroll_to_element --profileId "work" --selector "#footer"
browser_wait_for_element --profileId "work" --selector ".loaded" --timeout 10000
```

### Trích Xuất

```
browser_screenshot --profileId "work"
browser_screenshot --profileId "work" --fullPage true
browser_extract --profileId "work" --selector "h1"
browser_extract --profileId "work" --selector "a" --attribute "href"
```

### Cookie

```
browser_get_cookies --profileId "work"
browser_get_cookies --profileId "work" --urls '["https://example.com"]'
browser_set_cookies --profileId "work" --cookies '[{"name":"token","value":"abc123","domain":".example.com"}]'
```

### Nâng Cao

```
browser_drag --profileId "work" --fromSelector ".item" --toSelector ".dropzone"
browser_file_upload --profileId "work" --selector "input[type=file]" --filePaths '["/path/to/file.pdf"]'
browser_select_dropdown --profileId "work" --selector "select" --value "option1"
browser_switch_to_frame --profileId "work" --selector "iframe"
browser_switch_to_main --profileId "work"
browser_accept_alert --profileId "work"
browser_dismiss_alert --profileId "work"
browser_delay --ms 2000
browser_evaluate --profileId "work" --expression "document.title"
```

### Biến Session

```
browser_set_variable --key "username" --value "john"
browser_get_variable --key "username"
```

---

## 4. Extension Bridge

Các tool `ext_*` giao tiếp trực tiếp với Chrome Extension qua WebSocket bridge (port 9009).

### Yêu cầu

- Load extension `extension/` vào Chrome (Developer mode → Load unpacked) — tên hiển thị: **DK Browser**
- Extension sẽ tự động kết nối WebSocket đến `ws://127.0.0.1:9009`

### Các Tool

```
ext_status                          # Kiểm tra extension đã kết nối chưa
ext_tabs_list                       # Liệt kê tất cả tab đang mở
ext_navigate --tabId 123 --url "https://example.com"
ext_click --tabId 123 --selector "#btn"
ext_type --tabId 123 --text "hello"
ext_type_native --tabId 123 --text "hello"  # Dùng cho React/Vue controlled inputs
ext_press_enter --tabId 123
ext_extract --tabId 123 --selector "h1"
ext_screenshot --tabId 123
ext_scroll --tabId 123 --deltaY 300
ext_find_element --tabId 123 --selectors '["#btn",".btn","button"]'
ext_wait_for_load --tabId 123
ext_cursor_move --tabId 123 --x 500 --y 300
ext_cursor_click --tabId 123 --x 500 --y 300
ext_cursor_highlight --tabId 123 --selector "#btn"
ext_cursor_hide --tabId 123
```

---

## 5. Slash Commands

> **Prefix `@dk`** — giúp phân biệt rõ với lệnh hệ thống của Windsurf (`/workflow`, `/help`), Cursor, VS Code... Không bị xung đột trên bất kỳ IDE nào.

Cú pháp chung:

```
@dk <lệnh> [tham_số] [--flag value]
```

**Hỗ trợ 2 format:**
- `@dk go https://example.com` (chuẩn)
- `@dk:go https://example.com` (rút gọn)

Gõ `@dk help` để xem tất cả lệnh. Gõ `@dk help examples` để xem workflow mẫu.

### Danh Sách Lệnh (50+ lệnh)

| Danh mục | Lệnh | Ví dụ |
|---|---|---|
| **Profile** | `@dk create`, `@dk launch`, `@dk stop`, `@dk profiles`, `@dk browsers` | `@dk create bot1 Bot --browser edge --port 9230` |
| **Navigate** | `@dk go`, `@dk back`, `@dk forward`, `@dk reload`, `@dk tabs`, `@dk close` | `@dk go https://bing.com` |
| **Interact** | `@dk click`, `@dk type`, `@dk enter`, `@dk press`, `@dk hover`, `@dk scroll`, `@dk drag`, `@dk upload`, `@dk select`, `@dk frame` | `@dk click button.login` |
| **Capture** | `@dk shot`, `@dk extract`, `@dk html`, `@dk url`, `@dk title` | `@dk shot full`, `@dk extract attr a href` |
| **Recipe** | `@dk task`, `@dk recipes`, `@dk recipe`, `@dk save`, `@dk delete`, `@dk export`, `@dk import`, `@dk templates`, `@dk template`, `@dk builder` | `@dk task login --vars '{"email":"x@y.com"}'` |
| **AI** | `@dk ai` | `@dk ai "Tóm tắt: {{pageText}}" --save summary` |
| **Timing** | `@dk wait`, `@dk delay` | `@dk wait button.submit 30000` |
| **Data** | `@dk cookies`, `@dk local`, `@dk var`, `@dk vars`, `@dk pipeline` | `@dk pipeline extract .product` |
| **Network** | `@dk network` | `@dk network block *analytics*`, `@dk network mock /api '{}'` |
| **Device** | `@dk emulate` | `@dk emulate "iPhone 15"`, `@dk emulate list` |
| **Schedule** | `@dk schedule` | `@dk schedule add "0 8 * * *" scraper` |
| **Team** | `@dk share`, `@dk team` | `@dk share login-flow`, `@dk team list` |
| **Recovery** | `@dk checkpoint`, `@dk retry`, `@dk history` | `@dk checkpoint save "trước submit"` |
| **Utility** | `@dk help`, `@dk status`, `@dk eval`, `@dk alert`, `@dk search`, `@dk parallel`, `@dk clear` | `@dk help all`, `@dk search .logo` |

---

## 6. Recipe & Workflow

### Lưu Recipe

```
recipe_save --name "login-flow" --description "Đăng nhập tự động" --steps '[
  {"method":"browser_navigate","params":{"url":"https://example.com/login"}},
  {"method":"browser_type","params":{"selector":"#email","text":"{{email}}"}},
  {"method":"browser_type","params":{"selector":"#password","text":"{{password}}"}},
  {"method":"browser_click","params":{"selector":"button[type=submit]"}},
  {"method":"browser_wait_for_element","params":{"selector":".dashboard","timeout":10000}}
]'
```

### Chạy Recipe

```
recipe_run --name "login-flow" --vars '{"email":"user@test.com","password":"pass123"}'
```

### Recipe Engine Hỗ Trợ

**Điều kiện:**
```json
{
  "method": "browser_click",
  "params": { "selector": "#btn" },
  "condition": { "type": "element_visible", "selector": "#btn" }
}
```

**Vòng lặp:**
```json
{
  "method": "browser_click",
  "params": { "selector": "{{item}}" },
  "loop": { "items": ["#btn1", "#btn2", "#btn3"], "var": "item" }
}
```

### AI Prompt Injection

```
ai_prompt --prompt "Tóm tắt nội dung trang: {{pageContent}}" --saveAs "summary"
```

Yêu cầu: `OPENAI_API_KEY` trong biến môi trường.

### Visual Workflow Builder

Mở file `workflow-builder.html` trong browser để kéo-thả xây dựng workflow trực quan.

### Pre-built Templates

```
template_list
template_use --name "Form Filler" --saveAs "my-form"
```

Các template có sẵn: Signup, Login, Data Scraper, Form Filler, E-commerce Checkout, Cookie Exporter, Screenshot Capture.

---

## 7. Error Recovery & Self-Healing

### Auto-Save

Mọi bước thực thi được tự động log vào `~/.dk-browser-logs/`. Khi gặp lỗi, hệ thống tự động lưu checkpoint.

### Checkpoint

```
browser_checkpoint --profileId "work" --label "trước khi submit"
browser_restore_checkpoint --profileId "work"
```

### Self-Healing

Khi tool thất bại, hệ thống tự động:
1. **Chẩn đoán lỗi** — phân loại lỗi (timeout, selector not found, navigation fail...)
2. **Thử fallback** — thử selector thay thế, đợi thêm, reload trang
3. **Học workaround** — lưu giải pháp đã thành công cho lần sau

```
browser_retry --profileId "work"  # Tự động retry với self-healing
```

---

## 8. Tính Năng Nâng Cao

### Network Interception

```
network_add_rule --profileId "work" --rule '{"pattern":"*google-analytics*","action":"block"}'
network_add_rule --profileId "work" --rule '{"pattern":"/api/mock","action":"mock","body":"{\"ok\":true}"}'
network_list_rules --profileId "work"
network_remove_rule --profileId "work" --ruleId "rule-1"
```

### Device Emulation

```
device_emulate --profileId "work" --device "iPhone 15"
device_emulate --profileId "work" --device "Pixel 7"
device_list
```

Danh sách thiết bị: iPhone 15, iPhone 15 Pro Max, iPhone SE, Pixel 7, Pixel 7 Pro, Galaxy S23, Galaxy S23 Ultra, iPad Pro, iPad Mini, Desktop 1080p, Desktop 1440p, MacBook Pro 16.

### Data Pipeline

```
pipeline_extract --profileId "work" --selector ".product" --format "json"
pipeline_export --format "csv"
pipeline_export --format "jsonl"
pipeline_clear
```

### Task Scheduler

```
scheduler_add --name "daily-scrape" --cron "0 8 * * *" --recipe "scraper" --vars '{"url":"https://example.com"}'
scheduler_list
scheduler_remove --name "daily-scrape"
```

### Team Sharing (Supabase)

Yêu cầu: `SUPABASE_URL` + `SUPABASE_ANON_KEY` trong biến môi trường.

```
team_share --name "login-flow" --description "Auto login script" --steps [...] --author "john"
team_list
team_download --id "abc-123"
```

### Image Search

```
image_search --profileId "work" --templateSelector ".logo"
image_search --profileId "work" --templateSelector ".btn-primary" --searchSelector ".sidebar"
```

---

## 9. Tham Chiếu Tool

### Profile Management

| Tool | Mô tả |
|---|---|
| `profile_create` | Tạo profile mới |
| `profile_launch` | Khởi động browser cho profile |
| `profile_stop` | Dừng browser |
| `profile_list` | Liệt kê tất cả profile |
| `browser_list` | Liệt kê browser được hỗ trợ |

### Browser Actions

| Tool | Mô tả |
|---|---|
| `browser_navigate` | Điều hướng đến URL |
| `browser_click` | Click element hoặc tọa độ |
| `browser_type` | Gõ text vào input |
| `browser_key_press` | Nhấn phím |
| `browser_scroll` | Cuộn trang |
| `browser_scroll_to_element` | Cuộn đến element |
| `browser_wait_for_element` | Đợi element xuất hiện |
| `browser_screenshot` | Chụp màn hình |
| `browser_extract` | Trích xuất text/attribute |
| `browser_reload` | Tải lại trang |
| `browser_back` / `browser_forward` | Điều hướng lịch sử |
| `browser_close_tab` | Đóng tab hiện tại |
| `browser_get_cookies` / `browser_set_cookies` | Quản lý cookie |
| `browser_drag` | Kéo-thả |
| `browser_file_upload` | Upload file |
| `browser_select_dropdown` | Chọn dropdown |
| `browser_switch_to_frame` / `browser_switch_to_main` | Chuyển frame |
| `browser_accept_alert` / `browser_dismiss_alert` | Xử lý alert |
| `browser_delay` | Delay ms |
| `browser_evaluate` | Chạy JavaScript |
| `browser_set_variable` / `browser_get_variable` | Biến session |
| `browser_checkpoint` / `browser_restore_checkpoint` | Checkpoint |
| `browser_retry` | Retry với self-healing |
| `browser_run_parallel` | Chạy nhiều action song song |

### Extension Bridge

| Tool | Mô tả |
|---|---|
| `ext_status` | Trạng thái extension |
| `ext_tabs_list` | Danh sách tab |
| `ext_navigate` | Điều hướng tab |
| `ext_click` | Click trong tab |
| `ext_type` / `ext_type_native` | Gõ text |
| `ext_press_enter` | Nhấn Enter |
| `ext_extract` | Trích xuất text |
| `ext_screenshot` | Chụp màn hình tab |
| `ext_scroll` | Cuộn tab |
| `ext_find_element` | Tìm element với fallback |
| `ext_wait_for_load` | Đợi tab load |
| `ext_cursor_move` / `ext_cursor_click` | Điều khiển con trỏ ảo |
| `ext_cursor_highlight` / `ext_cursor_hide` | Highlight element |

### Recipe & Workflow

| Tool | Mô tả |
|---|---|
| `recipe_save` | Lưu recipe |
| `recipe_get` | Lấy chi tiết recipe |
| `recipe_list` | Liệt kê recipe |
| `recipe_delete` | Xóa recipe |
| `recipe_run` | Chạy recipe |
| `recipe_export` / `recipe_import` | Export/Import JSON |
| `ai_prompt` | AI prompt injection |
| `template_list` | Liệt kê template |
| `template_use` | Dùng template |
| `workflow_builder` | Mở visual builder |

### Advanced

| Tool | Mô tả |
|---|---|
| `network_add_rule` / `network_remove_rule` / `network_list_rules` | Network interception |
| `device_emulate` / `device_list` | Device emulation |
| `pipeline_extract` / `pipeline_export` / `pipeline_clear` | Data pipeline |
| `scheduler_add` / `scheduler_remove` / `scheduler_list` | Task scheduler |
| `team_share` / `team_list` / `team_download` | Team sharing |
| `image_search` | Image-based element search |
| `slash_command` | Parse slash command |

---

## 10. Biến Môi Trường

| Biến | Mặc định | Mô tả |
|---|---|---|
| `BROWSER_PROFILES_DIR` | `~/.cascade-browser-profiles` | Thư mục lưu profile |
| `BASE_DEBUG_PORT` | `9222` | Port debug khởi đầu |
| `OPENAI_API_KEY` | — | API key cho AI prompt injection |
| `SUPABASE_URL` | — | Supabase project URL cho team sharing |
| `SUPABASE_ANON_KEY` | — | Supabase anon key cho team sharing |

---

## Ví Dụ Thực Tế

### 1. Tạo tài khoản tự động

```
# Tạo profile mới
profile_create --id "signup" --name "Đăng Ký"

# Launch
profile_launch --profileId "signup"

# Vào trang đăng ký
browser_navigate --profileId "signup" --url "https://example.com/signup"

# Điền form
browser_type --profileId "signup" --selector "#email" --text "user@gmail.com"
browser_type --profileId "signup" --selector "#password" --text "StrongPass123!"
browser_click --profileId "signup" --selector "button[type=submit]"

# Đợi xác nhận
browser_wait_for_element --profileId "signup" --selector ".success-message" --timeout 15000

# Chụp kết quả
browser_screenshot --profileId "signup"
```

### 2. Scrape dữ liệu định kỳ

```
# Lưu recipe scrape
recipe_save --name "scraper" --steps '[
  {"method":"browser_navigate","params":{"url":"{{url}}"}},
  {"method":"browser_wait_for_element","params":{"selector":".product"}},
  {"method":"pipeline_extract","params":{"selector":".product","format":"json"}}
]'

# Lên lịch mỗi 6 giờ
scheduler_add --name "daily-scrape" --cron "0 */6 * * *" --recipe "scraper" --vars '{"url":"https://shop.com/products"}'
```

### 3. Multi-Profile Song Song

```
# Tạo 3 profile với port cố định
profile_create --id "bot-1" --name "Bot 1" --debuggingPort 9230
profile_create --id "bot-2" --name "Bot 2" --debuggingPort 9231
profile_create --id "bot-3" --name "Bot 3" --debuggingPort 9232

# Launch tất cả
profile_launch --profileId "bot-1"
profile_launch --profileId "bot-2"
profile_launch --profileId "bot-3"

# Chạy song song
browser_run_parallel --actions '[
  {"profileId":"bot-1","method":"browser_navigate","params":{"url":"https://site1.com"}},
  {"profileId":"bot-2","method":"browser_navigate","params":{"url":"https://site2.com"}},
  {"profileId":"bot-3","method":"browser_navigate","params":{"url":"https://site3.com"}}
]'
```
