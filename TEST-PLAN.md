# DK Browser — Test Plan v0.4.0

> **Ưu tiên**: P0 = chặn release | P1 = quan trọng | P2 = nice-to-have  
> **Trạng thái**: ⬜ chưa test | ✅ pass | ❌ fail | ⚠️ partial

---

## 0. Chuẩn bị

- [ ] Build MCP server: `cd mcp-server && npm run build`
- [ ] Load extension vào Chrome: `chrome://extensions` → Load unpacked → `/extension/`
- [ ] Restart Windsurf / reload MCP
- [ ] Xác nhận extension icon xuất hiện trên toolbar

---

## 1. Extension Bridge — Kết nối cơ bản [P0]

| # | Test | Tool/Action | Expected |
|---|------|-------------|----------|
| 1.1 | Extension connected | `ext_status` | `connected: true` | ✅ |
| 1.2 | List tabs | `ext_tabs_list` | Trả về danh sách tab đang mở | ✅ |
| 1.3 | Get current URL | `ext_get_url` tabId=... | URL của tab | ✅ |
| 1.4 | Page info | `ext_page_info` tabId=... | title + url + readyState | ✅ |

**Điều kiện pass**: Tất cả 4 test pass trước khi test các nhóm khác.

---

## 2. Profile & Browser CDP [P0]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 2.1 | Tạo profile | `profile_create` id="test" name="Test" browser="chrome" | Profile được tạo | ✅ |
| 2.2 | Mở Chrome | `profile_launch` profileId="test" | Chrome mở, port CDP hoạt động | ✅ |
| 2.3 | List profiles | `profile_list` | Thấy profile "test" với status | ✅ |
| 2.4 | Navigate | `browser_navigate` url="https://example.com" profileId="test" | Trang load | ✅ |
| 2.5 | Screenshot CDP | `browser_screenshot` profileId="test" | Trả về base64 PNG | ✅ |
| 2.6 | Click | `browser_click` selector="a" profileId="test" | Element được click | ✅ |
| 2.7 | Type | `browser_type` selector="input" text="hello" profileId="test" | Text được nhập | ⬜ |
| 2.8 | Evaluate JS | `browser_evaluate` expression="document.title" profileId="test" | Trả về title | ✅ |
| 2.9 | Stop profile | `profile_stop` profileId="test" | Chrome đóng | ✅ |

---

## 3. Extension Bridge — Navigation & Interaction [P0]

| # | Test | Tool | Expected |
|---|------|------|----------|
| 3.1 | Navigate tab | `ext_navigate` tabId=... url="https://google.com" | Tab điều hướng | ✅ |
| 3.2 | Click element | `ext_click` selector="button" tabId=... | Click thành công | ✅ |
| 3.3 | Type native | `ext_type_native` selector="textarea" text="test" | Nhập được | ✅ |
| 3.4 | Press Enter | `ext_press_enter` tabId=... | Form submit | ⬜ |
| 3.5 | Wait element | `ext_wait_element` selector="h2.title" tabId=... | Element xuất hiện | ✅ |
| 3.6 | Get text | `ext_get_text` selector="h2.title" tabId=... | Nội dung text | ✅ |
| 3.7 | Get attribute | `ext_get_attribute` selector="a" attribute="href" tabId=... | Giá trị href | ✅ |
| 3.8 | Count elements | `ext_count_element` selector="button" tabId=... | Số đếm chính xác | ✅ |

---

## 4. Scroll [P1]

| # | Test | Tool | Expected |
|---|------|------|----------|
| 4.1 | Scroll down | `ext_scroll` deltaY=500 tabId=... | Trang cuộn | ✅ |
| 4.2 | Scroll to bottom | `ext_scroll_to_bottom` tabId=... | Xuống cuối trang | ✅ |
| 4.3 | Scroll to top | `ext_scroll_to_top` tabId=... | Lên đầu trang | ✅ |
| 4.4 | Scroll to element | `ext_scroll_to_element` selector="footer" tabId=... | Element vào viewport | ✅ |
| 4.5 | Random scroll | `ext_random_scroll` times=3 tabId=... | Cuộn ngẫu nhiên như người dùng | ✅ |

---

## 5. Mouse / Drag / File Upload [P1]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 5.1 | Cursor move | `ext_cursor_move` x=400 y=300 tabId=... | Cursor animation di chuyển | ✅ |
| 5.2 | Cursor click | `ext_cursor_click` x=400 y=300 tabId=... | Click + ripple animation | ✅ |
| 5.3 | Mouse hold | `ext_mouse_hold` x=200 y=200 holdMs=2000 tabId=... | Giữ chuột 2 giây |
| 5.4 | Drag | `ext_drag` fromX=100 fromY=100 toX=400 toY=400 tabId=... | Kéo từ A đến B |
| 5.5 | File upload | Tạo trang có `<input type="file">`, gọi `ext_file_upload` | File được chọn |

---

## 6. Cookie, Alert, Frame [P1]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 6.1 | Get cookies | `ext_get_cookies` tabId=... | Array cookies | ✅ |
| 6.2 | Set cookies | `ext_set_cookies` cookies=[...] tabId=... | Cookie được set | ✅ |
| 6.3 | Clear cookies | `ext_clear_cookies` tabId=... | Cookies bị xóa | ✅ |
| 6.4 | Detect alert | `ext_evaluate` setTimeout alert + `ext_detect_alert` | Phát hiện alert | ⚠️ Chrome block khi tab không focused |
| 6.5 | Accept alert | Manual: trang có alert, gọi `ext_accept_alert` | Alert bị đóng | ⬜ manual |
| 6.6 | Cancel alert | Manual: trang có confirm, gọi `ext_cancel_alert` | Cancel | ⬜ manual |
| 6.7 | Switch to frame | `ext_switch_to_frame` selector="iframe" tabId=... | Trả về frame src |
| 6.8 | In-frame eval | `ext_in_frame_eval` action="text" selector="h1" tabId=... | Lấy text trong iframe |

---

## 7. 🆕 Console Capture [P0 — tính năng mới]

> **Lưu ý**: Phải gọi `inject` trước, sau đó mới có data để đọc.

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 7.1 | Inject capture | `ext_inject_console_capture` tabId=... | "Console capture injected" | ✅ |
| 7.2 | Tạo log | Dùng `ext_evaluate` gọi console.log | — | ✅ |
| 7.3 | Read logs | `ext_get_console_logs` tabId=... | Thấy `[LOG] ... — hello dk` | ✅ |
| 7.4 | JS error | `ext_evaluate` → undefinedVar.x | — | ✅ |
| 7.5 | Get errors only | `ext_get_page_errors` tabId=... | Chỉ thấy error-level | ✅ |
| 7.6 | Clear logs | `ext_clear_console_logs` tabId=... | "Console log buffer cleared" | ✅ |
| 7.7 | Verify cleared | `ext_get_console_logs` tabId=... | "(no logs captured)" | ✅ |
| 7.8 | clear flag | `ext_get_console_logs` tabId=... clear=true | Đọc xong tự clear | ⬜ |

---

## 8. 🆕 Network Capture [P0 — tính năng mới]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 8.1 | Inject capture | `ext_inject_network_capture` tabId=... | "Network capture injected" | ✅ |
| 8.2 | Trigger request | Click Execute trên httpbin Swagger | — | ✅ |
| 8.3 | Read all logs | `ext_get_network_logs` tabId=... | Danh sách requests với URL, method, status, duration | ✅ |
| 8.4 | Filter by URL | `ext_get_network_logs` filterUrl="httpbin" tabId=... | Chỉ requests chứa "httpbin" | ✅ |
| 8.5 | Filter by status | `ext_get_network_logs` filterStatus=200 tabId=... | Chỉ HTTP 200 | ✅ |
| 8.6 | Clear on read | `ext_get_network_logs` clear=true tabId=... | Sau khi đọc, buffer rỗng | ✅ |
| 8.7 | Failed requests | Vào trang có request 404/500 | Log hiển thị ERROR | ⬜ |

---

## 9. 🆕 DOM Snapshot [P0 — tính năng mới]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 9.1 | Basic snapshot | `ext_get_dom_snapshot` tabId=... | Page title, URL, list elements | ✅ |
| 9.2 | Có role đúng | Kiểm tra output: links có `[link]`, buttons có `[button]` | Role chính xác | ✅ |
| 9.3 | Có label | Input có `aria-label` → xuất hiện trong output | Label hiển thị | ✅ |
| 9.4 | Có value | Input đã điền → hiển thị value hiện tại | Value đúng | ✅ |
| 9.5 | maxElements | `ext_get_dom_snapshot` maxElements=10 tabId=... | Chỉ trả về ≤ 10 elements | ✅ |
| 9.6 | Token efficiency | So sánh output với `browser_extract` full HTML | DOM snapshot << HTML size | ⬜ |
| 9.7 | Headings có level | h1/h2/h3 xuất hiện với `(h1)`, `(h2)` | Level đúng | ✅ |

---

## 10. 🆕 Lighthouse Audit [P1 — tính năng mới]

> **Yêu cầu**: Chrome phải được cài trên máy (`/Applications/Google Chrome.app`).

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 10.1 | Full audit | `lighthouse_audit` url="https://example.com" | Điểm 4 category + issues | ✅ |
| 10.2 | Performance only | `lighthouse_audit` url="..." categories=["performance"] | Chỉ có perf metrics | ✅ |
| 10.3 | SEO + Accessibility | `lighthouse_audit` url="..." categories=["seo","accessibility"] | 2 category | ✅ |
| 10.4 | Localhost | `lighthouse_audit` url="http://localhost:3000" | Audit được localhost | ⬜ |
| 10.5 | Bad URL | `lighthouse_audit` url="http://localhost:9999" | Error message rõ ràng | ✅ fixed |
| 10.6 | With debuggingPort | Mở Chrome profile, lấy port, gọi với `debuggingPort=...` | Reuse browser | ⬜ |
| 10.7 | Timeout | `lighthouse_audit` url="..." timeout=5000 | Báo timeout sau 5s | ⬜ |
| 10.8 | Output format | Kiểm tra output | Có ✅/⚠️/❌ scores, Issues list | ✅ |

---

## 11. 🆕 SSE Transport [P0 — tính năng mới]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 11.1 | Start SSE server | `DK_HTTP_PORT=8808 node mcp-server/dist/index.js` | Log: "SSE listening on :8808" | ✅ |
| 11.2 | Health endpoint | `curl http://localhost:8808/health` | JSON với name, version, bridge status | ✅ |
| 11.3 | SSE connect | `curl -N http://localhost:8808/sse` | Server-sent events stream mở + sessionId | ✅ |
| 11.4 | List tools via SSE | Dùng MCP Inspector kết nối `http://localhost:8808/sse` | Thấy toàn bộ tools | ⬜ |
| 11.5 | Call tool via SSE | Gọi `ext_status` qua SSE | Kết quả giống stdio | ⬜ |
| 11.6 | Multiple clients | Mở 2 SSE connections cùng lúc | Cả 2 hoạt động độc lập | ⬜ |
| 11.7 | Stdio fallback | Chạy không có `DK_HTTP_PORT` | Dùng stdio | ⬜ |

**Test nhanh SSE:**
```bash
# Terminal 1
DK_HTTP_PORT=8808 node mcp-server/dist/index.js

# Terminal 2
curl http://localhost:8808/health | jq

# Terminal 3 — dùng MCP Inspector
npx @modelcontextprotocol/inspector http://localhost:8808/sse
```

---

## 12. Recipe System [P1]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 12.1 | Save recipe | `ext_recipe_save` name="test-flow" steps=[...] | Recipe được lưu | ✅ |
| 12.2 | List recipes | `ext_recipe_list` | Thấy "test-flow" | ✅ |
| 12.3 | Run recipe | `ext_recipe_run` name="test-flow" | Replay các bước | ✅ |
| 12.4 | Get recipe | `ext_recipe_get` name="test-flow" | Xem chi tiết steps | ✅ |
| 12.5 | Export | `ext_recipe_export` name="test-flow" filePath="/tmp/flow.json" | File được tạo | ✅ |
| 12.6 | Import | `ext_recipe_import` filePath="/tmp/flow.json" | Recipe được import | ✅ |
| 12.7 | Delete | `ext_recipe_delete` name="test-flow" | Recipe bị xóa | ✅ |

---

## 13. AntiDetect & Fingerprint [P2]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 13.1 | Apply fingerprint | `fingerprint_apply` profileId="test" | Fingerprint được set |
| 13.2 | Check fingerprint | `fingerprint_info` profileId="test" | Xem canvas/WebGL/audio values |
| 13.3 | Reset fingerprint | `fingerprint_reset` profileId="test" | Fingerprint mới được gen |
| 13.4 | Verify canvas | Vào trang test fingerprint | Canvas hash khác Chrome gốc |

---

## 14. Network Block/Mock [P2]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 14.1 | Block ads | `network_block` pattern="ads.google.com" | Requests bị block |
| 14.2 | Mock API | `network_mock` pattern="/api/user" body='{"name":"test"}' | Trả về mock data |
| 14.3 | List rules | `network_list` | Thấy rules đang active |
| 14.4 | Unblock | `network_unblock` pattern="ads.google.com" | Rule bị xóa |

---

## 15. Flow Executor [P1]

| # | Test | Steps | Expected |
|---|------|-------|----------|
| 15.1 | Run flow | `browser_flow` với steps=[navigate, click, extract] profileId=... | Tất cả steps chạy theo thứ tự |
| 15.2 | Optional step | Step có `optional=true` fail → flow tiếp tục | Không dừng |
| 15.3 | Screenshot step | Step có `screenshot=true` | Ảnh đính kèm trong output |
| 15.4 | Skip step | Step có `skip=true` | Bỏ qua bước đó |

---

## Thứ tự test đề xuất

```
1 → 7 → 8 → 9 → 2 → 3 → 11 → 10 → 4 → 5 → 6 → 12 → 15 → 13 → 14
```

*(Bridge cơ bản → Tính năng mới → CDP → SSE → Lighthouse → Nâng cao)*

---

## Bugs cần ghi lại

| # | Nhóm | Mô tả bug | Severity | Status |
|---|------|-----------|----------|--------|
| B1 | 7,8,9 | `world: "MAIN"` thiếu trong tất cả capture handlers | P0 | ✅ Fixed |
| B2 | eval | `scripting.evaluate` hardcode `document.readyState` không dùng expression | P0 | ✅ Fixed |
| B3 | Lighthouse | Binary path sai (`../../` thay vì `../`) | P0 | ✅ Fixed |
| B4 | Lighthouse | Error message hiển thị raw LH output | P1 | ✅ Fixed |
| B5 | Recipe | `tabs.navigate` không tồn tại, phải dùng `tabs.update` | P1 | ⚠️ doc issue |
| B6 | Alert | Chrome block alert() khi tab không focused | P2 | ⚠️ by-design |

---

## Checklist trước release

- [ ] Tất cả P0 tests pass
- [ ] Tất cả P1 tests pass hoặc có workaround
- [ ] `npm run build` không có TypeScript error
- [ ] Extension load không có console error trong `chrome://extensions`
- [ ] README phản ánh đúng tính năng
- [ ] Version bump trong `package.json` + `manifest.json`
