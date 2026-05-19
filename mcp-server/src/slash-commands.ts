export interface ParsedCommand {
  command: string;
  args: string[];
  flags: Record<string, string>;
}

export interface CommandHelp {
  command: string;
  syntax: string;
  description: string;
  examples: string[];
  category: string;
}

const COMMANDS: CommandHelp[] = [
  // ─── Profile ────────────────────────────────────────────────────────
  { command: "create", syntax: "@dk create {id} {name} [--browser ...] [--port ...]", description: "Tạo profile mới với browser + port tùy chọn", examples: ["@dk create work \"Công Việc\"", "@dk create bot1 Bot --browser edge --port 9230"], category: "Profile" },
  { command: "launch", syntax: "@dk launch {profile}", description: "Khởi động browser cho profile", examples: ["@dk launch work"], category: "Profile" },
  { command: "stop", syntax: "@dk stop [{profile}|all]", description: "Dừng profile", examples: ["@dk stop work", "@dk stop all"], category: "Profile" },
  { command: "profiles", syntax: "@dk profiles", description: "Liệt kê tất cả profile + status + port", examples: ["@dk profiles"], category: "Profile" },
  { command: "browsers", syntax: "@dk browsers", description: "Liệt kê browser đã cài + hỗ trợ", examples: ["@dk browsers"], category: "Profile" },

  // ─── Navigate ───────────────────────────────────────────────────────
  { command: "go", syntax: "@dk go {url}", description: "Navigate đến URL", examples: ["@dk go https://bing.com"], category: "Navigate" },
  { command: "back", syntax: "@dk back", description: "Quay lại trang trước", examples: ["@dk back"], category: "Navigate" },
  { command: "forward", syntax: "@dk forward", description: "Tiến tới trang sau", examples: ["@dk forward"], category: "Navigate" },
  { command: "reload", syntax: "@dk reload [hard]", description: "Reload trang", examples: ["@dk reload", "@dk reload hard"], category: "Navigate" },
  { command: "tabs", syntax: "@dk tabs [{profile}]", description: "Liệt kê tabs", examples: ["@dk tabs", "@dk tabs work"], category: "Navigate" },
  { command: "close", syntax: "@dk close", description: "Đóng tab hiện tại", examples: ["@dk close"], category: "Navigate" },

  // ─── Interact ───────────────────────────────────────────────────────
  { command: "click", syntax: "@dk click {selector}|text {text}", description: "Click element hoặc text", examples: ["@dk click button.login", "@dk click text Đăng nhập"], category: "Interact" },
  { command: "type", syntax: "@dk type [{selector}] {text}", description: "Gõ text vào input", examples: ["@dk type hello@email.com", "@dk type input#email a@b.com"], category: "Interact" },
  { command: "enter", syntax: "@dk enter", description: "Nhấn Enter", examples: ["@dk enter"], category: "Interact" },
  { command: "press", syntax: "@dk press {key}", description: "Nhấn phím bất kỳ", examples: ["@dk press Escape", "@dk press Tab"], category: "Interact" },
  { command: "hover", syntax: "@dk hover {selector}", description: "Hover chuột vào element", examples: ["@dk hover a.menu"], category: "Interact" },
  { command: "scroll", syntax: "@dk scroll {px}|to {sel}|top|bottom", description: "Scroll trang", examples: ["@dk scroll 500", "@dk scroll to footer", "@dk scroll top"], category: "Interact" },
  { command: "drag", syntax: "@dk drag {from} {to}", description: "Kéo-thả element", examples: ["@dk drag .item .dropzone"], category: "Interact" },
  { command: "upload", syntax: "@dk upload {selector} {path}", description: "Upload file", examples: ["@dk upload input[type=file] /path/to/file.pdf"], category: "Interact" },
  { command: "select", syntax: "@dk select {selector} {value|label}", description: "Chọn option trong dropdown", examples: ["@dk select select#country VN"], category: "Interact" },
  { command: "frame", syntax: "@dk frame [{selector}|main]", description: "Switch vào iframe hoặc về main", examples: ["@dk frame iframe#content", "@dk frame main"], category: "Interact" },

  // ─── Capture ────────────────────────────────────────────────────────
  { command: "shot", syntax: "@dk shot [all|full]", description: "Chụp màn hình", examples: ["@dk shot", "@dk shot full"], category: "Capture" },
  { command: "extract", syntax: "@dk extract [{selector}|attr {sel} {attr}|all {sel}]", description: "Trích xuất nội dung", examples: ["@dk extract h1", "@dk extract attr a href"], category: "Capture" },
  { command: "html", syntax: "@dk html", description: "Lấy toàn bộ HTML trang", examples: ["@dk html"], category: "Capture" },
  { command: "url", syntax: "@dk url", description: "Lấy URL hiện tại", examples: ["@dk url"], category: "Capture" },
  { command: "title", syntax: "@dk title", description: "Lấy title trang", examples: ["@dk title"], category: "Capture" },

  // ─── Recipe & Workflow ──────────────────────────────────────────────
  { command: "task", syntax: "@dk task {recipe} [--vars {...}]", description: "Chạy recipe với biến", examples: ["@dk task login-flow", "@dk task scraper --vars '{\"url\":\"https://shop.com\"}'"], category: "Recipe" },
  { command: "recipes", syntax: "@dk recipes", description: "Liệt kê tất cả recipes", examples: ["@dk recipes"], category: "Recipe" },
  { command: "recipe", syntax: "@dk recipe {name}", description: "Xem chi tiết recipe", examples: ["@dk recipe login-flow"], category: "Recipe" },
  { command: "save", syntax: "@dk save {name} [--desc ...]", description: "Lưu workflow thành recipe", examples: ["@dk save dang-ky-bing", "@dk save login --desc \"Đăng nhập tự động\""], category: "Recipe" },
  { command: "delete", syntax: "@dk delete recipe {name}", description: "Xóa recipe", examples: ["@dk delete recipe old-task"], category: "Recipe" },
  { command: "export", syntax: "@dk export {name} [{path}]", description: "Xuất recipe ra file JSON", examples: ["@dk export login-flow", "@dk export scraper ~/scraper.json"], category: "Recipe" },
  { command: "import", syntax: "@dk import {path}", description: "Import recipe từ file JSON", examples: ["@dk import ~/recipe.json"], category: "Recipe" },
  { command: "templates", syntax: "@dk templates", description: "Liệt kê pre-built templates", examples: ["@dk templates"], category: "Recipe" },
  { command: "template", syntax: "@dk template {name} [--save ...]", description: "Dùng template tạo recipe mới", examples: ["@dk template \"Form Filler\"", "@dk template Signup --save my-signup"], category: "Recipe" },
  { command: "builder", syntax: "@dk builder", description: "Mở visual workflow builder", examples: ["@dk builder"], category: "Recipe" },

  // ─── AI ─────────────────────────────────────────────────────────────
  { command: "ai", syntax: "@dk ai {prompt} [--save ...]", description: "Gọi AI prompt với context biến", examples: ["@dk ai \"Tóm tắt: {{pageText}}\" --save summary"], category: "AI" },

  // ─── Timing ─────────────────────────────────────────────────────────
  { command: "wait", syntax: "@dk wait {ms}|{selector} [{ms}]", description: "Delay hoặc chờ element xuất hiện", examples: ["@dk wait 2000", "@dk wait button.submit", "@dk wait .result 30000"], category: "Timing" },
  { command: "delay", syntax: "@dk delay {s}", description: "Delay N giây", examples: ["@dk delay 3", "@dk delay 0.5"], category: "Timing" },

  // ─── Data ───────────────────────────────────────────────────────────
  { command: "cookies", syntax: "@dk cookies [set {json}|clear]", description: "Quản lý cookies", examples: ["@dk cookies", "@dk cookies clear"], category: "Data" },
  { command: "local", syntax: "@dk local {get|set} {key} [{val}]", description: "Đọc/ghi localStorage", examples: ["@dk local get token", "@dk local set token abc123"], category: "Data" },
  { command: "var", syntax: "@dk var {key} [{val}]", description: "Lưu/đọc biến session", examples: ["@dk var email test@x.com", "@dk var email"], category: "Data" },
  { command: "vars", syntax: "@dk vars", description: "Liệt kê tất cả biến session", examples: ["@dk vars"], category: "Data" },
  { command: "pipeline", syntax: "@dk pipeline [{extract|export|clear}]", description: "Data pipeline: trích xuất/xuất/xóa", examples: ["@dk pipeline extract .product", "@dk pipeline export csv", "@dk pipeline clear"], category: "Data" },

  // ─── Network ────────────────────────────────────────────────────────
  { command: "network", syntax: "@dk network {block|mock|list|clear} ...", description: "Network interception", examples: ["@dk network block *analytics*", "@dk network mock /api '{\"ok\":true}'", "@dk network list"], category: "Network" },

  // ─── Device ─────────────────────────────────────────────────────────
  { command: "emulate", syntax: "@dk emulate [{device}|list]", description: "Giả lập thiết bị di động/desktop", examples: ["@dk emulate \"iPhone 15\"", "@dk emulate list"], category: "Device" },

  // ─── Schedule ───────────────────────────────────────────────────────
  { command: "schedule", syntax: "@dk schedule {add|list|remove} ...", description: "Lên lịch chạy recipe (cron)", examples: ["@dk schedule add \"0 8 * * *\" scraper", "@dk schedule list", "@dk schedule remove daily-scrape"], category: "Schedule" },

  // ─── Team ───────────────────────────────────────────────────────────
  { command: "share", syntax: "@dk share {recipe} [--desc ...]", description: "Chia sẻ recipe lên team library", examples: ["@dk share login-flow", "@dk share scraper --desc \"Shopee scraper\""], category: "Team" },
  { command: "team", syntax: "@dk team {list|download} [{id}]", description: "Xem/tải recipe từ team library", examples: ["@dk team list", "@dk team download abc-123"], category: "Team" },

  // ─── Recovery ───────────────────────────────────────────────────────
  { command: "checkpoint", syntax: "@dk checkpoint [{save|restore}] [{label}]", description: "Lưu/khôi phục checkpoint", examples: ["@dk checkpoint save \"trước submit\"", "@dk checkpoint restore"], category: "Recovery" },
  { command: "retry", syntax: "@dk retry [{n}]", description: "Thử lại bước lỗi với self-healing", examples: ["@dk retry", "@dk retry 3"], category: "Recovery" },
  { command: "history", syntax: "@dk history [{n}]", description: "Xem lịch sử thực thi", examples: ["@dk history", "@dk history 50"], category: "Recovery" },

  // ─── Utility ────────────────────────────────────────────────────────
  { command: "help", syntax: "@dk help [{command}|examples|all]", description: "Hiển thị hướng dẫn đầy đủ", examples: ["@dk help", "@dk help click", "@dk help examples", "@dk help all"], category: "Utility" },
  { command: "status", syntax: "@dk status", description: "Trạng thái hệ thống + session", examples: ["@dk status"], category: "Utility" },
  { command: "eval", syntax: "@dk eval {js}", description: "Chạy JavaScript trong trang", examples: ["@dk eval document.title"], category: "Utility" },
  { command: "alert", syntax: "@dk alert {accept|dismiss}", description: "Xử lý alert/popup", examples: ["@dk alert accept", "@dk alert dismiss"], category: "Utility" },
  { command: "search", syntax: "@dk search {selector} [{area}]", description: "Tìm element bằng visual matching", examples: ["@dk search .logo", "@dk search .btn-primary .sidebar"], category: "Utility" },
  { command: "parallel", syntax: "@dk parallel {cmd1} && {cmd2} ...", description: "Chạy nhiều lệnh song song", examples: ["@dk parallel @dk go site1.com && @dk go site2.com"], category: "Utility" },
  { command: "clear", syntax: "@dk clear", description: "Reset session + xóa data pipeline", examples: ["@dk clear"], category: "Utility" },
];

export const DK_PREFIX = "@dk";

export function parseSlashCommand(input: string): ParsedCommand | null {
  const trimmed = input.trim();

  // Accept both "@dk command" and legacy "@dk:command" format
  let body: string;
  if (trimmed.toLowerCase().startsWith("@dk ")) {
    body = trimmed.slice(4);
  } else if (trimmed.toLowerCase().startsWith("@dk:")) {
    body = trimmed.slice(4);
  } else {
    return null;
  }

  const parts = body.trim().split(/\s+/);
  const command = parts[0].toLowerCase();
  const args: string[] = [];
  const flags: Record<string, string> = {};

  let i = 1;
  while (i < parts.length) {
    if (parts[i].startsWith("--")) {
      const key = parts[i].slice(2);
      const val = parts[i + 1] && !parts[i + 1].startsWith("--") ? parts[++i] : "true";
      flags[key] = val;
    } else {
      args.push(parts[i]);
    }
    i++;
  }

  return { command, args, flags };
}

export function getHelp(command?: string): string {
  if (!command) {
    const categories = [...new Set(COMMANDS.map((c) => c.category))];
    let out = "# DK Browser — Slash Commands\n\n";
    out += `> **Prefix:** \`@dk\` — phân biệt rõ với lệnh hệ thống, hoạt động trên mọi IDE\n\n`;
    out += `**${COMMANDS.length} lệnh** — Gõ \`@dk help {lệnh}\` để xem chi tiết + ví dụ.\n`;
    out += "Gõ `@dk help examples` để xem workflow mẫu.\n";
    out += "Gõ `@dk help all` để xem toàn bộ chi tiết.\n\n";
    for (const cat of categories) {
      out += `## ${cat}\n`;
      for (const cmd of COMMANDS.filter((c) => c.category === cat)) {
        out += `- \`${cmd.syntax}\` — ${cmd.description}\n`;
      }
      out += "\n";
    }
    out += "Gõ `@dk help {command}` để xem chi tiết + ví dụ.\n";
    out += "Gõ `@dk help examples` để xem workflow mẫu.\n";
    return out;
  }

  if (command === "all") {
    const categories = [...new Set(COMMANDS.map((c) => c.category))];
    let out = `# DK Browser — Tất Cả Lệnh (${COMMANDS.length} lệnh)\n\n`;
    out += `> **Prefix:** \`@dk\` — dùng trên mọi IDE (Windsurf, Cursor, VS Code)\n\n`;
    for (const cat of categories) {
      out += `## ${cat}\n\n`;
      for (const cmd of COMMANDS.filter((c) => c.category === cat)) {
        out += `### \`@dk ${cmd.command}\`\n`;
        out += `**Cú pháp:** \`${cmd.syntax}\`\n\n`;
        out += `**Mô tả:** ${cmd.description}\n\n`;
        out += `**Ví dụ:**\n${cmd.examples.map((e) => `\`\`\`\n${e}\n\`\`\``).join("\n")}\n\n`;
        out += "---\n\n";
      }
    }
    return out;
  }

  if (command === "examples") {
    return `# DK Browser — Ví Dụ Workflow

## 1. Tạo tài khoản tự động
\`\`\`
@dk create signup "Đăng Ký" --port 9230
@dk launch signup
@dk go https://example.com/signup
@dk type #email user@gmail.com
@dk type #password StrongPass123!
@dk click button[type=submit]
@dk wait .success 15000
@dk shot
@dk save dang-ky-tu-dong
\`\`\`

## 2. Scrape dữ liệu + xuất CSV
\`\`\`
@dk go https://shop.com/products
@dk scroll bottom
@dk pipeline extract .product-item
@dk pipeline export csv
\`\`\`

## 3. Multi-profile song song
\`\`\`
@dk create bot1 Bot1 --port 9230
@dk create bot2 Bot2 --port 9231
@dk launch bot1
@dk launch bot2
@dk parallel @dk go https://site1.com && @dk go https://site2.com
\`\`\`

## 4. Network mock + Device emulation
\`\`\`
@dk network mock /api/price '{"price":999}'
@dk emulate "iPhone 15"
@dk go https://m.example.com
@dk shot full
\`\`\`

## 5. AI phân tích trang
\`\`\`
@dk go https://example.com/dashboard
@dk extract .stats
@dk ai "Phân tích số liệu: {{extracted}}" --save report
@dk var report
\`\`\``;
  }

  const cmd = COMMANDS.find((c) => c.command === command);
  if (!cmd) return `Không tìm thấy lệnh "${command}". Gõ \`@dk help\` để xem danh sách.`;

  return `# @dk ${cmd.command}
**Cú pháp:** \`${cmd.syntax}\`
**Mô tả:** ${cmd.description}

**Ví dụ:**
${cmd.examples.map((e) => `- \`${e}\``).join("\n")}`;
}

export function getCommandList(): CommandHelp[] {
  return COMMANDS;
}

export function resolveCommand(parsed: ParsedCommand): { tool: string; params: Record<string, unknown> } | null {
  const { command, args, flags } = parsed;

  const map: Record<string, () => { tool: string; params: Record<string, unknown> } | null> = {
    // Profile
    create: () => ({
      tool: "profile_create",
      params: {
        id: args[0],
        name: args[1] ?? args[0],
        browser: flags.browser ?? "chrome",
        debuggingPort: flags.port ? parseInt(flags.port) : undefined,
      },
    }),
    launch: () => ({ tool: "profile_launch", params: { profileId: args[0] } }),
    stop: () => ({ tool: "profile_stop", params: { profileId: args[0] === "all" ? undefined : args[0] } }),
    profiles: () => ({ tool: "profile_list", params: {} }),
    profile: () => ({ tool: "profile_list", params: {} }),
    browsers: () => ({ tool: "browser_list", params: {} }),
    browser: () => ({ tool: "browser_list", params: {} }),
    run: () => ({ tool: "recipe_run", params: { name: args[0], vars: flags.vars ? JSON.parse(flags.vars) : undefined } }),
    list: () => ({ tool: "profile_list", params: {} }),

    // Navigate
    go: () => ({ tool: "browser_navigate", params: { url: args[0] } }),
    back: () => ({ tool: "browser_back", params: {} }),
    forward: () => ({ tool: "browser_forward", params: {} }),
    reload: () => ({ tool: "browser_reload", params: { hard: args[0] === "hard" } }),
    tabs: () => ({ tool: "ext_tabs_list", params: {} }),
    close: () => ({ tool: "browser_close_tab", params: {} }),

    // Interact
    click: () => args[0] === "text"
      ? { tool: "browser_click", params: { selector: `text="${args.slice(1).join(" ")}"` } }
      : { tool: "browser_click", params: { selector: args[0] } },
    type: () => args.length >= 2
      ? { tool: "browser_type", params: { selector: args[0], text: args.slice(1).join(" ") } }
      : { tool: "browser_type", params: { text: args[0] } },
    enter: () => ({ tool: "browser_key_press", params: { key: "Enter" } }),
    press: () => ({ tool: "browser_key_press", params: { key: args[0] } }),
    hover: () => ({ tool: "browser_scroll_to_element", params: { selector: args[0] } }),
    scroll: () => args[0] === "to"
      ? { tool: "browser_scroll_to_element", params: { selector: args[1] } }
      : args[0] === "top" || args[0] === "bottom"
        ? { tool: "browser_scroll", params: { deltaY: args[0] === "top" ? -9999 : 9999 } }
        : { tool: "browser_scroll", params: { deltaY: parseInt(args[0]) } },
    drag: () => ({ tool: "browser_drag", params: { fromSelector: args[0], toSelector: args[1] } }),
    upload: () => ({ tool: "browser_file_upload", params: { selector: args[0], filePaths: [args[1]] } }),
    select: () => ({ tool: "browser_select_dropdown", params: { selector: args[0], label: args.slice(1).join(" ") } }),
    frame: () => args[0] === "main"
      ? { tool: "browser_switch_to_main", params: {} }
      : { tool: "browser_switch_to_frame", params: { selector: args[0] } },

    // Capture
    shot: () => ({ tool: "browser_screenshot", params: { fullPage: args[0] === "full" } }),
    extract: () => args[0] === "attr"
      ? { tool: "browser_extract", params: { selector: args[1], attribute: args[2] } }
      : { tool: "browser_extract", params: { selector: args[0] || undefined } },
    html: () => ({ tool: "browser_evaluate", params: { expression: "document.documentElement.outerHTML" } }),
    url: () => ({ tool: "browser_page_info", params: {} }),
    title: () => ({ tool: "browser_page_info", params: {} }),

    // Recipe
    task: () => ({ tool: "recipe_run", params: { name: args[0], vars: flags.vars ? JSON.parse(flags.vars) : undefined } }),
    recipes: () => ({ tool: "recipe_list", params: {} }),
    recipe: () => ({ tool: "recipe_get", params: { name: args[0] } }),
    save: () => ({ tool: "recipe_save", params: { name: args[0], description: flags.desc } }),
    delete: () => ({ tool: "recipe_delete", params: { name: args[1] } }),
    export: () => ({ tool: "recipe_export", params: { name: args[0], filePath: args[1] || `/tmp/${args[0]}.json` } }),
    import: () => ({ tool: "recipe_import", params: { filePath: args[0] } }),
    templates: () => ({ tool: "template_list", params: {} }),
    template: () => ({ tool: "template_use", params: { name: args[0], saveAs: flags.save || args[0] } }),
    builder: () => ({ tool: "workflow_builder", params: {} }),

    // AI
    ai: () => ({ tool: "ai_prompt", params: { prompt: args.join(" "), saveAs: flags.save } }),

    // Timing
    wait: () => isNaN(parseInt(args[0]))
      ? { tool: "browser_wait_for_element", params: { selector: args[0], timeout: parseInt(args[1]) || 10000 } }
      : { tool: "browser_delay", params: { ms: parseInt(args[0]) } },
    delay: () => ({ tool: "browser_delay", params: { ms: parseInt(args[0]) * 1000 } }),

    // Data
    cookies: () => args[0] === "set"
      ? { tool: "browser_set_cookies", params: { cookies: JSON.parse(args.slice(1).join(" ")) } }
      : args[0] === "clear"
        ? { tool: "browser_set_cookies", params: { cookies: [] } }
        : { tool: "browser_get_cookies", params: {} },
    local: () => args[0] === "get"
      ? { tool: "browser_evaluate", params: { expression: `localStorage.getItem('${args[1]}')` } }
      : { tool: "browser_evaluate", params: { expression: `localStorage.setItem('${args[1]}', '${args[2]}')` } },
    var: () => args.length >= 2
      ? { tool: "browser_set_variable", params: { key: args[0], value: args.slice(1).join(" ") } }
      : { tool: "browser_get_variable", params: { key: args[0] } },
    vars: () => ({ tool: "browser_get_variable", params: {} }),
    pipeline: () => args[0] === "extract"
      ? { tool: "pipeline_extract", params: { selector: args[1] } }
      : args[0] === "export"
        ? { tool: "pipeline_export", params: { format: args[1] || "json" } }
        : { tool: "pipeline_clear", params: {} },

    // Network
    network: () => args[0] === "block"
      ? { tool: "network_add_rule", params: { rule: { pattern: args[1], action: "block" } } }
      : args[0] === "mock"
        ? { tool: "network_add_rule", params: { rule: { pattern: args[1], action: "mock", body: args.slice(2).join(" ") } } }
        : args[0] === "list"
          ? { tool: "network_list_rules", params: {} }
          : { tool: "network_remove_rule", params: { ruleId: args[1] } },

    // Device
    emulate: () => args[0] === "list"
      ? { tool: "device_list", params: {} }
      : { tool: "device_emulate", params: { device: args.join(" ") } },

    // Schedule
    schedule: () => args[0] === "add"
      ? { tool: "scheduler_add", params: { cron: args[1], recipe: args[2], vars: flags.vars ? JSON.parse(flags.vars) : undefined } }
      : args[0] === "list"
        ? { tool: "scheduler_list", params: {} }
        : { tool: "scheduler_remove", params: { name: args[1] } },

    // Team
    share: () => ({ tool: "team_share", params: { name: args[0], description: flags.desc, steps: [], author: "user" } }),
    team: () => args[0] === "list"
      ? { tool: "team_list", params: {} }
      : { tool: "team_download", params: { id: args[1] } },

    // Recovery
    checkpoint: () => args[0] === "save" || !args[0]
      ? { tool: "browser_checkpoint", params: { label: args[1] || args[0] } }
      : { tool: "browser_restore_checkpoint", params: {} },
    retry: () => ({ tool: "browser_retry", params: { maxRetries: parseInt(args[0]) || 1 } }),
    history: () => ({ tool: "execution_history", params: { limit: parseInt(args[0]) || 10 } }),

    // Utility
    help: () => ({ tool: "slash_help", params: { command: args[0] } }),
    status: () => ({ tool: "browser_status", params: {} }),
    eval: () => ({ tool: "browser_evaluate", params: { expression: args.join(" ") } }),
    alert: () => ({ tool: args[0] === "accept" ? "browser_accept_alert" : "browser_dismiss_alert", params: {} }),
    search: () => ({ tool: "image_search", params: { templateSelector: args[0], searchSelector: args[1] } }),
    parallel: () => ({ tool: "browser_run_parallel", params: { actions: [] } }),
    clear: () => ({ tool: "execution_clear", params: {} }),
  };

  const resolver = map[command];
  return resolver ? resolver() : null;
}
