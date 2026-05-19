# DK Browser — Roadmap v3

> **Status**: v0.3.0 complete (50+ tools, @dk slash commands, Antigravity RPC bridge) | v1.0 planning

---

## ✅ v1.0 — Đã hoàn thành (50 tools)

| Category | Tools |
|---|---|
| Profile | `profile_create`, `profile_launch`, `profile_list`, `profile_stop` |
| Navigation | `browser_navigate`, `ext_navigate`, `browser_page_info`, `ext_page_info`, `ext_new_tab`, `browser_reload`, `browser_back`, `browser_forward` |
| Click | `browser_click`, `ext_click`, `ext_cursor_click` |
| Type | `browser_type`, `ext_type`, `ext_type_native`, `ext_press_enter`, `browser_key_press` |
| Scroll | `browser_scroll`, `ext_scroll`, `browser_scroll_to_element` |
| Extract | `browser_extract`, `ext_extract` |
| JS | `browser_evaluate` |
| Screenshot | `browser_screenshot`, `ext_screenshot` |
| Wait/Load | `ext_wait_for_load`, `browser_wait_for_element`, `browser_delay` |
| Find Element | `ext_find_element` |
| Parallel | `browser_run_parallel` |
| Tab | `browser_close_tab` |
| Cookies | `browser_get_cookies`, `browser_set_cookies` |
| Drag/Drop | `browser_drag` |
| Upload | `browser_file_upload` |
| Dropdown | `browser_select_dropdown` |
| Frame | `browser_switch_to_frame`, `browser_switch_to_main` |
| Dialog | `browser_accept_alert`, `browser_dismiss_alert` |
| Variables | `browser_set_variable`, `browser_get_variable` |
| Recipe/Macro | `ext_recipe_save/run/list/get/delete/export/import` |
| Visual | `ext_cursor_move/click/hide/highlight` |

---

# � v2.0 — Upgrade Plan

## 1. 🌐 Multi-Browser Support

> Kiến trúc `BrowserAdapter` để hỗ trợ nhiều trình duyệt qua cùng một interface.

### Kiến trúc đề xuất

```
BrowserAdapter (interface)
├── ChromiumAdapter    → Chrome, Edge, Brave, Opera, Vivaldi
├── FirefoxAdapter     → Firefox (CDP via --remote-debugging-port hoặc Marionette)
└── WebKitAdapter      → Safari (tương lai, cần automation mode)
```

### Phase 1: Chromium-based (dễ nhất — chung CDP protocol)

| Browser | CDP Port | User Data Dir Pattern | Priority |
|---|---|---|---|
| **Chrome** | 9222+ | `~/.dk-browser-profiles/{id}` | ✅ Done |
| **Edge** | 9222+ | `~/.dk-browser-profiles/edge-{id}` | 🔴 P1 |
| **Brave** | 9222+ | `~/.dk-browser-profiles/brave-{id}` | 🔴 P1 |
| **Opera** | 9222+ | `~/.dk-browser-profiles/opera-{id}` | 🟡 P2 |
| **Vivaldi** | 9222+ | `~/.dk-browser-profiles/vivaldi-{id}` | 🟡 P2 |

### Phase 2: Firefox (Marionette protocol)

- Firefox hỗ trợ `--remote-debugging-port` từ v87+ nhưng limited
- Giải pháp: tích hợp `geckodriver` hoặc dùng Firefox CDP subset
- Hoặc dùng Playwright Firefox built-in

### Implementation tasks

- [ ] Tạo `BrowserAdapter` abstract class
- [ ] Detect browser path auto (`which google-chrome`, `which msedge`, ...)
- [ ] `profile_create` thêm param `browser: "chrome" | "edge" | "brave" | "firefox"`
- [ ] Registry lưu browser type cho mỗi profile
- [ ] Test cross-browser compatibility

---

## 2. ⚡ Slash Commands System

> Ra lệnh nhanh không cần gọi tool dài dòng. Gõ `@dk` để bắt đầu (prefix phân biệt với hệ thống, hoạt động trên mọi IDE).

### Command Reference

#### 🏠 Profile & Browser

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/browser {profile}` | `/browser shopee` | Mở/switch sang profile |
| `/browser {profile} {url}` | `/browser fb https://fb.com` | Mở profile + navigate |
| `/new {profile}` | `/new twitter` | Tạo + launch profile mới |
| `/stop [{profile}]` | `/stop shopee` | Dừng profile (bỏ trống = dừng tất cả) |
| `/stop all` | `/stop all` | Dừng tất cả profile đang chạy |
| `/profiles` | `/profiles` | Liệt kê tất cả profile + status |
| `/switch {profile}` | `/switch shopee` | Focus window của profile |

#### 📋 Tab Management

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/tabs [{profile}]` | `/tabs` | Liệt kê tabs (mặc định: profile hiện tại) |
| `/close tab` | `/close tab` | Đóng tab hiện tại |
| `/close other` | `/close other` | Đóng tất cả tab khác, giữ tab hiện tại |
| `/reopen` | `/reopen` | Mở lại tab vừa đóng |

#### 🧭 Navigation

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/go {url}` | `/go https://bing.com` | Navigate đến URL |
| `/back` | `/back` | Quay lại trang trước |
| `/forward` | `/forward` | Tiến tới trang sau |
| `/reload` | `/reload` | Reload trang |
| `/reload hard` | `/reload hard` | Hard reload (bỏ cache) |

#### 🖱️ Interaction

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/click {selector}` | `/click button.login` | Click element |
| `/click text {text}` | `/click text Đăng nhập` | Click element theo text |
| `/type {text}` | `/type hello@email.com` | Gõ text vào element đang focus |
| `/type {selector} {text}` | `/type input#email a@b.com` | Gõ text vào selector cụ thể |
| `/enter` | `/enter` | Nhấn Enter |
| `/press {key}` | `/press Escape` | Nhấn phím bất kỳ |
| `/hover {selector}` | `/hover a.menu` | Hover chuột lên element |
| `/scroll {px}` | `/scroll 500` | Scroll xuống N px |
| `/scroll to {selector}` | `/scroll to footer` | Scroll đến element |
| `/scroll top` | `/scroll top` | Scroll lên đầu trang |
| `/scroll bottom` | `/scroll bottom` | Scroll xuống cuối trang |

#### 📸 Capture & Extract

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/shot` | `/shot` | Chụp màn hình profile hiện tại |
| `/shot all` | `/shot all` | Chụp tất cả profile |
| `/shot full` | `/shot full` | Chụp full page |
| `/extract` | `/extract` | Trích xuất toàn bộ text |
| `/extract {selector}` | `/extract h1` | Trích xuất text từ selector |
| `/extract attr {sel} {attr}` | `/extract attr a href` | Trích xuất attribute |
| `/extract all {selector}` | `/extract all a.title` | Trích xuất tất cả matches → list |
| `/html` | `/html` | Lấy HTML của trang |
| `/url` | `/url` | Lấy URL hiện tại |
| `/title` | `/title` | Lấy title trang |

#### 📦 Recipe & Task

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/task {recipe}` | `/task shopee-search` | Chạy recipe |
| `/task {recipe} --vars {...}` | `/task search --vars keyword=áo` | Chạy recipe với biến |
| `/recipes` | `/recipes` | Liệt kê tất cả recipes |
| `/recipe {name}` | `/recipe shopee-search` | Xem chi tiết recipe |
| `/save {name}` | `/save dang-ky-bing` | Lưu workflow hiện tại thành recipe |
| `/save {name} --desc "..."` | `/save login --desc "Đăng nhập FB"` | Lưu kèm mô tả |
| `/delete recipe {name}` | `/delete recipe old-task` | Xóa recipe |
| `/export {name}` | `/export shopee-search` | Xuất recipe ra file |
| `/import {path}` | `/import ~/recipe.json` | Import recipe từ file |

#### ⏱️ Timing & Control

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/wait {ms}` | `/wait 2000` | Delay N milliseconds |
| `/wait {selector}` | `/wait button.submit` | Chờ element xuất hiện (timeout 10s) |
| `/wait {selector} {ms}` | `/wait .result 30000` | Chờ element với timeout tùy chỉnh |
| `/delay {s}` | `/delay 3` | Delay N giây (alias ngắn) |

#### 🍪 Data & State

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/cookies` | `/cookies` | Lấy tất cả cookies |
| `/cookies set {json}` | `/cookies set {"key":"val"}` | Set cookies |
| `/cookies clear` | `/cookies clear` | Xóa tất cả cookies |
| `/local get {key}` | `/local get token` | Đọc localStorage |
| `/local set {key} {val}` | `/local set token abc` | Ghi localStorage |
| `/var {key} {val}` | `/var email test@x.com` | Lưu biến session |
| `/var {key}` | `/var email` | Đọc biến session |
| `/vars` | `/vars` | Liệt kê tất cả biến |

#### 🔧 Utility

| Command | Ví dụ | Mô tả |
|---|---|---|
| `/help` | `/help` | Hiển thị tất cả lệnh |
| `/help {command}` | `/help click` | Hướng dẫn chi tiết 1 lệnh |
| `/help examples` | `/help examples` | Ví dụ workflow thực tế |
| `/status` | `/status` | Trạng thái hệ thống (bridge, profiles, memory) |
| `/retry` | `/retry` | Thử lại bước lỗi cuối cùng |
| `/retry {n}` | `/retry 3` | Thử lại N lần |
| `/undo` | `/undo` | Hoàn tác hành động cuối |
| `/history` | `/history` | Xem lịch sử 10 lệnh gần nhất |
| `/history {n}` | `/history 50` | Xem N lệnh gần nhất |
| `/clear` | `/clear` | Reset session (xóa vars, history) |
| `/eval {js}` | `/eval document.title` | Chạy JavaScript |
| `/alert accept` | `/alert accept` | Accept alert/dialog |
| `/alert dismiss` | `/alert dismiss` | Dismiss alert/dialog |

---

### `/help` System Design

```
/help
  → Hiển thị menu phân loại:
    🏠 Profile    📋 Tab    🧭 Navigate    🖱️ Interact
    📸 Capture    📦 Task    ⏱️ Timing      🍪 Data
    🔧 Utility

/help click
  → /click {selector}       — Click element bằng CSS selector
  → /click text {text}      — Click element chứa text
  → Ví dụ:
      /click button.login
      /click text Đăng ký
      /click a[href='/signup']

/help examples
  → Hiển thị workflow mẫu:
      1. Đăng ký tài khoản:
         /browser new acc
         /go https://signup.example.com
         /type input#email user@mail.com
         /click button[type=submit]
         /wait .success
         /save dang-ky

      2. Scrape danh sách:
         /go https://example.com/products
         /scroll bottom
         /extract all .product-title
```

---

### 🧠 Gợi ý mở rộng

| Ý tưởng | Mô tả |
|---|---|
| **Voice command** | `/say "mở shopee tìm áo thun"` → AI parse → thực thi |
| **Natural language** | `/do đăng ký tài khoản bing với email a@gmail.com` |
| **Command chaining** | `/go url | wait 2s | click .btn | extract .result` |
| **Pipe output** | `/extract all a.title | save titles.json` |
| **Conditional** | `/if .error exists | /retry | /else | /continue` |
| **Alias system** | Người dùng tự định nghĩa: `/dk` = `/task dang-ky` |
| **Schedule** | `/at 9:00 /task morning-report` |
| **Repeat** | `/every 5m /shot` — chụp màn hình mỗi 5 phút |
| **Template** | `/scaffold login` → tạo recipe login mẫu |
| **Interactive mode** | `/wizard` → hỏi từng bước, user confirm rồi chạy |
| **Macro record** | `/record` → bắt đầu ghi, `/stop record` → lưu recipe |
| **Share** | `/share recipe {name}` → tạo link share (qua Supabase) |

### Implementation

- [ ] Tạo `SlashCommandParser` parse cú pháp `/cmd args --flags`
- [ ] Map slash commands → MCP tool calls
- [ ] `/help` system với phân loại + ví dụ
- [ ] Auto-complete suggestions trong Windsurf
- [ ] Alias ngắn: `/b` = `/browser`, `/t` = `/task`, `/s` = `/shot`
- [ ] Command history với arrow up/down
- [ ] Validation + error message thân thiện

---

## 3. 💾 Auto-Save Workflow & Error Recovery

> Tự động lưu toàn bộ hành trình, khi lỗi có thể resume từ điểm dừng.

### Cơ chế

```
Mọi tool call → ghi vào ExecutionLog
ExecutionLog = {
  sessionId: string,
  steps: [{ tool, params, result, timestamp, status }],
  errors: [{ step, error, stack }],
  profileState: { url, cookies, variables }
}
```

### Tính năng

- **Auto-save**: Mỗi tool call tự động append vào log
- **Crash recovery**: Khi MCP server restart, tự động load log dở dang
- **Resume**: `/retry` hoặc `browser_resume` tiếp tục từ bước lỗi
- **Checkpoint**: Lưu snapshot (cookies, localStorage, URL) trước risky operations
- **Rollback**: Quay lại checkpoint nếu thất bại

### Implementation

- [ ] Tạo `ExecutionLogger` class (append-only JSONL file)
- [ ] Wrap all tool handlers với logging middleware
- [ ] `browser_resume` — đọc log, tái tạo state, chạy tiếp
- [ ] `browser_checkpoint` / `browser_rollback`
- [ ] Tự động tạo recipe từ execution log thành công

---

## 4. 🧠 Self-Healing AI

> Tự động phát hiện và sửa lỗi khi automation gặp vấn đề.

### Chiến lược

| Vấn đề | Giải pháp tự động |
|---|---|
| Element not found | Thử selector khác (aria-label, text, data-testid) |
| Timeout | Tăng timeout, thử wait strategy khác |
| Navigation fail | Retry với `?cachebuster={rand}`, clear cache |
| CAPTCHA | Dừng & yêu cầu user, hoặc tích hợp 2captcha |
| Popup/Modal | Tự detect & dismiss |
| Rate limit | Backoff exponential, switch IP/proxy |
| Form validation | Đọc error message, thử format khác |
| Custom dropdown | Fallback: click → type → Enter (đã học được!) |

### Implementation

- [ ] `SelfHealer` class nhận error + context → đề xuất fix
- [ ] Selector fallback chain: `[data-testid]` → `[aria-label]` → `[name]` → `[id]` → class
- [ ] Auto-retry với exponential backoff
- [ ] Ghi nhận successful workaround → áp dụng cho lần sau
- [ ] Tích hợp với ExecutionLog để học từ lịch sử

---

## 6. 🎛️ Multi-Profile Orchestration

> Điều khiển nhiều profile browser cùng lúc, phân luồng, đồng bộ.

### Hiện trạng

- `profile_create/launch/stop` — quản lý từng profile đơn lẻ
- `browser_run_parallel` — chạy song song action trên nhiều profile
- **Thiếu**: dashboard tổng quan, health check, auto-restart, load balancing

### Cần bổ sung

| Tính năng | Mô tả |
|---|---|
| **Profile Dashboard** | Xem tất cả profile: status, port, URL hiện tại, memory usage |
| **Profile Health Check** | Tự động ping CDP, restart nếu crash |
| **Profile Pool** | Pre-warm N profile sẵn sàng, assign task vào profile rảnh |
| **Profile Affinity** | Gán domain cố định cho profile (tránh rate limit) |
| **Cross-profile Sync** | Share cookies, localStorage giữa các profile |
| **Profile Clone** | Nhân bản profile (copy user data dir) |
| **Profile Snapshot** | Lưu/khôi phục toàn bộ state của profile |
| **Batch Operations** | `/stop all`, `/screenshot all`, `/navigate all {url}` |

### Implementation

- [ ] `ProfilePool` class — quản lý pool N profile, FIFO queue
- [ ] `profile_health` tool — kiểm tra CDP + memory
- [ ] `profile_clone` — copy user data dir → profile mới
- [ ] `profile_snapshot` / `profile_restore` — backup/restore state
- [ ] `browser_broadcast` — gửi 1 action đến tất cả profile đang chạy
- [ ] Auto-restart policy: restart nếu CDP disconnect > 3 lần/5phút

### Priority

- 🔴 P0: `profile_health`, `browser_broadcast`, auto-restart
- 🟡 P1: `ProfilePool`, `profile_clone`
- 🟢 P2: `profile_snapshot`, cross-profile sync

---

## 5. 🔬 Market Research — Tính năng từ đối thủ

### GPM Automate (gpmautomate.com)

| Tính năng | Status |
|---|---|
| Multi-profile management | ✅ Có |
| Visual cursor animation | ✅ Có |
| Recipe/macro system | ✅ Có |
| **Schedule automation** | ❌ Thiếu — cron-based task scheduling |
| **Email notification on complete/fail** | ❌ Thiếu |
| **Cloud sync recipes** | ❌ Thiếu |
| **Team sharing** | ❌ Thiếu |

### BrowserFlow (browserflow.app)

| Tính năng | Status |
|---|---|
| **Visual workflow builder** | ❌ Thiếu — drag & drop UI |
| **Data extraction to CSV/Sheets** | ❌ Thiếu |
| **Loop/condition trong workflow** | ❌ Thiếu — if/else, while |
| **AI prompt injection** | ❌ Thiếu — gọi LLM trong workflow |

### Axiom.ai

| Tính năng | Status |
|---|---|
| **No-code bot builder** | ❌ Thiếu |
| **Pre-built templates** | ❌ Thiếu — thư viện recipe mẫu |
| **Data entry from spreadsheet** | ❌ Thiếu |

### Playwright MCP

| Tính năng | Status |
|---|---|
| **Cross-browser (Chromium+Firefox+WebKit)** | ❌ Thiếu |
| **Network interception** | ❌ Thiếu — mock API, block resources |
| **Mobile emulation** | ❌ Thiếu |
| **Trace viewer** | ❌ Thiếu |

---

## 📋 v2.0 Priority Matrix

### 🔴 P0 — Cốt lõi ✅ DONE

- [x] **Multi-browser**: Edge + Brave adapter
- [x] **Auto-save execution log**: Mọi tool call được ghi lại
- [x] **Slash commands**: `@dk` prefix (44 commands) — không xựng đột với Windsurf/Cursor/VSCode
- [x] **Self-healing v1**: Auto-retry + selector fallback
- [x] **Multi-profile orchestration**: `profile_health`, `browser_broadcast`, auto-restart
- [x] **Rename cascade → DK**: Toàn bộ storage keys, event names, extension name
- [x] **Antigravity RPC bridge**: `data-dk-tab-id`, postMessage ↔ runtime, screen recording

### 🟡 P1 — Nâng cao ✅ DONE

- [x] **Firefox adapter** (Marionette hoặc Playwright)
- [x] **Error recovery**: Checkpoint + resume
- [x] **Loop/condition trong recipe**: `if`, `while`, `forEach`
- [x] **Data extraction pipeline**: Extract → transform → CSV/JSON/JSONL
- [x] **Schedule automation**: Cron-based task runner

### 🟢 P2 — Mở rộng ✅ DONE

- [x] **Network interception**: Mock API, block ads/trackers
- [x] **Mobile emulation**: iPhone/Android viewport (7 presets)
- [x] **Cloud sync recipes**: Share qua Supabase
- [x] **Pre-built templates**: Thư viện recipe mẫu (signup, login, scrape, form, utility)
- [x] **Email notification**: Báo cáo kết quả qua email

### 🔵 P3 — Tương lai

- [ ] **Visual workflow builder**: Drag & drop UI
- [ ] **AI prompt injection**: Gọi LLM giữa workflow
- [ ] **Team sharing**: Multi-user collaboration
- [ ] **Safari/WebKit adapter**: `xcrun safari-web-extension-converter`
- [ ] **OpenCV image search**: Click by screenshot matching
- [ ] **Screen recording pipeline**: startScreenRecording → upload → AI phân tích video
- [ ] **RPC page API**: Trang web gọi `window.postMessage({action:"rpcCall",...})` → DK extension → MCP server
- [ ] **Chrome Web Store publish**: Đóng gói DK Browser extension lên store
