import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import http from "http";
import { readFileSync } from "fs";
import { ProfileManager } from "./profile-manager.js";
import {
  navigate,
  click,
  typeText,
  scroll,
  screenshot,
  extractContent,
  getPageInfo,
  evaluateJs,
  closeTab,
  reload,
  goBack,
  goForward,
  keyPress,
  waitForElement,
  scrollToElement,
  getCookies,
  setCookies,
  drag,
  fileUpload,
  selectDropdown,
  switchToFrame,
  switchToMainFrame,
  acceptAlert,
  dismissAlert,
  delay,
  setVariable,
  getVariable,
  mouseHold,
} from "./browser-actions.js";
import type { ParallelAction } from "./types.js";
import { ExtensionBridge } from "./ws-bridge.js";
import { listSupportedBrowsers, type BrowserType } from "./browser-adapter.js";
import { executionLogger } from "./execution-log.js";
import { selfHealer } from "./self-healer.js";
import { parseSlashCommand, resolveCommand, getHelp } from "./slash-commands.js";
import { errorRecovery } from "./error-recovery.js";
import { dataPipeline } from "./data-pipeline.js";
import { taskScheduler } from "./scheduler.js";
import { networkInterceptor } from "./network-interceptor.js";
import { listDevicePresets, getDevicePreset, calculateLayout, type WindowLayout } from "./device-emulation.js";
import { listTemplates, getTemplate, getTemplateCategories } from "./recipe-templates.js";
import { aiInjector } from "./ai-injector.js";
import { teamSharing } from "./team-sharing.js";
import { imageSearch } from "./image-search.js";
import { executeFlow, type FlowStep } from "./flow-executor.js";
import { capabilityManager } from "./capability-proposals.js";
import { fingerprintManager, type FingerprintPlatform } from "./fingerprint-manager.js";
import { solveCaptcha, detectCaptcha, loadCaptchaConfig, saveCaptchaConfig, type CaptchaBackend } from "./captcha-solver.js";
import { solveWithAI, loadAIConfig, saveAIConfig, AI_PROVIDER_DEFAULTS, type AIProvider } from "./captcha-ai-solver.js";
import { runLighthouseAudit, type AuditCategory } from "./lighthouse-auditor.js";
import { GpmAdapter, listGpmProviders, type GpmProvider } from "./gpm-adapter.js";
import { actionRecorder } from "./action-recorder.js";

const profileManager = new ProfileManager();
const bridge = new ExtensionBridge(9009);
let activeProfileId: string | null = null;

// GPM adapters for antidetect browsers
const gpmAdapters = new Map<string, GpmAdapter>();
const gpmCdpClients = new Map<string, { cdpClient: import("./cdp-client.js").CdpClient; port: number }>();

executionLogger.startSession();

const server = new Server(
  { name: "dk-browser", version: "0.4.0" },
  { capabilities: { tools: {} } }
);

const TOOLS = [
  {
    name: "profile_create",
    description: "Create a new browser profile (supports Chrome, Edge, Brave, Firefox, Opera, Vivaldi)",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Unique profile ID (e.g. 'work', 'personal')" },
        name: { type: "string", description: "Human-readable profile name" },
        browser: {
          type: "string",
          enum: ["chrome", "edge", "brave", "firefox", "opera", "vivaldi"],
          description: "Browser type (default: chrome)",
        },
        debuggingPort: {
          type: "number",
          description: "Custom remote debugging port (default: auto-assign from 9222). Useful for fixed port assignments and remote connections.",
        },
      },
      required: ["id", "name"],
    },
  },
  {
    name: "browser_list",
    description: "List all supported browsers and whether they are installed",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "profile_launch",
    description: "Launch a browser instance for a profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string", description: "Profile ID to launch" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "profile_list",
    description: "List all browser profiles and their status",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "profile_stop",
    description: "Stop/close a browser profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_navigate",
    description: "Navigate to a URL in a specific browser profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string", description: "Target profile ID" },
        url: { type: "string", description: "URL to navigate to" },
        waitUntil: {
          type: "string",
          enum: ["load", "domcontentloaded", "networkidle"],
          description: "When to consider navigation complete",
        },
      },
      required: ["profileId", "url"],
    },
  },
  {
    name: "browser_screenshot",
    description: "Take a screenshot of the current page in a profile. Returns base64 PNG.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        fullPage: { type: "boolean", description: "Capture full scrollable page" },
        selector: { type: "string", description: "CSS selector to screenshot specific element" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_click",
    description: "Click an element or coordinates in a browser profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        selector: { type: "string", description: "CSS selector to click" },
        x: { type: "number", description: "X coordinate (used if no selector)" },
        y: { type: "number", description: "Y coordinate (used if no selector)" },
        button: { type: "string", enum: ["left", "right", "middle"] },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_type",
    description: "Type text into an element in a browser profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        selector: { type: "string", description: "CSS selector to focus before typing" },
        text: { type: "string", description: "Text to type" },
        delay: { type: "number", description: "Delay between keystrokes in ms (default: 30)" },
      },
      required: ["profileId", "text"],
    },
  },
  {
    name: "browser_scroll",
    description: "Scroll the page in a browser profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
        deltaX: { type: "number", description: "Horizontal scroll amount" },
        deltaY: { type: "number", description: "Vertical scroll amount (positive = down)" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_extract",
    description: "Extract text content or attribute from page elements",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        selector: { type: "string", description: "CSS selector (omit for full page text)" },
        attribute: { type: "string", description: "Attribute name to extract (e.g. 'href', 'src')" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_evaluate",
    description: "Execute JavaScript in a browser profile and return the result",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        expression: { type: "string", description: "JavaScript expression to evaluate" },
      },
      required: ["profileId", "expression"],
    },
  },
  {
    name: "browser_page_info",
    description: "Get current page URL, title, and ready state",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_run_parallel",
    description:
      "Run multiple browser actions simultaneously across different profiles. Returns results in order.",
    inputSchema: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              profileId: { type: "string" },
              method: { type: "string", description: "Tool name (e.g. 'browser_navigate')" },
              params: { type: "object", description: "Tool parameters (excluding profileId)" },
            },
            required: ["profileId", "method", "params"],
          },
        },
      },
      required: ["actions"],
    },
  },
  {
    name: "ext_status",
    description: "Check if the DK Browser Chrome extension is connected to the bridge",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "ext_tabs_list",
    description: "List all open tabs across all windows in the currently running Chrome (via extension bridge). No debug port needed.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "ext_screenshot",
    description: "Screenshot the visible area of a tab using the Chrome extension bridge (no debug port needed). Use tabId from ext_tabs_list.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "number", description: "Tab ID from ext_tabs_list" },
      },
      required: ["tabId"],
    },
  },
  {
    name: "ext_navigate",
    description: "Navigate a tab to a URL via extension bridge",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "number" },
        url: { type: "string" },
      },
      required: ["tabId", "url"],
    },
  },
  {
    name: "ext_click",
    description: "Click an element in a tab via extension bridge (uses chrome.scripting)",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "number" },
        selector: { type: "string", description: "CSS selector to click" },
      },
      required: ["tabId", "selector"],
    },
  },
  {
    name: "ext_type",
    description: "Type text into a focused element in a tab via extension bridge",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "number" },
        selector: { type: "string", description: "CSS selector to focus" },
        text: { type: "string" },
      },
      required: ["tabId", "text"],
    },
  },
  {
    name: "ext_extract",
    description: "Extract text content from a tab via extension bridge",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "number" },
        selector: { type: "string", description: "CSS selector (omit for full page text)" },
      },
      required: ["tabId"],
    },
  },
  {
    name: "ext_new_tab",
    description: "Open a new tab in Chrome via extension bridge",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL to open (optional)" },
        windowId: { type: "number", description: "Window ID (optional, defaults to current)" },
      },
    },
  },
  {
    name: "ext_cursor_move",
    description: "Move the simulated cursor to (x, y) in a tab with spring-physics Bezier animation. Cursor follows a natural curved arc path, stretches based on velocity, and rotates along the tangent — just like Codex.",
    inputSchema: {
      type: "object",
      properties: {
        tabId:   { type: "number", description: "Tab ID from ext_tabs_list" },
        x:       { type: "number", description: "Target X coordinate (viewport pixels)" },
        y:       { type: "number", description: "Target Y coordinate (viewport pixels)" },
        animate: { type: "boolean", description: "Use spring animation (default true). Set false to teleport." },
      },
      required: ["tabId", "x", "y"],
    },
  },
  {
    name: "ext_cursor_click",
    description: "Move simulated cursor to position with animation, show click ripple, then perform the actual DOM click. Selector is optional — if omitted, only visual effect is shown.",
    inputSchema: {
      type: "object",
      properties: {
        tabId:    { type: "number" },
        x:        { type: "number", description: "Click X coordinate" },
        y:        { type: "number", description: "Click Y coordinate" },
        selector: { type: "string", description: "Optional CSS selector to .click()" },
      },
      required: ["tabId", "x", "y"],
    },
  },
  {
    name: "ext_cursor_hide",
    description: "Fade out and hide the simulated cursor in a tab",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "number" },
      },
      required: ["tabId"],
    },
  },
  {
    name: "ext_cursor_highlight",
    description: "Highlight a DOM element with a glowing border box",
    inputSchema: {
      type: "object",
      properties: {
        tabId:    { type: "number" },
        selector: { type: "string", description: "CSS selector of element to highlight" },
        duration: { type: "number", description: "Duration in ms (default 1500)" },
      },
      required: ["tabId", "selector"],
    },
  },
  {
    name: "ext_wait_for_load",
    description: "Wait for a tab to finish loading (status=complete). Essential after navigation. Timeout default 30s.",
    inputSchema: {
      type: "object",
      properties: {
        tabId:   { type: "number" },
        timeout: { type: "number", description: "Timeout ms (default 30000)" },
        extraMs: { type: "number", description: "Extra ms to wait after load for JS render (default 1500)" },
      },
      required: ["tabId"],
    },
  },
  {
    name: "ext_find_element",
    description: "Find a DOM element in a tab by trying multiple CSS selectors. Returns center coordinates (cx, cy), selector found, and bounding rect. Use coordinates with ext_cursor_click.",
    inputSchema: {
      type: "object",
      properties: {
        tabId:      { type: "number" },
        selectors:  { type: "array", items: { type: "string" }, description: "CSS selectors to try in order" },
        timeout:    { type: "number", description: "Max wait ms (default 8000)" },
      },
      required: ["tabId", "selectors"],
    },
  },
  {
    name: "ext_type_native",
    description: "Type text using the native HTMLInputElement value setter — works with React/Vue controlled inputs that ignore el.value=. Use after clicking the input field.",
    inputSchema: {
      type: "object",
      properties: {
        tabId:    { type: "number" },
        selector: { type: "string", description: "CSS selector of the input/textarea element" },
        text:     { type: "string", description: "Text to type" },
      },
      required: ["tabId", "text"],
    },
  },
  {
    name: "ext_press_enter",
    description: "Press Enter key on a focused element. Dispatches keydown+keypress+keyup events and submits the closest form. Use after ext_type_native to submit search forms.",
    inputSchema: {
      type: "object",
      properties: {
        tabId:    { type: "number" },
        selector: { type: "string", description: "CSS selector (uses activeElement if omitted)" },
      },
      required: ["tabId"],
    },
  },
  {
    name: "ext_page_info",
    description: "Get current URL, title, and readyState of a tab. Use to verify navigation succeeded.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "number" },
      },
      required: ["tabId"],
    },
  },
  {
    name: "ext_recipe_save",
    description: "Save a browser automation recipe (macro) by name. A recipe is a sequence of steps that can be replayed later WITHOUT calling AI — much faster. Steps support $var and {{var}} substitution at runtime. tabId is auto-managed via $tab variable.",
    inputSchema: {
      type: "object",
      properties: {
        name:        { type: "string", description: "Unique recipe name (e.g. 'shopee-search-quan-ao')" },
        description: { type: "string", description: "Human-readable description of what this recipe does" },
        steps: {
          type: "array",
          description: "Array of steps. Each step: { method, params, saveAs?, waitAfter?, required? }",
          items: {
            type: "object",
            properties: {
              method:    { type: "string", description: "Bridge method name (e.g. 'tabs.create', 'scripting.querySelector')" },
              params:    { type: "object", description: "Params with optional $var or {{var}} references" },
              saveAs:    { type: "string", description: "Save result into ctx variable name" },
              waitAfter: { type: "number", description: "ms to wait after this step" },
              required:  { type: "boolean", description: "If false, continue on error (default true)" },
            },
            required: ["method", "params"],
          },
        },
      },
      required: ["name", "steps"],
    },
  },
  {
    name: "ext_recipe_run",
    description: "Run a saved recipe by name. Executes all steps sequentially WITHOUT AI — instant replay. Pass vars to inject runtime values.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Recipe name to run" },
        vars: { type: "object", description: "Optional initial variables (e.g. { keyword: 'áo thun' })" },
      },
      required: ["name"],
    },
  },
  {
    name: "ext_recipe_list",
    description: "List all saved recipes with their name, description, step count, and creation date.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "ext_recipe_get",
    description: "Get full details of a saved recipe including all steps.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
      },
      required: ["name"],
    },
  },
  {
    name: "ext_recipe_delete",
    description: "Delete a saved recipe by name.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
      },
      required: ["name"],
    },
  },
  // ── Navigation extras ────────────────────────────────────────────────────
  { name: "ext_close_tab",      description: "Close a tab by tabId.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_back",           description: "Navigate back in browser history.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_forward",        description: "Navigate forward in browser history.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_reload",         description: "Reload a tab. Set bypassCache=true for hard reload.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, bypassCache: { type: "boolean" } }, required: ["tabId"] } },
  { name: "ext_get_url",        description: "Get current URL and title of a tab.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_wait_url_changed", description: "Wait until tab URL changes (useful after form submit / login redirect). Returns new URL.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, timeout: { type: "number" } }, required: ["tabId"] } },

  // ── Element ops ──────────────────────────────────────────────────────────
  { name: "ext_wait_element",   description: "Wait until a CSS selector appears on the page. Returns element center coords when found.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" }, timeout: { type: "number" }, frameId: { type: "number" } }, required: ["tabId", "selector"] } },
  { name: "ext_get_attribute",  description: "Get an attribute value of a matched element.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" }, attribute: { type: "string" } }, required: ["tabId", "selector", "attribute"] } },
  { name: "ext_get_text",       description: "Get innerText of an element (or full page body if no selector).",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" } }, required: ["tabId"] } },
  { name: "ext_get_all_text",   description: "Get innerText of ALL elements matching a CSS selector. Returns array of strings.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" } }, required: ["tabId", "selector"] } },
  { name: "ext_count_element",  description: "Count how many elements match a CSS selector.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" } }, required: ["tabId", "selector"] } },

  // ── Mouse extras ─────────────────────────────────────────────────────────
  { name: "ext_mouse_hold",     description: "Press and hold mouse at (x,y) for holdMs milliseconds. Use with ext_drag for drag-and-drop.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, x: { type: "number" }, y: { type: "number" }, holdMs: { type: "number" } }, required: ["tabId", "x", "y"] } },
  { name: "ext_drag",           description: "Drag from (fromX,fromY) to (toX,toY) with smooth intermediate steps. Great for sliders, sortable lists.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, fromX: { type: "number" }, fromY: { type: "number" }, toX: { type: "number" }, toY: { type: "number" }, steps: { type: "number" }, fromSelector: { type: "string" }, toSelector: { type: "string" } }, required: ["tabId"] } },
  { name: "ext_hover",          description: "Hover over an element to trigger CSS hover states and mouseover events.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string", description: "CSS selector of element to hover" } }, required: ["tabId", "selector"] } },
  { name: "ext_double_click",   description: "Double-click an element or coordinates. Dispatches full dblclick event sequence.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" }, x: { type: "number" }, y: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_right_click",    description: "Right-click an element or coordinates to trigger contextmenu event.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" }, x: { type: "number" }, y: { type: "number" } }, required: ["tabId"] } },

  // ── Sprint 1: Wait / Clear / Batch fill / Storage ─────────────────────────
  { name: "ext_wait_for_text",
    description: "Wait until specific text appears on the page (or inside a selector). Throws if timeout reached.",
    inputSchema: { type: "object", properties: {
      tabId:    { type: "number" },
      text:     { type: "string", description: "Text to wait for" },
      selector: { type: "string", description: "Optional: scope to this element" },
      timeout:  { type: "number", description: "Max wait ms (default 10000)" },
    }, required: ["tabId", "text"] } },
  { name: "ext_clear_field",
    description: "Clear the value of an input or textarea (React/Vue compatible). Dispatches input+change events.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" } }, required: ["tabId", "selector"] } },
  { name: "ext_fill_form_batch",
    description: "Fill multiple form fields at once. React/Vue/Angular compatible. Pass fields as [{selector, value}] array.",
    inputSchema: { type: "object", properties: {
      tabId:  { type: "number" },
      fields: { type: "array", items: { type: "object", properties: { selector: { type: "string" }, value: { type: "string" } }, required: ["selector", "value"] } },
    }, required: ["tabId", "fields"] } },
  { name: "ext_get_storage",
    description: "Read localStorage or sessionStorage from the current page. Returns key-value object.",
    inputSchema: { type: "object", properties: {
      tabId: { type: "number" },
      type:  { type: "string", enum: ["local", "session"], description: "Storage type (default: local)" },
    }, required: ["tabId"] } },
  { name: "ext_set_storage",
    description: "Write, remove, or clear localStorage/sessionStorage on the current page.",
    inputSchema: { type: "object", properties: {
      tabId:   { type: "number" },
      type:    { type: "string", enum: ["local", "session"] },
      key:     { type: "string" },
      value:   { type: "string" },
      action:  { type: "string", enum: ["set", "remove", "clear"], description: "default: set" },
    }, required: ["tabId"] } },

  // ── Sprint 2: History & Bookmarks ─────────────────────────────────────────
  { name: "ext_get_history",
    description: "Search browser history with optional text filter and time range.",
    inputSchema: { type: "object", properties: {
      text:        { type: "string",  description: "Search text (empty = all recent)" },
      maxResults:  { type: "number",  description: "Max results (default 50)" },
      startTime:   { type: "number",  description: "Start timestamp ms" },
      endTime:     { type: "number",  description: "End timestamp ms" },
    }, required: [] } },
  { name: "ext_get_bookmarks",
    description: "List all bookmarks or search by keyword.",
    inputSchema: { type: "object", properties: {
      query: { type: "string", description: "Search keyword (omit to list all)" },
    }, required: [] } },
  { name: "ext_add_bookmark",
    description: "Add a new bookmark.",
    inputSchema: { type: "object", properties: {
      title:    { type: "string" },
      url:      { type: "string" },
      parentId: { type: "string", description: "Parent folder ID (optional)" },
    }, required: ["title", "url"] } },
  { name: "ext_remove_bookmark",
    description: "Delete a bookmark by its ID.",
    inputSchema: { type: "object", properties: {
      id: { type: "string", description: "Bookmark ID from ext_get_bookmarks" },
    }, required: ["id"] } },

  // ── Sprint 2: Network Throttle ────────────────────────────────────────────
  { name: "ext_throttle_network",
    description: "Simulate network conditions (Offline, Slow 3G, Fast 3G, Slow 4G, Fast 4G, none). Uses Chrome Debugger API.",
    inputSchema: { type: "object", properties: {
      tabId:  { type: "number" },
      preset: { type: "string", enum: ["offline", "slow3g", "fast3g", "slow4g", "fast4g", "none"], description: "Network preset (default: none = reset)" },
    }, required: ["tabId"] } },

  // ── Sprint 2: Viewport Resize ─────────────────────────────────────────────
  { name: "ext_resize_viewport",
    description: "Change viewport dimensions to test responsive designs. Uses Chrome Debugger API.",
    inputSchema: { type: "object", properties: {
      tabId:             { type: "number" },
      width:             { type: "number", description: "Viewport width (default 375)" },
      height:            { type: "number", description: "Viewport height (default 812)" },
      deviceScaleFactor: { type: "number", description: "DPR (default 2)" },
      mobile:            { type: "boolean", description: "Emulate mobile (default true)" },
    }, required: ["tabId"] } },
  { name: "ext_reset_viewport",
    description: "Reset viewport to normal desktop size.",
    inputSchema: { type: "object", properties: {
      tabId: { type: "number" },
    }, required: ["tabId"] } },

  // ── Sprint 3: PDF & Data Extraction ──────────────────────────────────────
  { name: "ext_save_pdf",
    description: "Print the current page to PDF and return base64 encoded content.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_extract_tables",
    description: "Extract all <table> elements from page as structured JSON ({headers, rows, caption}).",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_extract_meta",
    description: "Extract OG/Twitter Card/JSON-LD metadata from the current page.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_extract_links",
    description: "Extract all links from the page as [{text, href, external}] array.",
    inputSchema: { type: "object", properties: {
      tabId:        { type: "number" },
      onlyExternal: { type: "boolean", description: "Only return external links (default false)" },
    }, required: ["tabId"] } },
  { name: "ext_extract_images",
    description: "Extract all images from the page as [{src, alt, width, height}] array.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },

  // ── Sprint 3: Accessibility Tree ──────────────────────────────────────────
  { name: "ext_accessibility_tree",
    description: "Get full ARIA accessibility tree with roles, names, descriptions. More structured than DOM snapshot.",
    inputSchema: { type: "object", properties: {
      tabId:    { type: "number" },
      maxNodes: { type: "number", description: "Max nodes to return (default 150)" },
    }, required: ["tabId"] } },

  // ── Sprint 3: Storage Export/Import ───────────────────────────────────────
  { name: "ext_export_storage",
    description: "Export all localStorage + sessionStorage as JSON. Use to backup/restore browser session.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_import_storage",
    description: "Import localStorage/sessionStorage from a JSON object (previously exported).",
    inputSchema: { type: "object", properties: {
      tabId: { type: "number" },
      data:  { type: "object", description: "{local: {key:val}, session: {key:val}}" },
    }, required: ["tabId", "data"] } },

  // ── Sprint 3: Media Control ────────────────────────────────────────────────
  { name: "ext_media_control",
    description: "Control all video/audio elements on the page: pause, play, mute, unmute, lock.",
    inputSchema: { type: "object", properties: {
      tabId:  { type: "number" },
      action: { type: "string", enum: ["pause", "play", "mute", "unmute", "lock"], description: "Action to perform on all media" },
    }, required: ["tabId", "action"] } },

  // ── Keyboard extras ──────────────────────────────────────────────────────
  { name: "ext_file_upload",    description: "Upload file(s) to an input[type=file] element. Provide absolute file paths.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" }, filePaths: { type: "array", items: { type: "string" } } }, required: ["tabId", "filePaths"] } },
  { name: "ext_select_dropdown", description: "Select an option in a <select> dropdown by value, label text, or index. Fires change+input events to trigger JS listeners.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" }, value: { type: "string" }, label: { type: "string" }, index: { type: "number" } }, required: ["tabId", "selector"] } },

  // ── Scroll variants ──────────────────────────────────────────────────────
  { name: "ext_scroll_to_top",     description: "Scroll page smoothly to the very top.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_scroll_to_bottom",  description: "Scroll page smoothly to the very bottom.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_scroll_to_element", description: "Scroll until a CSS selector element is visible in viewport (scrollIntoView center).",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" } }, required: ["tabId", "selector"] } },
  { name: "ext_random_scroll",     description: "Perform random scrolls to simulate human browsing behavior. Adjustable range and count.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, minY: { type: "number" }, maxY: { type: "number" }, times: { type: "number" } }, required: ["tabId"] } },

  // ── Frame / Popup switching ───────────────────────────────────────────────
  { name: "ext_switch_to_frame",   description: "Get the src URL of an iframe (for subsequent in-frame actions via ext_in_frame_eval). Use for Telegram mini games, embedded content.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" } }, required: ["tabId"] } },
  { name: "ext_in_frame_eval",     description: "Execute click/type/text/value action inside ALL frames or a specific frame (allFrames=true). Use after ext_switch_to_frame.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, selector: { type: "string" }, action: { type: "string", enum: ["click", "type", "text", "value"] }, value: { type: "string" }, allFrames: { type: "boolean" } }, required: ["tabId", "action"] } },
  { name: "ext_switch_to_popup",   description: "Wait for a new popup/tab to open and return its tabId. Use before interacting with OAuth windows, payment popups.",
    inputSchema: { type: "object", properties: { timeout: { type: "number" } }, required: [] } },

  // ── Cookie management ────────────────────────────────────────────────────
  { name: "ext_get_cookies",    description: "Export all cookies for the tab's domain. Returns JSON array you can save and re-import.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, domain: { type: "string" } }, required: ["tabId"] } },
  { name: "ext_set_cookies",    description: "Import cookies (array) into a tab's domain. Use to restore sessions without logging in.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, cookies: { type: "array", items: { type: "object" } } }, required: ["tabId", "cookies"] } },
  { name: "ext_clear_cookies",  description: "Clear all cookies for a tab's domain.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },

  // ── Alert handling ────────────────────────────────────────────────────────
  { name: "ext_accept_alert",   description: "Accept (OK) a JavaScript alert/confirm/prompt dialog. Optionally set promptText for prompt dialogs.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, promptText: { type: "string" } }, required: ["tabId"] } },
  { name: "ext_cancel_alert",   description: "Cancel/dismiss a JavaScript alert or confirm dialog.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_detect_alert",   description: "Wait and detect if a JavaScript dialog appears within timeout. Returns dialog type and message.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" }, timeout: { type: "number" } }, required: ["tabId"] } },

  // ── Evaluate JS ──────────────────────────────────────────────────────────
  { name: "ext_evaluate",
    description: "Execute JavaScript in a tab via extension bridge and return the result. Works on most pages including those with strict CSP.",
    inputSchema: { type: "object", properties: {
      tabId:      { type: "number" },
      expression: { type: "string", description: "JavaScript expression to evaluate" },
    }, required: ["tabId", "expression"] } },

  // ── Console logs ─────────────────────────────────────────────────────────
  { name: "ext_inject_console_capture",
    description: "Inject console interceptor into a tab. Must be called once per page to start capturing logs. Captures log/warn/error/info/debug + JS errors + unhandled rejections.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_get_console_logs",
    description: "Get captured console logs from a tab (after ext_inject_console_capture). Returns array of {level, ts, msg}.",
    inputSchema: { type: "object", properties: {
      tabId:  { type: "number" },
      clear:  { type: "boolean", description: "Clear the log buffer after reading (default false)" },
    }, required: ["tabId"] } },
  { name: "ext_clear_console_logs",
    description: "Clear the console log buffer in a tab.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_get_page_errors",
    description: "Get only error-level console logs (JS errors, unhandled rejections). Requires ext_inject_console_capture first.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },

  // ── Network monitoring ────────────────────────────────────────────────────
  { name: "ext_inject_network_capture",
    description: "Inject fetch/XHR interceptor into a tab to capture network requests. Must be called once per page.",
    inputSchema: { type: "object", properties: { tabId: { type: "number" } }, required: ["tabId"] } },
  { name: "ext_get_network_logs",
    description: "Get captured network requests (fetch + XHR) from a tab (after ext_inject_network_capture). Returns array of {type, url, method, status, duration, ts}.",
    inputSchema: { type: "object", properties: {
      tabId:        { type: "number" },
      clear:        { type: "boolean", description: "Clear buffer after reading" },
      filterUrl:    { type: "string",  description: "Only return requests whose URL contains this string" },
      filterStatus: { type: "number",  description: "Only return requests with this HTTP status code" },
    }, required: ["tabId"] } },

  // ── DOM Snapshot ──────────────────────────────────────────────────────────
  { name: "ext_get_dom_snapshot",
    description: "Get a lightweight DOM/accessibility snapshot of a tab. Returns page title, URL, and all visible interactive elements (links, buttons, inputs, headings) with role, selector, label, and value. Token-efficient alternative to full HTML.",
    inputSchema: { type: "object", properties: {
      tabId:       { type: "number" },
      maxElements: { type: "number", description: "Max elements to return (default 200)" },
    }, required: ["tabId"] } },

  // ── Lighthouse Audits ─────────────────────────────────────────────────────
  {
    name: "lighthouse_audit",
    description: "Run a Lighthouse audit on a URL. Checks Performance (Core Web Vitals: LCP, FCP, TBT, CLS), Accessibility (WCAG compliance), SEO (meta, canonical, robots), and Best Practices (HTTPS, vulnerabilities). Returns scores and actionable issues. Requires Chrome installed on the machine.",
    inputSchema: {
      type: "object",
      properties: {
        url:            { type: "string",  description: "URL to audit (must be publicly accessible or on localhost)" },
        categories:     {
          type: "array",
          items: { type: "string", enum: ["performance", "accessibility", "seo", "best-practices", "all"] },
          description: "Which categories to audit (default: ['all']). Use a subset for faster results.",
        },
        debuggingPort:  { type: "number",  description: "Chrome remote debugging port if you want to reuse an existing browser (optional)" },
        timeout:        { type: "number",  description: "Max ms to wait for audit (default: 90000)" },
      },
      required: ["url"],
    },
  },

  {
    name: "ext_scroll",
    description: "Scroll a tab by a pixel amount. Positive deltaY scrolls down.",
    inputSchema: {
      type: "object",
      properties: {
        tabId:   { type: "number" },
        deltaY:  { type: "number", description: "Pixels to scroll vertically (positive=down)" },
        deltaX:  { type: "number", description: "Pixels to scroll horizontally" },
      },
      required: ["tabId", "deltaY"],
    },
  },
  {
    name: "browser_close_tab",
    description: "Close the current tab in a browser profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_reload",
    description: "Reload the current page in a browser profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_back",
    description: "Navigate back in browser history",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_forward",
    description: "Navigate forward in browser history",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_key_press",
    description: "Press a key on the keyboard. For special keys use names like 'Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'Backspace', 'Delete', etc. For regular characters use the character itself (e.g. 'a', '1').",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        key: { type: "string", description: "Key to press (e.g. 'Enter', 'Tab', 'a', '1')" },
      },
      required: ["profileId", "key"],
    },
  },
  {
    name: "browser_wait_for_element",
    description: "Wait for an element matching the CSS selector to appear on the page. Throws if timeout is reached.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        selector: { type: "string", description: "CSS selector to wait for" },
        timeout: { type: "number", description: "Max wait time in ms (default: 10000)" },
      },
      required: ["profileId", "selector"],
    },
  },
  {
    name: "browser_scroll_to_element",
    description: "Scroll the page until the element matching the CSS selector is in view",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        selector: { type: "string", description: "CSS selector of element to scroll to" },
      },
      required: ["profileId", "selector"],
    },
  },
  {
    name: "browser_get_cookies",
    description: "Get all cookies for the current page URL, or for specific URLs",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        urls: { type: "array", items: { type: "string" }, description: "Optional list of URLs to get cookies for. If omitted, gets cookies for current page." },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_set_cookies",
    description: "Set cookies in the browser. Useful for importing saved sessions or multi-account workflows.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        cookies: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              value: { type: "string" },
              domain: { type: "string" },
              path: { type: "string" },
              httpOnly: { type: "boolean" },
              secure: { type: "boolean" },
              sameSite: { type: "string", enum: ["Strict", "Lax", "None"] },
              expires: { type: "number" },
            },
            required: ["name", "value"],
          },
        },
      },
      required: ["profileId", "cookies"],
    },
  },
  {
    name: "browser_drag",
    description: "Drag an element or coordinate to another element or coordinate. Supports both CSS selectors and raw coordinates.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        fromSelector: { type: "string", description: "CSS selector of the element to drag from" },
        toSelector: { type: "string", description: "CSS selector of the element to drop onto" },
        fromX: { type: "number", description: "Starting X coordinate" },
        fromY: { type: "number", description: "Starting Y coordinate" },
        toX: { type: "number", description: "Target X coordinate" },
        toY: { type: "number", description: "Target Y coordinate" },
        steps: { type: "number", description: "Number of intermediate mouse move steps (default: 10)" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_file_upload",
    description: "Upload one or more files to a file input element (input[type=file])",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        selector: { type: "string", description: "CSS selector of the file input element" },
        filePaths: { type: "array", items: { type: "string" }, description: "Absolute paths to files to upload" },
      },
      required: ["profileId", "selector", "filePaths"],
    },
  },
  {
    name: "browser_select_dropdown",
    description: "Select an option in a <select> dropdown by value, label text, or index. Dispatches change and input events to trigger JS listeners.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        selector: { type: "string", description: "CSS selector of the <select> element" },
        value: { type: "string", description: "Option value to select" },
        label: { type: "string", description: "Option label/text to select" },
        index: { type: "number", description: "Option index to select (0-based)" },
      },
      required: ["profileId", "selector"],
    },
  },
  {
    name: "browser_switch_to_frame",
    description: "Switch execution context to an iframe. Subsequent commands will target the iframe until browser_switch_to_main is called.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        selector: { type: "string", description: "CSS selector of the iframe element" },
        frameId: { type: "string", description: "Direct frame ID" },
        name: { type: "string", description: "Frame name attribute" },
        url: { type: "string", description: "Partial URL match for the frame" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_switch_to_main",
    description: "Switch execution context back to the main frame (top-level document)",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_accept_alert",
    description: "Accept/confirm a JavaScript alert, confirm, or prompt dialog",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_dismiss_alert",
    description: "Dismiss/cancel a JavaScript alert, confirm, or prompt dialog",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_delay",
    description: "Wait/pause for a specified number of milliseconds. Useful between actions that need time to process.",
    inputSchema: {
      type: "object",
      properties: {
        ms: { type: "number", description: "Milliseconds to wait (e.g. 1000 = 1 second)" },
      },
      required: ["ms"],
    },
  },
  {
    name: "browser_set_variable",
    description: "Store a value in session memory. Use with browser_get_variable to pass data between automation steps.",
    inputSchema: {
      type: "object",
      properties: {
        key: { type: "string", description: "Variable name" },
        value: { description: "Value to store (string, number, object, array, etc.)" },
      },
      required: ["key", "value"],
    },
  },
  {
    name: "browser_get_variable",
    description: "Retrieve a previously stored value from session memory. Throws if the variable does not exist.",
    inputSchema: {
      type: "object",
      properties: {
        key: { type: "string", description: "Variable name to retrieve" },
      },
      required: ["key"],
    },
  },
  {
    name: "ext_recipe_export",
    description: "Export a saved recipe to a JSON file on disk. The file can be shared or imported later with ext_recipe_import.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Recipe name to export" },
        filePath: { type: "string", description: "Absolute path to save the JSON file (e.g. /Users/me/recipe.json)" },
      },
      required: ["name", "filePath"],
    },
  },
  {
    name: "ext_recipe_import",
    description: "Import a recipe from a JSON file on disk. The file should have been created by ext_recipe_export.",
    inputSchema: {
      type: "object",
      properties: {
        filePath: { type: "string", description: "Absolute path to the JSON file to import" },
      },
      required: ["filePath"],
    },
  },
  {
    name: "slash_help",
    description: "Get help for slash commands. Use @dk help in chat to invoke.",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string", description: "Command name or 'examples'" },
      },
    },
  },
  {
    name: "browser_status",
    description: "Get system status: bridge connection, running profiles, memory",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "browser_retry",
    description: "Retry the last failed step with self-healing",
    inputSchema: {
      type: "object",
      properties: {
        maxRetries: { type: "number", description: "Max retry attempts (default: 1)" },
      },
    },
  },
  {
    name: "execution_history",
    description: "View recent execution history",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Number of steps (default: 10)" },
      },
    },
  },
  {
    name: "execution_clear",
    description: "Clear execution history and reset session",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "browser_broadcast",
    description: "Send an action to all running profiles simultaneously",
    inputSchema: {
      type: "object",
      properties: {
        method: { type: "string", description: "Tool name to broadcast" },
        params: { type: "object", description: "Tool parameters" },
      },
      required: ["method"],
    },
  },
  {
    name: "profile_health",
    description: "Check health of a profile (CDP connectivity, memory)",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string", description: "Profile ID (omit for all)" },
      },
    },
  },
  {
    name: "browser_checkpoint",
    description: "Save a recovery checkpoint (URL, cookies, variables)",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "browser_restore",
    description: "Restore from last checkpoint after an error",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "data_export",
    description: "Export extracted data to JSON, CSV, or JSONL format",
    inputSchema: {
      type: "object",
      properties: {
        format: { type: "string", enum: ["json", "csv", "jsonl"], description: "Export format" },
        outputPath: { type: "string", description: "Optional file path to save" },
      },
      required: ["format"],
    },
  },
  {
    name: "data_clear",
    description: "Clear the data extraction pipeline buffer",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "schedule_add",
    description: "Add a scheduled task (cron-based recipe execution)",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        cron: { type: "string", description: "e.g. '@every 1h', '@every 30m'" },
        recipe: { type: "string" },
        vars: { type: "object" },
      },
      required: ["id", "cron", "recipe"],
    },
  },
  {
    name: "schedule_list",
    description: "List all scheduled tasks",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "schedule_remove",
    description: "Remove a scheduled task",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
      },
      required: ["id"],
    },
  },
  {
    name: "network_block",
    description: "Block network requests matching a pattern (ads, trackers, etc.)",
    inputSchema: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "URL pattern to block (regex or substring)" },
      },
      required: ["pattern"],
    },
  },
  {
    name: "network_mock",
    description: "Mock API responses for matching URLs",
    inputSchema: {
      type: "object",
      properties: {
        pattern: { type: "string" },
        status: { type: "number", description: "HTTP status code (default: 200)" },
        body: { type: "string", description: "Response body" },
      },
      required: ["pattern", "body"],
    },
  },
  {
    name: "network_unblock",
    description: "Remove a network blocking rule",
    inputSchema: {
      type: "object",
      properties: {
        pattern: { type: "string" },
      },
      required: ["pattern"],
    },
  },
  {
    name: "network_list",
    description: "List all active network interception rules",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "device_emulate",
    description: "Emulate a mobile/desktop device viewport",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        device: { type: "string", description: "Device name (e.g. 'iPhone 15', 'Pixel 7')" },
      },
      required: ["profileId", "device"],
    },
  },
  {
    name: "device_list",
    description: "List all available device presets for emulation",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "window_layout",
    description: "Arrange browser windows of multiple profiles on screen (grid, side-by-side, stacked, cascade). If profileIds is omitted, applies to all running profiles.",
    inputSchema: {
      type: "object",
      properties: {
        layout: {
          type: "string",
          enum: ["grid", "side-by-side", "stacked", "cascade"],
          description: "Layout strategy. grid=tile evenly, side-by-side=columns, stacked=rows, cascade=overlapping offset",
        },
        profileIds: {
          type: "array",
          items: { type: "string" },
          description: "Specific profile IDs to arrange (default: all running profiles)",
        },
        screenWidth: { type: "number", description: "Total screen width in px (default: 2560)" },
        screenHeight: { type: "number", description: "Total screen height in px (default: 1440)" },
      },
    },
  },
  {
    name: "template_list",
    description: "List pre-built recipe templates (signup, login, scrape, etc.)",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", description: "Filter by category: auth, scraping, form, utility" },
      },
    },
  },
  {
    name: "template_use",
    description: "Create a recipe from a pre-built template",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Template name" },
        saveAs: { type: "string", description: "Recipe name to save as" },
      },
      required: ["name", "saveAs"],
    },
  },
  {
    name: "ai_prompt",
    description: "Execute an AI prompt within a workflow (requires OPENAI_API_KEY)",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "AI prompt with {{variable}} substitution" },
        saveAs: { type: "string", description: "Variable name to save result" },
      },
      required: ["prompt"],
    },
  },
  {
    name: "team_share",
    description: "Share a recipe to the team library (requires Supabase config)",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        steps: { type: "array" },
        author: { type: "string" },
      },
      required: ["name", "steps"],
    },
  },
  {
    name: "team_list",
    description: "List shared recipes from the team library",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "team_download",
    description: "Download a shared recipe from the team library",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
      },
      required: ["id"],
    },
  },
  {
    name: "image_search",
    description: "Find an element by visual matching (selector-based)",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        templateSelector: { type: "string", description: "CSS selector of the template element" },
        searchSelector: { type: "string", description: "CSS selector of the search area (default: body)" },
      },
      required: ["profileId", "templateSelector"],
    },
  },
  {
    name: "workflow_builder",
    description: "Open the visual workflow builder in the browser",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "fingerprint_apply",
    description: "Apply a persistent AntiDetect fingerprint to a profile (canvas, WebGL, audio, ClientRects, WebRTC, media devices, fonts, timezone). Fingerprint is generated once and stored — same profile always gets same fingerprint.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        platform: { type: "string", enum: ["desktop-mac","desktop-windows","desktop-linux","mobile-android","mobile-ios","auto"], description: "Target platform/OS type (default: auto)" },
        reset: { type: "boolean", description: "Generate a brand-new fingerprint (default: reuse existing)" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "fingerprint_info",
    description: "Show the current fingerprint stored for a profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "captcha_solve",
    description: "Automatically detect and solve CAPTCHA on the current page. Supports reCAPTCHA v2/v3, hCaptcha, Cloudflare Turnstile. Requires captcha_config with API key for image/challenge CAPTCHAs.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        forceApi: { type: "boolean", description: "Force use of API backend even for simple checkbox CAPTCHAs" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "captcha_detect",
    description: "Detect what type of CAPTCHA is on the current page without solving it",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "captcha_ai_config",
    description: "Configure AI vision provider for automatic CAPTCHA solving (no paid service needed). Supports OpenAI, Gemini, Anthropic, OpenRouter, Ollama (local/free).",
    inputSchema: {
      type: "object",
      properties: {
        provider: { type: "string", enum: ["openai", "gemini", "anthropic", "openrouter", "ollama", "custom"], description: "AI provider. Use 'custom' for any OpenAI-compatible endpoint (set baseUrl)." },
        apiKey: { type: "string", description: "API key (not required for ollama)" },
        model: { type: "string", description: "Model name (leave empty for provider default)" },
        baseUrl: { type: "string", description: "Custom base URL (for ollama/openrouter)" },
        timeout: { type: "number", description: "AI response timeout ms (default: 30000)" },
      },
      required: ["provider"],
    },
  },
  {
    name: "captcha_config",
    description: "Configure CAPTCHA solving API key (2captcha, capsolver, anticaptcha). Key is stored persistently in ~/.dk-browser-profiles/captcha-config.json",
    inputSchema: {
      type: "object",
      properties: {
        backend: { type: "string", enum: ["2captcha", "capsolver", "anticaptcha"], description: "Solving service backend" },
        apiKey: { type: "string", description: "API key from the solving service" },
        timeout: { type: "number", description: "Max wait time in ms (default: 120000)" },
      },
      required: ["backend", "apiKey"],
    },
  },
  {
    name: "fingerprint_reset",
    description: "Generate and save a brand-new fingerprint for a profile",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "capability_request",
    description: "IMPORTANT: Call this tool FIRST whenever you encounter a task that requires a feature not currently available in the MCP server (missing tool, unsupported interaction, new browser API needed, etc.). This generates a structured proposal for the user to review and approve before implementation. Do NOT attempt workarounds silently — always surface capability gaps via this tool.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short title of the missing capability (e.g. 'Mouse hold/press-and-hold support')" },
        problem: { type: "string", description: "What specific task failed or cannot be done with existing tools" },
        solution: { type: "string", description: "How the new tool/feature would solve the problem" },
        toolName: { type: "string", description: "Proposed new tool name (snake_case)" },
        toolDescription: { type: "string", description: "What the new tool does (used as MCP tool description)" },
        implementation: { type: "string", description: "Pseudocode or TypeScript sketch of the implementation" },
        effort: { type: "string", enum: ["small", "medium", "large"], description: "Estimated implementation effort" },
      },
      required: ["title", "problem", "solution", "toolName", "toolDescription", "implementation"],
    },
  },
  {
    name: "capability_approve",
    description: "Approve a pending capability proposal and trigger implementation",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Proposal ID (e.g. cap_1234567890)" },
      },
      required: ["id"],
    },
  },
  {
    name: "capability_reject",
    description: "Reject a capability proposal",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Proposal ID" },
      },
      required: ["id"],
    },
  },
  {
    name: "capability_list",
    description: "List all capability proposals (pending, approved, rejected)",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["pending", "approved", "rejected"], description: "Filter by status (omit for all)" },
      },
    },
  },
  {
    name: "browser_mouse_hold",
    description: "Press and hold mouse button at coordinates for a specified duration. Use for CAPTCHA 'press and hold' challenges or any interaction requiring sustained mouse press.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string" },
        x: { type: "number", description: "X coordinate" },
        y: { type: "number", description: "Y coordinate" },
        holdMs: { type: "number", description: "Duration to hold in milliseconds (e.g. 3000 for 3 seconds)" },
      },
      required: ["profileId", "x", "y", "holdMs"],
    },
  },
  {
    name: "browser_flow",
    description: "Execute a sequence of browser steps atomically in order with human-like delays between each step. Use this instead of calling individual tools one by one when you need to follow a realistic user flow (e.g. Google → search → click → YouTube → type → search). All steps must be declared upfront — the server executes them sequentially without AI intervention, preventing shortcuts.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string", description: "Profile ID" },
        steps: {
          type: "array",
          description: "Ordered list of steps to execute",
          items: {
            type: "object",
            properties: {
              description: { type: "string", description: "Human-readable description of this step" },
              action: {
                type: "string",
                enum: ["navigate", "click", "type", "key_press", "scroll", "wait_for_element", "scroll_to_element", "extract", "evaluate", "reload", "back", "forward", "delay", "page_info"],
                description: "Action to perform",
              },
              params: { type: "object", description: "Parameters for the action (same as individual tool params)" },
              screenshot: { type: "boolean", description: "Take a screenshot after this step" },
              pauseAfter: { type: "number", description: "Custom delay in ms after this step (overrides auto delay)" },
              skip: { type: "boolean", description: "Skip this step entirely and continue to next (useful for optional intermediate steps)" },
              optional: { type: "boolean", description: "Continue flow even if this step fails instead of halting" },
              fast: { type: "boolean", description: "Use minimal delay (50-150ms) after this step — for shortcut/direct steps that don't need human-like pacing" },
            },
            required: ["description", "action", "params"],
          },
        },
      },
      required: ["profileId", "steps"],
    },
  },

  // ── GPMLogin / GPMGlobal tools ──
  {
    name: "gpm_list_providers",
    description: "List available GPM providers (GPMLogin, GPMGlobal) and their connection status",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "gpm_list_profiles",
    description: "List all profiles from a GPM provider (GPMLogin or GPMGlobal)",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: ["gpmlogin", "gpmglobal"],
          description: "GPM provider to query",
        },
      },
      required: ["provider"],
    },
  },
  {
    name: "gpm_start_profile",
    description: "Start a GPM antidetect browser profile and connect via CDP. Returns profileId for use with browser_* tools.",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: ["gpmlogin", "gpmglobal"],
          description: "GPM provider",
        },
        profileId: { type: "string", description: "GPM profile ID to start" },
      },
      required: ["provider", "profileId"],
    },
  },
  {
    name: "gpm_stop_profile",
    description: "Stop a running GPM antidetect browser profile",
    inputSchema: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: ["gpmlogin", "gpmglobal"],
          description: "GPM provider",
        },
        profileId: { type: "string", description: "GPM profile ID to stop" },
      },
      required: ["provider", "profileId"],
    },
  },
  {
    name: "gpm_connect_existing",
    description: "Connect to an already-running GPM profile by its debugging port. Use when GPM profile was started externally.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string", description: "A unique ID to reference this connection" },
        debugPort: { type: "number", description: "Remote debugging port of the running browser" },
      },
      required: ["profileId", "debugPort"],
    },
  },

  // ── Action Recorder tools ──
  {
    name: "recorder_start",
    description: "Start recording browser actions on a profile. Captures clicks, typing, navigation, scrolls and converts them into replayable workflow steps.",
    inputSchema: {
      type: "object",
      properties: {
        profileId: { type: "string", description: "Profile ID to record (dk-browser or gpm-*)" },
        sessionId: { type: "string", description: "Optional custom session ID" },
      },
      required: ["profileId"],
    },
  },
  {
    name: "recorder_stop",
    description: "Stop recording and get all captured actions",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string", description: "Recording session ID" },
      },
      required: ["sessionId"],
    },
  },
  {
    name: "recorder_pause",
    description: "Pause recording (can be resumed later)",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string", description: "Recording session ID" },
      },
      required: ["sessionId"],
    },
  },
  {
    name: "recorder_resume",
    description: "Resume a paused recording",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string", description: "Recording session ID" },
      },
      required: ["sessionId"],
    },
  },
  {
    name: "recorder_get_actions",
    description: "Get recorded actions from a session (as workflow steps)",
    inputSchema: {
      type: "object",
      properties: {
        sessionId: { type: "string", description: "Recording session ID" },
        format: {
          type: "string",
          enum: ["workflow", "flow", "raw"],
          description: "Output format: 'workflow' for ProfileOS format, 'flow' for dk-browser FlowStep format, 'raw' for raw events (default: workflow)",
        },
      },
      required: ["sessionId"],
    },
  },
  {
    name: "recorder_list_sessions",
    description: "List all recording sessions",
    inputSchema: { type: "object", properties: {} },
  },
];

async function callToolDispatcher(name: string, a: Record<string, unknown>) {
  try {
    if (name.startsWith("ext_")) {
      return await handleBridgeTool(name, a);
    }

    // GPM tools
    if (name.startsWith("gpm_")) {
      return await handleGpmTool(name, a);
    }

    // Recorder tools
    if (name.startsWith("recorder_")) {
      return await handleRecorderTool(name, a);
    }

    switch (name) {
      case "profile_create": {
        const profile = profileManager.createProfile(
          a.id as string,
          a.name as string,
          (a.browser as BrowserType) ?? "chrome",
          a.debuggingPort as number | undefined,
        );
        return { content: [{ type: "text", text: JSON.stringify(profile, null, 2) }] };
      }
      case "browser_list": {
        const browsers = listSupportedBrowsers();
        return { content: [{ type: "text", text: JSON.stringify(browsers, null, 2) }] };
      }

      case "profile_launch": {
        const profile = await profileManager.launchProfile(a.profileId as string);
        return {
          content: [
            {
              type: "text",
              text: `Profile "${profile.name}" launched on port ${profile.debuggingPort}`,
            },
          ],
        };
      }

      case "profile_list": {
        const profiles = profileManager.listProfiles();
        if (profiles.length === 0) {
          return { content: [{ type: "text", text: "No profiles registered yet." }] };
        }
        const text = profiles
          .map(
            (p) =>
              `[${p.status.toUpperCase()}] ${p.id} (${p.name}) — port ${p.debuggingPort}`
          )
          .join("\n");
        return { content: [{ type: "text", text }] };
      }

      case "profile_stop": {
        await profileManager.stopProfile(a.profileId as string);
        return { content: [{ type: "text", text: `Profile "${a.profileId}" stopped.` }] };
      }

      case "browser_navigate": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await navigate(client, {
          profileId: a.profileId as string,
          url: a.url as string,
          waitUntil: (a.waitUntil as "load" | "domcontentloaded" | undefined) ?? "load",
        });
        return {
          content: [{ type: "text", text: `Navigated to ${result.url}` }],
        };
      }

      case "browser_screenshot": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await screenshot(client, {
          profileId: a.profileId as string,
          fullPage: a.fullPage as boolean | undefined,
          selector: a.selector as string | undefined,
        });
        return {
          content: [
            { type: "text", text: `Screenshot captured for profile "${a.profileId}"` },
            { type: "image", data: result.data, mimeType: result.mimeType },
          ],
        };
      }

      case "browser_click": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await click(client, {
          profileId: a.profileId as string,
          selector: a.selector as string | undefined,
          x: a.x as number | undefined,
          y: a.y as number | undefined,
          button: a.button as "left" | "right" | "middle" | undefined,
        });
        return {
          content: [
            {
              type: "text",
              text: `Clicked at (${result.x}, ${result.y}) with ${result.button} button`,
            },
          ],
        };
      }

      case "browser_type": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await typeText(client, {
          profileId: a.profileId as string,
          selector: a.selector as string | undefined,
          text: a.text as string,
          delay: a.delay as number | undefined,
        });
        return {
          content: [{ type: "text", text: `Typed ${result.typed} characters` }],
        };
      }

      case "browser_scroll": {
        const client = await resolveCdpClient(a.profileId as string);
        await scroll(client, {
          profileId: a.profileId as string,
          x: a.x as number | undefined,
          y: a.y as number | undefined,
          deltaX: a.deltaX as number | undefined,
          deltaY: a.deltaY as number | undefined,
        });
        return { content: [{ type: "text", text: "Scrolled" }] };
      }

      case "browser_extract": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await extractContent(client, {
          profileId: a.profileId as string,
          selector: a.selector as string | undefined,
          attribute: a.attribute as string | undefined,
        });
        return {
          content: [{ type: "text", text: String(result.content ?? "(empty)") }],
        };
      }

      case "browser_evaluate": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await evaluateJs(client, a.expression as string);
        return {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }

      case "browser_page_info": {
        const client = await resolveCdpClient(a.profileId as string);
        const info = await getPageInfo(client);
        return {
          content: [{ type: "text", text: JSON.stringify(info, null, 2) }],
        };
      }

      case "browser_run_parallel": {
        const actions = a.actions as ParallelAction[];
        const results = await Promise.allSettled(
          actions.map(async (action) => {
            const client = await resolveCdpClient(action.profileId);
            const actionArgs = { profileId: action.profileId, ...action.params };
            switch (action.method) {
              case "browser_navigate":
                return navigate(client, actionArgs as Parameters<typeof navigate>[1]);
              case "browser_click":
                return click(client, actionArgs as Parameters<typeof click>[1]);
              case "browser_type":
                return typeText(client, actionArgs as Parameters<typeof typeText>[1]);
              case "browser_scroll":
                return scroll(client, actionArgs as Parameters<typeof scroll>[1]);
              case "browser_screenshot":
                return screenshot(client, actionArgs as Parameters<typeof screenshot>[1]);
              case "browser_extract":
                return extractContent(client, actionArgs as Parameters<typeof extractContent>[1]);
              case "browser_page_info":
                return getPageInfo(client);
              default:
                throw new Error(`Unknown parallel action: ${action.method}`);
            }
          })
        );

        const summary = results
          .map((r, i) =>
            r.status === "fulfilled"
              ? `[${actions[i].profileId}] OK: ${JSON.stringify(r.value)}`
              : `[${actions[i].profileId}] ERROR: ${r.reason}`
          )
          .join("\n");

        return { content: [{ type: "text", text: summary }] };
      }

      case "browser_close_tab": {
        const client = await resolveCdpClient(a.profileId as string);
        await closeTab(client);
        return { content: [{ type: "text", text: `Tab closed in profile "${a.profileId}"` }] };
      }

      case "browser_reload": {
        const client = await resolveCdpClient(a.profileId as string);
        await reload(client);
        return { content: [{ type: "text", text: `Page reloaded in profile "${a.profileId}"` }] };
      }

      case "browser_back": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await goBack(client);
        return { content: [{ type: "text", text: `Navigated back to ${result.url}` }] };
      }

      case "browser_forward": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await goForward(client);
        return { content: [{ type: "text", text: `Navigated forward to ${result.url}` }] };
      }

      case "browser_key_press": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await keyPress(client, {
          profileId: a.profileId as string,
          key: a.key as string,
        });
        return { content: [{ type: "text", text: `Pressed key "${result.key}" in profile "${a.profileId}"` }] };
      }

      case "browser_wait_for_element": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await waitForElement(client, {
          profileId: a.profileId as string,
          selector: a.selector as string,
          timeout: a.timeout as number | undefined,
        });
        return { content: [{ type: "text", text: `Element "${result.selector}" found after ${result.elapsed}ms` }] };
      }

      case "browser_scroll_to_element": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await scrollToElement(client, {
          profileId: a.profileId as string,
          selector: a.selector as string,
        });
        return { content: [{ type: "text", text: `Scrolled to "${result.scrolledTo}" at (${result.x}, ${result.y})` }] };
      }

      case "browser_get_cookies": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await getCookies(client, {
          profileId: a.profileId as string,
          urls: a.urls as string[] | undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify(result.cookies, null, 2) }] };
      }

      case "browser_set_cookies": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await setCookies(client, {
          profileId: a.profileId as string,
          cookies: a.cookies as Array<{ name: string; value: string; domain?: string; path?: string; httpOnly?: boolean; secure?: boolean; sameSite?: "Strict" | "Lax" | "None"; expires?: number }>,
        });
        return { content: [{ type: "text", text: `Set ${result.set} cookies in profile "${a.profileId}"` }] };
      }

      case "browser_drag": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await drag(client, {
          profileId: a.profileId as string,
          fromSelector: a.fromSelector as string | undefined,
          toSelector: a.toSelector as string | undefined,
          fromX: a.fromX as number | undefined,
          fromY: a.fromY as number | undefined,
          toX: a.toX as number | undefined,
          toY: a.toY as number | undefined,
          steps: a.steps as number | undefined,
        });
        return { content: [{ type: "text", text: `Dragged from (${result.fromX}, ${result.fromY}) to (${result.toX}, ${result.toY})` }] };
      }

      case "browser_file_upload": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await fileUpload(client, {
          profileId: a.profileId as string,
          selector: a.selector as string,
          filePaths: a.filePaths as string[],
        });
        return { content: [{ type: "text", text: `Uploaded ${result.uploaded} file(s) to "${a.selector}"` }] };
      }

      case "browser_select_dropdown": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await selectDropdown(client, {
          profileId: a.profileId as string,
          selector: a.selector as string,
          value: a.value as string | undefined,
          label: a.label as string | undefined,
          index: a.index as number | undefined,
        });
        return { content: [{ type: "text", text: `Selected "${result.selected}" in dropdown "${result.selector}"` }] };
      }

      case "browser_switch_to_frame": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await switchToFrame(client, {
          profileId: a.profileId as string,
          selector: a.selector as string | undefined,
          frameId: a.frameId as string | undefined,
          name: a.name as string | undefined,
          url: a.url as string | undefined,
        });
        return { content: [{ type: "text", text: `Switched to frame ${result.frameId}` }] };
      }

      case "browser_switch_to_main": {
        const client = await resolveCdpClient(a.profileId as string);
        await switchToMainFrame(client);
        return { content: [{ type: "text", text: `Switched back to main frame` }] };
      }

      case "browser_accept_alert": {
        const client = await resolveCdpClient(a.profileId as string);
        await acceptAlert(client);
        return { content: [{ type: "text", text: `Alert accepted in profile "${a.profileId}"` }] };
      }

      case "browser_dismiss_alert": {
        const client = await resolveCdpClient(a.profileId as string);
        await dismissAlert(client);
        return { content: [{ type: "text", text: `Alert dismissed in profile "${a.profileId}"` }] };
      }

      case "browser_delay": {
        const ms = a.ms as number;
        await delay(ms);
        return { content: [{ type: "text", text: `Waited ${ms}ms` }] };
      }

      case "browser_set_variable": {
        const result = await setVariable(a.key as string, a.value);
        return { content: [{ type: "text", text: `Variable "${result.key}" set` }] };
      }

      case "browser_get_variable": {
        const result = await getVariable(a.key as string);
        return { content: [{ type: "text", text: JSON.stringify(result.value, null, 2) }] };
      }

      case "slash_help": {
        const helpText = getHelp(a.command as string | undefined);
        return { content: [{ type: "text", text: helpText }] };
      }

      case "browser_status": {
        const profiles = profileManager.listProfiles();
        const running = profiles.filter((p) => p.status === "running");
        const mem = process.memoryUsage();
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  bridge: bridge.isConnected ? "connected" : "disconnected",
                  profiles: { total: profiles.length, running: running.length },
                  memory: { heapMB: Math.round(mem.heapUsed / 1024 / 1024), rssMB: Math.round(mem.rss / 1024 / 1024) },
                  session: executionLogger.getLastError() ? "has_errors" : "ok",
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      case "browser_retry": {
        const lastError = executionLogger.getLastError();
        if (!lastError) return { content: [{ type: "text", text: "No errors to retry." }] };

        const heal = selfHealer.diagnose(lastError.step.error!, lastError.step.params);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  lastError: lastError.step.error,
                  diagnosis: heal,
                  suggestion: heal.action === "retry_with_fallback"
                    ? `Thử lại với selector: ${heal.fallbackSelector}`
                    : heal.action === "wait_and_retry"
                      ? `Đợi ${heal.waitMs}ms rồi thử lại`
                      : heal.message,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      case "execution_history": {
        const limit = (a.limit as number) ?? 10;
        const history = executionLogger.getHistory(limit);
        return { content: [{ type: "text", text: JSON.stringify(history, null, 2) }] };
      }

      case "execution_clear": {
        executionLogger.startSession();
        return { content: [{ type: "text", text: "Session cleared." }] };
      }

      case "browser_broadcast": {
        const method = a.method as string;
        const params = (a.params as Record<string, unknown>) ?? {};
        const runningProfiles = profileManager.listProfiles().filter((p) => p.status === "running");

        const results = await Promise.allSettled(
          runningProfiles.map(async (p) => {
            const client = await resolveCdpClient(p.id);
            const actionArgs = { profileId: p.id, ...params };
            switch (method) {
              case "browser_navigate": return navigate(client, actionArgs as Parameters<typeof navigate>[1]);
              case "browser_screenshot": return screenshot(client, actionArgs as Parameters<typeof screenshot>[1]);
              case "browser_reload": return reload(client);
              case "browser_close_tab": return closeTab(client);
              default: throw new Error(`Broadcast not supported for: ${method}`);
            }
          }),
        );

        const summary = results.map((r, i) =>
          r.status === "fulfilled"
            ? `[${runningProfiles[i].id}] OK`
            : `[${runningProfiles[i].id}] ERROR: ${r.reason}`,
        ).join("\n");

        return { content: [{ type: "text", text: `Broadcast "${method}" to ${runningProfiles.length} profiles:\n${summary}` }] };
      }

      case "profile_health": {
        const profileId = a.profileId as string | undefined;
        if (profileId) {
          const profile = profileManager.getProfile(profileId);
          if (!profile) throw new Error(`Profile "${profileId}" not found`);
          const client = profileManager.cdpClients.get(profileId);
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    id: profile.id,
                    name: profile.name,
                    browser: profile.browserType,
                    status: profile.status,
                    port: profile.debuggingPort,
                    cdpConnected: client?.connected ?? false,
                  },
                  null,
                  2,
                ),
              },
            ],
          };
        }

        const all = profileManager.listProfiles().map((p) => ({
          id: p.id,
          name: p.name,
          browser: p.browserType,
          status: p.status,
          port: p.debuggingPort,
          cdpConnected: profileManager.cdpClients.get(p.id)?.connected ?? false,
        }));

        return { content: [{ type: "text", text: JSON.stringify(all, null, 2) }] };
      }

      case "browser_checkpoint": {
        const client = await resolveCdpClient(a.profileId as string);
        const info = await getPageInfo(client);
        const cookieResult = await getCookies(client, { profileId: a.profileId as string });
        const vars = executionLogger.getAllVariables();

        await errorRecovery.saveCheckpoint(
          a.profileId as string,
          info.url,
          cookieResult.cookies,
          {},
          vars,
          executionLogger.getHistory(1)[0] ? 0 : 0,
        );

        return { content: [{ type: "text", text: `Checkpoint saved at ${info.url}` }] };
      }

      case "browser_restore": {
        const cp = errorRecovery.getCheckpoint(a.profileId as string);
        if (!cp) return { content: [{ type: "text", text: "No checkpoint found." }] };

        const client = await resolveCdpClient(a.profileId as string);
        await navigate(client, { profileId: a.profileId as string, url: cp.url });
        if (cp.cookies && Array.isArray(cp.cookies) && cp.cookies.length > 0) {
          await setCookies(client, { profileId: a.profileId as string, cookies: cp.cookies as never[] });
        }
        for (const [k, v] of Object.entries(cp.variables)) {
          executionLogger.setVariable(k, v);
        }

        return { content: [{ type: "text", text: `Restored to ${cp.url}` }] };
      }

      case "data_export": {
        const format = (a.format as string) ?? "json";
        const outputPath = a.outputPath as string | undefined;
        const data = dataPipeline.export(format as "json" | "csv" | "jsonl", outputPath);
        return {
          content: [
            {
              type: "text",
              text: outputPath
                ? `Exported ${dataPipeline.count} rows to ${outputPath}`
                : data.slice(0, 2000),
            },
          ],
        };
      }

      case "data_clear": {
        dataPipeline.clear();
        return { content: [{ type: "text", text: "Data pipeline cleared." }] };
      }

      case "schedule_add": {
        taskScheduler.addTask({
          id: a.id as string,
          cron: a.cron as string,
          recipe: a.recipe as string,
          vars: a.vars as Record<string, unknown> | undefined,
          enabled: true,
        });
        return { content: [{ type: "text", text: `Scheduled "${a.id}": ${a.cron} → ${a.recipe}` }] };
      }

      case "schedule_list": {
        const tasks = taskScheduler.listTasks();
        return { content: [{ type: "text", text: JSON.stringify(tasks, null, 2) }] };
      }

      case "schedule_remove": {
        taskScheduler.removeTask(a.id as string);
        return { content: [{ type: "text", text: `Removed schedule "${a.id}"` }] };
      }

      case "network_block": {
        networkInterceptor.addRule({
          pattern: a.pattern as string,
          type: "block",
        });
        return { content: [{ type: "text", text: `Blocked: ${a.pattern}` }] };
      }

      case "network_mock": {
        networkInterceptor.addRule({
          pattern: a.pattern as string,
          type: "mock",
          mockResponse: {
            status: (a.status as number) ?? 200,
            body: a.body as string,
          },
        });
        return { content: [{ type: "text", text: `Mocked: ${a.pattern} → ${(a.status as number) ?? 200}` }] };
      }

      case "network_unblock": {
        networkInterceptor.removeRule(a.pattern as string);
        return { content: [{ type: "text", text: `Unblocked: ${a.pattern}` }] };
      }

      case "network_list": {
        const rules = networkInterceptor.getRules();
        return { content: [{ type: "text", text: JSON.stringify(rules, null, 2) }] };
      }

      case "device_emulate": {
        const client = await resolveCdpClient(a.profileId as string);
        const device = getDevicePreset(a.device as string);
        if (!device) throw new Error(`Unknown device: ${a.device}. Use device_list to see options.`);

        // Set viewport metrics (page-level emulation)
        await client.send("Emulation.setDeviceMetricsOverride", {
          width: device.width,
          height: device.height,
          deviceScaleFactor: device.deviceScaleFactor,
          mobile: device.mobile,
        });
        if (device.userAgent) {
          await client.send("Emulation.setUserAgentOverride", { userAgent: device.userAgent });
        }
        // Resize the actual browser window via Browser.setWindowBounds (CDP)
        let windowResized = false;
        try {
          // Get targetId from current target info
          const targetInfo = await client.send("Target.getTargetInfo", {}) as { targetInfo: { targetId: string } };
          const { windowId } = await client.send("Browser.getWindowForTarget", {
            targetId: targetInfo.targetInfo.targetId,
          }) as { windowId: number };
          // First set to normal state, then resize
          await client.send("Browser.setWindowBounds", {
            windowId,
            bounds: { windowState: "normal" },
          });
          await client.send("Browser.setWindowBounds", {
            windowId,
            bounds: { left: 0, top: 0, width: device.width, height: device.height + 88 },
          });
          windowResized = true;
        } catch {
          // ignore — viewport emulation still applies
        }
        return { content: [{ type: "text", text: `Emulating ${device.name} (${device.width}x${device.height})${windowResized ? " — window resized ✅" : " — viewport only"}` }] };
      }

      case "window_layout": {
        const layout = (a.layout as WindowLayout) ?? "grid";
        const screenW = (a.screenWidth as number) ?? 2560;
        const screenH = (a.screenHeight as number) ?? 1440;
        const profileIds = a.profileIds
          ? (a.profileIds as string[])
          : profileManager.listProfiles().filter(p => p.status === "running").map(p => p.id);

        if (profileIds.length === 0) return { content: [{ type: "text", text: "No running profiles to arrange." }] };

        const positions = calculateLayout(profileIds.length, layout, screenW, screenH);
        const results: string[] = [];

        for (let i = 0; i < profileIds.length; i++) {
          const pid = profileIds[i];
          const bounds = positions[i];
          try {
            const client = await resolveCdpClient(pid);
            const targetInfo = await client.send("Target.getTargetInfo", {}) as { targetInfo: { targetId: string } };
            const { windowId } = await client.send("Browser.getWindowForTarget", {
              targetId: targetInfo.targetInfo.targetId,
            }) as { windowId: number };
            await client.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
            await client.send("Browser.setWindowBounds", {
              windowId,
              bounds: { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height },
            });
            results.push(`✅ [${pid}] → (${bounds.left},${bounds.top}) ${bounds.width}×${bounds.height}`);
          } catch (e) {
            results.push(`❌ [${pid}] failed: ${e instanceof Error ? e.message : e}`);
          }
        }

        return { content: [{ type: "text", text: `Layout "${layout}" applied to ${profileIds.length} profiles:\n\n${results.join("\n")}` }] };
      }

      case "device_list": {
        const devices = listDevicePresets();
        return { content: [{ type: "text", text: JSON.stringify(devices, null, 2) }] };
      }

      case "template_list": {
        const templates = listTemplates(a.category as string | undefined);
        const summary = templates.map((t) => ({
          name: t.name,
          description: t.description,
          category: t.category,
          requiredVars: t.requiredVars,
          steps: t.steps.length,
        }));
        return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }] };
      }

      case "template_use": {
        const template = getTemplate(a.name as string);
        if (!template) throw new Error(`Unknown template: ${a.name}. Use template_list to see options.`);

        const saveAs = a.saveAs as string;
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  template: template.name,
                  description: template.description,
                  saveAs,
                  requiredVars: template.requiredVars,
                  steps: template.steps,
                  usage: `Run with: /task ${saveAs} --vars '{"email":"...","password":"..."}'`,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      case "ai_prompt": {
        const prompt = a.prompt as string;
        const saveAs = a.saveAs as string | undefined;
        const ctx = executionLogger.getAllVariables();
        const result = await aiInjector.execute(prompt, ctx);
        if (saveAs) executionLogger.setVariable(saveAs, result);
        return { content: [{ type: "text", text: result }] };
      }

      case "team_share": {
        const result = await teamSharing.shareRecipe(
          a.name as string,
          (a.description as string) ?? "",
          a.steps as unknown[],
          (a.author as string) ?? "anonymous",
        );
        return { content: [{ type: "text", text: result }] };
      }

      case "team_list": {
        const recipes = await teamSharing.listSharedRecipes();
        return { content: [{ type: "text", text: JSON.stringify(recipes, null, 2) }] };
      }

      case "team_download": {
        const recipe = await teamSharing.downloadRecipe(a.id as string);
        if (!recipe) return { content: [{ type: "text", text: "Recipe not found" }] };
        return { content: [{ type: "text", text: JSON.stringify(recipe, null, 2) }] };
      }

      case "image_search": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await imageSearch.findBySelector(
          client,
          a.templateSelector as string,
          a.searchSelector as string | undefined,
        );
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
      }

      case "workflow_builder": {
        const builderPath = "/Users/longx/ExtenWindsurf/cascade-browser-control/workflow-builder.html";
        return { content: [{ type: "text", text: `Open in browser: file://${builderPath}` }] };
      }

      case "captcha_ai_config": {
        const provider = a.provider as AIProvider;
        const defaults = AI_PROVIDER_DEFAULTS[provider];
        const cfg = {
          provider,
          apiKey: a.apiKey as string | undefined,
          model: (a.model as string) || defaults.model,
          baseUrl: (a.baseUrl as string) || defaults.baseUrl,
          timeout: a.timeout as number | undefined,
        };
        saveAIConfig(cfg);
        const keyDisplay = cfg.apiKey ? `...${cfg.apiKey.slice(-6)}` : "(none — local)";
        return { content: [{ type: "text", text: [
          `✅ CAPTCHA AI config saved`,
          `   Provider : ${cfg.provider}`,
          `   Model    : ${cfg.model}`,
          `   API Key  : ${keyDisplay}`,
          cfg.baseUrl ? `   Base URL : ${cfg.baseUrl}` : "",
          ``,
          `Sử dụng: captcha_solve <profileId>`,
        ].filter(Boolean).join("\n") }] };
      }

      case "captcha_config": {
        const cfg = {
          backend: a.backend as CaptchaBackend,
          apiKey: a.apiKey as string,
          timeout: a.timeout as number | undefined,
        };
        saveCaptchaConfig(cfg);
        return { content: [{ type: "text", text: `✅ CAPTCHA config saved: backend=${cfg.backend}, key=...${(cfg.apiKey as string).slice(-6)}` }] };
      }

      case "captcha_detect": {
        const client = await resolveCdpClient(a.profileId as string);
        const detected = await detectCaptcha(client);
        return { content: [{ type: "text", text: [
          `CAPTCHA detection result:`,
          `  Type:    ${detected.type}`,
          `  SiteKey: ${detected.siteKey || "(none)"}`,
          `  Action:  ${detected.action || "(none)"}`,
          detected.type === "none" ? "  → No CAPTCHA found on page" : `  → Use captcha_solve to resolve`,
        ].join("\n") }] };
      }

      case "captcha_solve": {
        const client = await resolveCdpClient(a.profileId as string);
        const pageInfo = await client.send("Runtime.evaluate", {
          expression: "location.href",
          returnByValue: true,
        }) as { result: { value: string } };
        const pageUrl = pageInfo.result.value;

        const aiCfg = loadAIConfig();
        const paidCfg = loadCaptchaConfig();

        // Priority: AI vision → Paid API → autoclick fallback
        if (aiCfg && !a.forceApi) {
          const detected = await detectCaptcha(client);
          if (detected.type === "none") {
            return { content: [{ type: "text", text: "✅ Không tìm thấy CAPTCHA trên trang" }] };
          }
          const result = await solveWithAI(client, detected);
          return { content: [{ type: "text", text: [
            result.solved ? "✅ CAPTCHA solved (AI Vision)" : "⚠️  CAPTCHA solve attempted",
            `   Type     : ${result.type}`,
            `   Method   : ${result.method}`,
            result.provider ? `   AI       : ${result.provider} / ${result.model}` : "",
            result.token ? `   OCR text : ${result.token}` : "",
            !result.solved ? "\n💡 Thử lại hoặc configure captcha_ai_config với model mạnh hơn" : "",
          ].filter(Boolean).join("\n") }] };
        }

        // Fallback to paid API
        const result = await solveCaptcha(client, pageUrl, { forceBackend: a.forceApi as boolean });
        return { content: [{ type: "text", text: [
          `✅ CAPTCHA solved`,
          `   Type    : ${result.type}`,
          `   Method  : ${result.method}${result.backend ? ` (${result.backend})` : ""}`,
          result.token ? `   Token   : ...${result.token.slice(-20)}` : "",
          result.method === "none" ? "   → Không tìm thấy CAPTCHA" : "",
          !paidCfg && !aiCfg && result.type !== "none" && result.type !== "checkbox"
            ? "\n💡 Dùng captcha_ai_config để bật AI solver (Gemini free)" : "",
        ].filter(Boolean).join("\n") }] };
      }

      case "fingerprint_apply": {
        const client = await resolveCdpClient(a.profileId as string);
        const fpPlatform = a.platform as FingerprintPlatform | undefined;
        if (a.reset) fingerprintManager.reset(a.profileId as string, fpPlatform ?? "auto");
        const fp = await fingerprintManager.inject(client, a.profileId as string, fpPlatform);
        return { content: [{ type: "text", text: [
          `✅ Fingerprint applied to [${fp.profileId}]`,
          `   UA: ${fp.userAgent.slice(0, 70)}...`,
          `   Platform: ${fp.platform} | CPU: ${fp.hardwareConcurrency} cores | RAM: ${fp.deviceMemory}GB`,
          `   Screen: ${fp.screen.width}×${fp.screen.height} @ ${fp.screen.pixelRatio}x`,
          `   WebGL: ${fp.webgl.unmaskedRenderer}`,
          `   Canvas seed: ${fp.canvasSeed} | Audio drift: ${fp.audioDrift.toFixed(5)}`,
          `   Rect jitter: ${fp.rectJitter.toFixed(4)}px | Perf offset: ${fp.perfOffset.toFixed(1)}ms`,
          `   Fonts exposed: ${fp.fonts.length}`,
        ].join("\n") }] };
      }

      case "fingerprint_info": {
        const fp = fingerprintManager.get(a.profileId as string);
        return { content: [{ type: "text", text: JSON.stringify(fp, null, 2) }] };
      }

      case "fingerprint_reset": {
        const fp = fingerprintManager.reset(a.profileId as string, (a.platform as FingerprintPlatform) ?? "auto");
        return { content: [{ type: "text", text: `🔄 New fingerprint generated for [${fp.profileId}]\nWebGL: ${fp.webgl.unmaskedRenderer}\nPlatform: ${fp.platform}` }] };
      }

      case "capability_request": {
        const proposal = capabilityManager.propose({
          title: a.title as string,
          problem: a.problem as string,
          solution: a.solution as string,
          toolName: a.toolName as string,
          toolDescription: a.toolDescription as string,
          implementation: a.implementation as string,
          effort: (a.effort as "small" | "medium" | "large") ?? "small",
        });
        return { content: [{ type: "text", text: capabilityManager.formatProposal(proposal) }] };
      }

      case "capability_approve": {
        const p = capabilityManager.approve(a.id as string);
        if (!p) return { content: [{ type: "text", text: `Proposal "${a.id}" not found.` }] };
        return {
          content: [{
            type: "text",
            text: `✅ Proposal "${p.title}" APPROVED.\n\nTiến hành implement tool \`${p.toolName}\` ngay bây giờ.`,
          }],
        };
      }

      case "capability_reject": {
        const p = capabilityManager.reject(a.id as string);
        if (!p) return { content: [{ type: "text", text: `Proposal "${a.id}" not found.` }] };
        return { content: [{ type: "text", text: `❌ Proposal "${p.title}" rejected.` }] };
      }

      case "capability_list": {
        const status = a.status as "pending" | "approved" | "rejected" | undefined;
        const list = capabilityManager.list(status);
        if (list.length === 0) {
          return { content: [{ type: "text", text: `Không có proposal nào${status ? ` (${status})` : ""}.` }] };
        }
        const text = list.map((p) => {
          const icon = p.status === "pending" ? "⏳" : p.status === "approved" ? "✅" : "❌";
          return `${icon} [${p.id}] ${p.title} — ${p.toolName} (${p.effort})`;
        }).join("\n");
        return { content: [{ type: "text", text: `Capability proposals:\n\n${text}` }] };
      }

      case "browser_mouse_hold": {
        const client = await resolveCdpClient(a.profileId as string);
        const result = await mouseHold(client, {
          x: a.x as number,
          y: a.y as number,
          holdMs: a.holdMs as number,
        });
        return { content: [{ type: "text", text: `Held mouse at (${result.x}, ${result.y}) for ${result.holdMs}ms` }] };
      }

      case "browser_flow": {
        const client = await resolveCdpClient(a.profileId as string);
        const steps = a.steps as FlowStep[];
        const results = await executeFlow(client, a.profileId as string, steps);

        const summary = results.map((r) => {
          const icon = r.status === "ok" ? "✅" : r.status === "skipped" ? "⏭️" : "❌";
          const timing = r.status !== "skipped" ? ` (${r.durationMs}ms)` : "";
          return `${icon} Step ${r.step}: ${r.description}${timing}${r.error ? ` — ${r.error}` : ""}`;
        }).join("\n");

        const ok = results.filter(r => r.status === "ok").length;
        const skipped = results.filter(r => r.status === "skipped").length;
        const header = skipped > 0
          ? `Flow: ${ok} ok, ${skipped} skipped, ${results.filter(r => r.status === "error").length} error (of ${steps.length} steps)`
          : `Flow completed ${ok}/${steps.length} steps`;

        const content: Array<{ type: string; text?: string; data?: string; mimeType?: string }> = [
          { type: "text", text: `${header}:\n\n${summary}` },
        ];

        // Attach screenshots from steps that requested them
        for (const r of results) {
          if (r.screenshot) {
            content.push({ type: "text", text: `📸 Screenshot after step ${r.step}: ${r.description}` });
            content.push({ type: "image", data: r.screenshot, mimeType: "image/png" });
          }
        }

        return { content };
      }

      // ── Lighthouse Audits ──────────────────────────────────────────────────
      case "lighthouse_audit": {
        const report = await runLighthouseAudit({
          url: a.url as string,
          categories: (a.categories as AuditCategory[] | undefined) ?? ["all"],
          debuggingPort: a.debuggingPort as number | undefined,
          timeout: a.timeout as number | undefined,
        });
        return { content: [{ type: "text", text: report }] };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `Error: ${message}` }],
      isError: true,
    };
  }
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  return callToolDispatcher(name, (args ?? {}) as Record<string, unknown>);
});

// ── Extension Bridge Tool Handlers ──────────────────────────────────────────

async function handleBridgeTool(name: string, a: Record<string, unknown>) {
  switch (name) {
    case "ext_status": {
      const ok = bridge.isConnected;
      return {
        content: [
          {
            type: "text",
            text: ok
              ? `✓ DK Browser extension is connected (ws://127.0.0.1:${bridge.port})`
              : `✗ Extension NOT connected. Load DK Browser extension in Chrome, then reload the extension.`,
          },
        ],
      };
    }

    case "ext_tabs_list": {
      const tabs = (await bridge.send("tabs.query", { currentWindow: false })) as Array<{
        id: number;
        url: string;
        title: string;
        windowId: number;
        active: boolean;
        status: string;
      }>;
      if (!tabs || tabs.length === 0) {
        return { content: [{ type: "text", text: "No tabs found" }] };
      }
      const text = tabs
        .map(
          (t) =>
            `[tabId:${t.id}] [winId:${t.windowId}]${t.active ? " ★" : "  "} ${t.title ?? "(no title)"} — ${t.url ?? ""}`
        )
        .join("\n");
      return { content: [{ type: "text", text: `${tabs.length} tab(s):\n\n${text}` }] };
    }

    case "ext_screenshot": {
      const tabId = a.tabId as number;
      const dataUrl = (await bridge.send("tabs.captureVisibleTab", { tabId })) as string;
      const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, "");
      return {
        content: [
          { type: "text", text: `Screenshot of tab ${tabId}` },
          { type: "image", data: base64, mimeType: "image/png" },
        ],
      };
    }

    case "ext_navigate": {
      await bridge.send("tabs.update", { tabId: a.tabId, url: a.url });
      // Wait for navigation to start then complete
      await new Promise(r => setTimeout(r, 800));
      try {
        await bridge.send("tabs.waitForLoad", { tabId: a.tabId, timeout: 25000 });
        await new Promise(r => setTimeout(r, 1000));
      } catch {}
      const navTab = await bridge.send("tabs.get", { tabId: a.tabId }) as { url?: string; title?: string };
      return { content: [{ type: "text", text: `Navigated tab ${a.tabId} to ${navTab?.url ?? a.url}` }] };
    }

    case "ext_click": {
      const result = await bridge.send("scripting.click", {
        tabId: a.tabId,
        selector: a.selector,
      });
      return { content: [{ type: "text", text: `Clicked "${a.selector}" in tab ${a.tabId}: ${JSON.stringify(result)}` }] };
    }

    case "ext_type": {
      await bridge.send("scripting.type", {
        tabId: a.tabId,
        selector: a.selector,
        text: a.text,
      });
      return { content: [{ type: "text", text: `Typed in tab ${a.tabId}` }] };
    }

    case "ext_extract": {
      const content = await bridge.send("scripting.extract", {
        tabId: a.tabId,
        selector: a.selector,
      });
      return { content: [{ type: "text", text: String(content) }] };
    }

    case "ext_new_tab": {
      const tab = await bridge.send("tabs.create", {
        url: a.url ?? "about:blank",
        windowId: a.windowId,
      });
      return { content: [{ type: "text", text: `New tab created: ${JSON.stringify(tab)}` }] };
    }

    case "ext_cursor_move": {
      await bridge.send("cursor.move", { tabId: a.tabId, x: a.x, y: a.y, animate: a.animate });
      return { content: [{ type: "text", text: `Cursor moving to (${a.x}, ${a.y}) in tab ${a.tabId}` }] };
    }

    case "ext_cursor_click": {
      const result = await bridge.send("cursor.click", {
        tabId: a.tabId, x: a.x, y: a.y, selector: a.selector,
      });
      return { content: [{ type: "text", text: `Cursor clicked at (${a.x}, ${a.y}): ${JSON.stringify(result)}` }] };
    }

    case "ext_cursor_hide": {
      await bridge.send("cursor.hide", { tabId: a.tabId });
      return { content: [{ type: "text", text: `Cursor hidden in tab ${a.tabId}` }] };
    }

    case "ext_cursor_highlight": {
      await bridge.send("cursor.highlight", {
        tabId: a.tabId, selector: a.selector, duration: a.duration,
      });
      return { content: [{ type: "text", text: `Highlighted "${a.selector}" in tab ${a.tabId}` }] };
    }

    case "ext_wait_for_load": {
      const wTabId  = a.tabId as number;
      const wTimeout = (a.timeout as number | undefined) ?? 30000;
      const extraMs  = (a.extraMs as number | undefined) ?? 1500;
      let result: Record<string, unknown>;
      try {
        result = await bridge.send("tabs.waitForLoad", { tabId: wTabId, timeout: wTimeout }) as Record<string, unknown>;
      } catch {
        // Fallback: poll tabs.get
        const deadline = Date.now() + wTimeout;
        let status = "unknown";
        while (Date.now() < deadline) {
          try {
            const t = await bridge.send("tabs.get", { tabId: wTabId }) as { status?: string };
            status = t?.status ?? "unknown";
            if (status === "complete") break;
          } catch {}
          await new Promise(r => setTimeout(r, 500));
        }
        result = { ok: status === "complete", status };
      }
      if ((result as { ok?: boolean }).ok) {
        await new Promise(r => setTimeout(r, extraMs));
        const pageInfo = await bridge.send("scripting.readyState", { tabId: wTabId }).catch(() => "unknown");
        return { content: [{ type: "text", text: `Tab ${wTabId} loaded. readyState: ${pageInfo}` }] };
      }
      return { content: [{ type: "text", text: `Tab ${wTabId} load timeout after ${wTimeout}ms` }], isError: true };
    }

    case "ext_find_element": {
      const fTabId = a.tabId as number;
      const selectors = a.selectors as string[];
      const timeout = (a.timeout as number | undefined) ?? 8000;
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        const r = await bridge.send("scripting.querySelector", {
          tabId: fTabId, selectors,
        }) as { found: boolean; selector?: string; cx?: number; cy?: number; rect?: unknown };
        if (r?.found) {
          return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
        }
        await new Promise(r2 => setTimeout(r2, 300));
      }
      return {
        content: [{ type: "text", text: `Element not found after ${timeout}ms. Tried: ${selectors.join(", ")}` }],
        isError: true,
      };
    }

    case "ext_type_native": {
      await bridge.send("scripting.typeNative", {
        tabId: a.tabId, selector: a.selector, text: a.text,
      });
      return { content: [{ type: "text", text: `Typed "${a.text}" into ${a.selector ?? "activeElement"} in tab ${a.tabId}` }] };
    }

    case "ext_press_enter": {
      await bridge.send("scripting.pressEnter", {
        tabId: a.tabId, selector: a.selector,
      });
      return { content: [{ type: "text", text: `Pressed Enter in tab ${a.tabId}` }] };
    }

    case "ext_page_info": {
      const info = await bridge.send("scripting.querySelector", {
        tabId: a.tabId,
        selectors: ["html"],
      }).catch(() => null);
      const tab = await bridge.send("tabs.get", { tabId: a.tabId }) as { url?: string; title?: string; status?: string };
      return { content: [{ type: "text", text: JSON.stringify({ url: tab?.url, title: tab?.title, status: tab?.status }, null, 2) }] };
    }

    case "ext_scroll": {
      await bridge.send("scripting.scroll", {
        tabId: a.tabId,
        deltaX: (a.deltaX as number) ?? 0,
        deltaY: (a.deltaY as number) ?? 0,
      });
      return { content: [{ type: "text", text: `Scrolled tab ${a.tabId} by (${a.deltaX ?? 0}, ${a.deltaY})px` }] };
    }

    // ── Recipe system ─────────────────────────────────────────────────────────

    case "ext_recipe_save": {
      const result = await bridge.send("recipe.save", {
        name: a.name, description: a.description, steps: a.steps,
      }) as { name: string; steps: number };
      return {
        content: [{ type: "text", text: `✓ Recipe "${result.name}" saved (${result.steps} steps). Run it anytime with ext_recipe_run.` }],
      };
    }

    case "ext_recipe_run": {
      const result = await bridge.send("recipe.run", {
        name: a.name, vars: a.vars,
      }) as { ok: boolean; steps: number; log: Array<{step: string; ok: boolean; error?: string}> };
      const summary = result.log.map(l => `  ${l.ok ? "✓" : "✗"} ${l.step}${l.error ? ": " + l.error : ""}`).join("\n");
      return {
        content: [{ type: "text", text: `Recipe "${a.name}" completed (${result.steps} steps):\n${summary}` }],
      };
    }

    case "ext_recipe_list": {
      const recipes = await bridge.send("recipe.list", {}) as Array<{name: string; description: string; steps: number; createdAt: string}>;
      if (!recipes || recipes.length === 0) {
        return { content: [{ type: "text", text: "No recipes saved yet. Use ext_recipe_save to create one." }] };
      }
      const text = recipes.map(r =>
        `📋 ${r.name} (${r.steps} steps) — ${r.description || "(no description)"}\n   Created: ${r.createdAt}`
      ).join("\n\n");
      return { content: [{ type: "text", text: `${recipes.length} recipe(s):\n\n${text}` }] };
    }

    case "ext_recipe_get": {
      const recipe = await bridge.send("recipe.get", { name: a.name }) as {name: string; description: string; steps: unknown[]};
      return { content: [{ type: "text", text: JSON.stringify(recipe, null, 2) }] };
    }

    case "ext_recipe_delete": {
      await bridge.send("recipe.delete", { name: a.name });
      return { content: [{ type: "text", text: `Deleted recipe "${a.name}"` }] };
    }

    case "ext_recipe_export": {
      const recipe = await bridge.send("recipe.get", { name: a.name }) as {name: string; description: string; steps: unknown[]};
      const fs = await import("fs/promises");
      await fs.writeFile(a.filePath as string, JSON.stringify(recipe, null, 2), "utf-8");
      return { content: [{ type: "text", text: `Recipe "${a.name}" exported to ${a.filePath}` }] };
    }

    case "ext_recipe_import": {
      const fs = await import("fs/promises");
      const raw = await fs.readFile(a.filePath as string, "utf-8");
      const recipe = JSON.parse(raw) as {name: string; description?: string; steps: unknown[]};
      const result = await bridge.send("recipe.save", {
        name: recipe.name, description: recipe.description, steps: recipe.steps,
      }) as { name: string; steps: number };
      return { content: [{ type: "text", text: `Recipe "${result.name}" imported (${result.steps} steps)` }] };
    }

    // ── Navigation extras ────────────────────────────────────────────────────
    case "ext_close_tab":    { await bridge.send("tabs.close",   { tabId: a.tabId }); return { content: [{ type: "text", text: `Closed tab ${a.tabId}` }] }; }
    case "ext_back":         { await bridge.send("tabs.back",    { tabId: a.tabId }); return { content: [{ type: "text", text: `Navigated back in tab ${a.tabId}` }] }; }
    case "ext_forward":      { await bridge.send("tabs.forward", { tabId: a.tabId }); return { content: [{ type: "text", text: `Navigated forward in tab ${a.tabId}` }] }; }
    case "ext_reload":       { await bridge.send("tabs.reload",  { tabId: a.tabId, bypassCache: a.bypassCache }); return { content: [{ type: "text", text: `Reloaded tab ${a.tabId}` }] }; }
    case "ext_get_url":      { const r = await bridge.send("tabs.getUrl", { tabId: a.tabId }) as { url: string; title: string }; return { content: [{ type: "text", text: JSON.stringify(r) }] }; }
    case "ext_wait_url_changed": {
      const r = await bridge.send("tabs.waitUrlChanged", { tabId: a.tabId, timeout: a.timeout }) as { ok: boolean; url: string };
      return { content: [{ type: "text", text: r.ok ? `URL changed to: ${r.url}` : `Timeout — URL unchanged` }] };
    }

    // ── Element ops ──────────────────────────────────────────────────────────
    case "ext_wait_element": {
      const r = await bridge.send("scripting.waitElement", { tabId: a.tabId, selector: a.selector, timeout: a.timeout, frameId: a.frameId }) as { found: boolean; cx?: number; cy?: number };
      return { content: [{ type: "text", text: r.found ? `Found "${a.selector}" at (${r.cx}, ${r.cy})` : `Timeout: "${a.selector}" not found` }] };
    }
    case "ext_get_attribute": {
      const r = await bridge.send("scripting.getAttribute", { tabId: a.tabId, selector: a.selector, attribute: a.attribute }) as { value: string | null };
      return { content: [{ type: "text", text: r.value !== null ? `${a.attribute}="${r.value}"` : "null" }] };
    }
    case "ext_get_text": {
      const r = await bridge.send("scripting.getText", { tabId: a.tabId, selector: a.selector }) as { text: string | null };
      return { content: [{ type: "text", text: r.text ?? "(empty)" }] };
    }
    case "ext_get_all_text": {
      const r = await bridge.send("scripting.getAllText", { tabId: a.tabId, selector: a.selector }) as { texts: string[] };
      return { content: [{ type: "text", text: JSON.stringify(r.texts, null, 2) }] };
    }
    case "ext_count_element": {
      const r = await bridge.send("scripting.countElement", { tabId: a.tabId, selector: a.selector }) as { count: number };
      return { content: [{ type: "text", text: `Found ${r.count} element(s) matching "${a.selector}"` }] };
    }

    // ── Mouse extras ─────────────────────────────────────────────────────────
    case "ext_mouse_hold": {
      await bridge.send("scripting.mouseHold", { tabId: a.tabId, x: a.x, y: a.y, holdMs: a.holdMs });
      return { content: [{ type: "text", text: `Mouse held at (${a.x}, ${a.y}) for ${a.holdMs ?? 1000}ms` }] };
    }
    case "ext_drag": {
      await bridge.send("scripting.drag", { tabId: a.tabId, fromX: a.fromX, fromY: a.fromY, toX: a.toX, toY: a.toY, steps: a.steps, fromSelector: a.fromSelector, toSelector: a.toSelector });
      return { content: [{ type: "text", text: `Dragged from (${a.fromX},${a.fromY}) to (${a.toX},${a.toY})` }] };
    }
    case "ext_hover": {
      const r = await bridge.send("scripting.hover", { tabId: a.tabId, selector: a.selector }) as { ok: boolean; reason?: string };
      return { content: [{ type: "text", text: r.ok ? `Hovered "${a.selector}"` : `Hover failed: ${r.reason}` }] };
    }
    case "ext_double_click": {
      const r = await bridge.send("scripting.doubleClick", { tabId: a.tabId, selector: a.selector, x: a.x, y: a.y }) as { ok: boolean };
      return { content: [{ type: "text", text: r.ok ? `Double-clicked ${a.selector ?? `(${a.x},${a.y})`}` : "Double-click failed" }] };
    }
    case "ext_right_click": {
      const r = await bridge.send("scripting.rightClick", { tabId: a.tabId, selector: a.selector, x: a.x, y: a.y }) as { ok: boolean };
      return { content: [{ type: "text", text: r.ok ? `Right-clicked ${a.selector ?? `(${a.x},${a.y})`}` : "Right-click failed" }] };
    }
    case "ext_wait_for_text": {
      const r = await bridge.send("scripting.waitForText", { tabId: a.tabId, text: a.text, selector: a.selector, timeout: a.timeout }) as { found: boolean; text: string };
      return { content: [{ type: "text", text: `Text "${r.text}" found on page` }] };
    }
    case "ext_clear_field": {
      const r = await bridge.send("scripting.clearField", { tabId: a.tabId, selector: a.selector }) as { ok: boolean; reason?: string };
      return { content: [{ type: "text", text: r.ok ? `Cleared "${a.selector}"` : `Clear failed: ${r.reason}` }] };
    }
    case "ext_fill_form_batch": {
      const r = await bridge.send("scripting.fillFormBatch", { tabId: a.tabId, fields: a.fields }) as { filled: string[]; failed: string[] };
      const summary = `Filled ${r.filled.length} field(s)${r.failed.length ? `, failed: ${r.failed.join(", ")}` : ""}`;
      return { content: [{ type: "text", text: summary }] };
    }
    case "ext_get_storage": {
      const r = await bridge.send("scripting.getStorage", { tabId: a.tabId, type: a.type }) as Record<string, string>;
      const entries = Object.entries(r);
      const text = entries.length ? entries.map(([k, v]) => `${k} = ${v}`).join("\n") : "(empty)";
      return { content: [{ type: "text", text }] };
    }
    case "ext_set_storage": {
      const r = await bridge.send("scripting.setStorage", { tabId: a.tabId, type: a.type, key: a.key, value: a.value, action: a.action }) as { ok: boolean; length: number };
      const action = a.action ?? "set";
      return { content: [{ type: "text", text: r.ok ? `Storage ${action}: "${a.key}" — ${r.length} key(s) total` : "Storage operation failed" }] };
    }

    // ── Sprint 2: History & Bookmarks ─────────────────────────────────────────
    case "ext_get_history": {
      const items = await bridge.send("history.search", { text: a.text, maxResults: a.maxResults, startTime: a.startTime, endTime: a.endTime }) as Array<{url:string;title:string;visitCount:number;lastVisitTime:number}>;
      const text = items.length
        ? items.map(h => `[${h.visitCount}x] ${h.title ?? "(no title)"}\n  ${h.url}`).join("\n")
        : "(no history found)";
      return { content: [{ type: "text", text: `${items.length} history item(s):\n${text}` }] };
    }
    case "ext_get_bookmarks": {
      const method = a.query ? "bookmarks.search" : "bookmarks.getTree";
      const items = await bridge.send(method, { query: a.query }) as Array<{id:string;title:string;url:string}>;
      const text = items.length
        ? items.map(b => `[${b.id}] ${b.title ?? "(folder)"}\n  ${b.url ?? ""}`).join("\n")
        : "(no bookmarks found)";
      return { content: [{ type: "text", text: `${items.length} bookmark(s):\n${text}` }] };
    }
    case "ext_add_bookmark": {
      const b = await bridge.send("bookmarks.create", { title: a.title, url: a.url, parentId: a.parentId }) as {id:string;title:string;url:string};
      return { content: [{ type: "text", text: `Bookmark added: [${b.id}] ${b.title} — ${b.url}` }] };
    }
    case "ext_remove_bookmark": {
      await bridge.send("bookmarks.remove", { id: a.id });
      return { content: [{ type: "text", text: `Bookmark ${a.id} removed` }] };
    }

    // ── Sprint 2: Network Throttle ────────────────────────────────────────────
    case "ext_throttle_network": {
      const r = await bridge.send("network.throttle", { tabId: a.tabId, preset: a.preset ?? "none" }) as { ok: boolean; preset: string };
      return { content: [{ type: "text", text: r.ok ? `Network throttled: ${r.preset}` : "Throttle failed" }] };
    }

    // ── Sprint 2: Viewport Resize ─────────────────────────────────────────────
    case "ext_resize_viewport": {
      const r = await bridge.send("browser.resizeViewport", { tabId: a.tabId, width: a.width, height: a.height, deviceScaleFactor: a.deviceScaleFactor, mobile: a.mobile }) as { ok: boolean; width: number; height: number };
      return { content: [{ type: "text", text: r.ok ? `Viewport set to ${r.width}x${r.height}` : "Resize failed" }] };
    }
    case "ext_reset_viewport": {
      const r = await bridge.send("browser.resetViewport", { tabId: a.tabId }) as { ok: boolean };
      return { content: [{ type: "text", text: r.ok ? "Viewport reset to desktop" : "Reset failed" }] };
    }

    // ── Sprint 3: PDF ─────────────────────────────────────────────────────────
    case "ext_save_pdf": {
      const r = await bridge.send("browser.savePdf", { tabId: a.tabId }) as { base64: string; mimeType: string };
      const sizeKb = Math.round(r.base64.length * 0.75 / 1024);
      return { content: [{ type: "text", text: `PDF generated: ${sizeKb} KB (base64 length: ${r.base64.length})` }, { type: "text", text: r.base64 }] };
    }

    // ── Sprint 3: Data Extraction ─────────────────────────────────────────────
    case "ext_extract_tables": {
      const tables = await bridge.send("scripting.extractTables", { tabId: a.tabId }) as Array<{headers:string[];rows:string[][];caption:string|null}>;
      if (!tables.length) return { content: [{ type: "text", text: "No tables found" }] };
      const text = tables.map((t, i) => {
        const header = t.caption ? `Table ${i+1}: ${t.caption}` : `Table ${i+1}`;
        const cols = t.headers.length ? `Headers: ${t.headers.join(" | ")}` : "";
        const rows = t.rows.slice(0, 10).map(r => r.join(" | ")).join("\n");
        return [header, cols, rows].filter(Boolean).join("\n");
      }).join("\n\n");
      return { content: [{ type: "text", text: `${tables.length} table(s):\n\n${text}` }] };
    }
    case "ext_extract_meta": {
      const meta = await bridge.send("scripting.extractMeta", { tabId: a.tabId }) as Record<string, unknown>;
      const lines = Object.entries(meta).filter(([,v]) => v !== null && (typeof v !== "object" || Object.keys(v as object).length)).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v).slice(0, 200) : v}`);
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
    case "ext_extract_links": {
      const links = await bridge.send("scripting.extractLinks", { tabId: a.tabId, onlyExternal: a.onlyExternal }) as Array<{text:string;href:string;external:boolean}>;
      const text = links.map(l => `[${l.external ? "EXT" : "INT"}] ${l.text || "(no text)"}\n  ${l.href}`).join("\n");
      return { content: [{ type: "text", text: `${links.length} link(s):\n${text}` }] };
    }
    case "ext_extract_images": {
      const imgs = await bridge.send("scripting.extractImages", { tabId: a.tabId }) as Array<{src:string;alt:string;width:number;height:number}>;
      const text = imgs.map(i => `${i.width}x${i.height} — ${i.alt || "(no alt)"}\n  ${i.src}`).join("\n");
      return { content: [{ type: "text", text: `${imgs.length} image(s):\n${text}` }] };
    }

    // ── Sprint 3: Accessibility Tree ──────────────────────────────────────────
    case "ext_accessibility_tree": {
      const nodes = await bridge.send("scripting.accessibilityTree", { tabId: a.tabId, maxNodes: a.maxNodes }) as Array<{role:string;name:string|null;description:string|null;nodeId:string}>;
      const text = nodes.map(n => `[${n.role}] ${n.name ?? "(unnamed)"}${n.description ? ` — ${n.description}` : ""}`).join("\n");
      return { content: [{ type: "text", text: `${nodes.length} accessible node(s):\n${text}` }] };
    }

    // ── Sprint 3: Storage Export/Import ───────────────────────────────────────
    case "ext_export_storage": {
      const data = await bridge.send("scripting.exportStorage", { tabId: a.tabId }) as {local:Record<string,string>;session:Record<string,string>;url:string};
      const localCount = Object.keys(data.local).length;
      const sessionCount = Object.keys(data.session).length;
      return { content: [{ type: "text", text: `Storage exported from ${data.url}: ${localCount} localStorage, ${sessionCount} sessionStorage keys` }, { type: "text", text: JSON.stringify(data) }] };
    }
    case "ext_import_storage": {
      const r = await bridge.send("scripting.importStorage", { tabId: a.tabId, data: a.data }) as {localKeys:number;sessionKeys:number};
      return { content: [{ type: "text", text: `Storage imported: ${r.localKeys} localStorage, ${r.sessionKeys} sessionStorage keys` }] };
    }

    // ── Sprint 3: Media Control ────────────────────────────────────────────────
    case "ext_media_control": {
      const r = await bridge.send("scripting.mediaControl", { tabId: a.tabId, action: a.action }) as {action:string;affected:number};
      return { content: [{ type: "text", text: `Media ${r.action}: ${r.affected} element(s) affected` }] };
    }

    // ── Keyboard extras ──────────────────────────────────────────────────────
    case "ext_file_upload": {
      const fileData = (a.filePaths as string[]).map((p: string) => ({
        name: p.split("/").pop() ?? "file",
        base64: readFileSync(p).toString("base64"),
        type: p.endsWith(".png") ? "image/png" : p.endsWith(".jpg") || p.endsWith(".jpeg") ? "image/jpeg" : p.endsWith(".pdf") ? "application/pdf" : "application/octet-stream",
      }));
      await bridge.send("scripting.fileUpload", { tabId: a.tabId, selector: a.selector, fileData });
      return { content: [{ type: "text", text: `File upload triggered: ${(a.filePaths as string[]).join(", ")}` }] };
    }
    case "ext_select_dropdown": {
      const r = await bridge.send("scripting.selectDropdown", { tabId: a.tabId, selector: a.selector, value: a.value, label: a.label, index: a.index }) as { ok: boolean; selected?: string };
      return { content: [{ type: "text", text: r.ok ? `Selected: "${r.selected}"` : `Failed: not a <select> element` }] };
    }

    // ── Scroll variants ──────────────────────────────────────────────────────
    case "ext_scroll_to_top":    { await bridge.send("scripting.scrollToTop",    { tabId: a.tabId }); return { content: [{ type: "text", text: "Scrolled to top" }] }; }
    case "ext_scroll_to_bottom": { await bridge.send("scripting.scrollToBottom", { tabId: a.tabId }); return { content: [{ type: "text", text: "Scrolled to bottom" }] }; }
    case "ext_scroll_to_element": {
      const r = await bridge.send("scripting.scrollToElement", { tabId: a.tabId, selector: a.selector }) as { found: boolean };
      return { content: [{ type: "text", text: r.found ? `Scrolled to "${a.selector}"` : `Element "${a.selector}" not found` }] };
    }
    case "ext_random_scroll": {
      await bridge.send("scripting.randomScroll", { tabId: a.tabId, minY: a.minY, maxY: a.maxY, times: a.times });
      return { content: [{ type: "text", text: `Random scroll started (${a.times ?? 3} times)` }] };
    }

    // ── Frame / Popup switching ───────────────────────────────────────────────
    case "ext_switch_to_frame": {
      const r = await bridge.send("scripting.switchToFrame", { tabId: a.tabId, selector: a.selector }) as { frameSrc: string | null };
      return { content: [{ type: "text", text: r.frameSrc ? `Frame found: ${r.frameSrc}` : "No iframe found" }] };
    }
    case "ext_in_frame_eval": {
      const r = await bridge.send("scripting.inFrameEval", { tabId: a.tabId, selector: a.selector, action: a.action, value: a.value, allFrames: a.allFrames });
      return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
    }
    case "ext_switch_to_popup": {
      const r = await bridge.send("scripting.switchToPopup", { timeout: a.timeout }) as { ok: boolean; tabId?: number; url?: string };
      return { content: [{ type: "text", text: r.ok ? `Popup opened: tabId=${r.tabId}, url=${r.url}` : "Timeout: no popup opened" }] };
    }

    // ── Cookie management ────────────────────────────────────────────────────
    case "ext_get_cookies": {
      const cookies = await bridge.send("cookies.getAll", { tabId: a.tabId, domain: a.domain });
      return { content: [{ type: "text", text: JSON.stringify(cookies, null, 2) }] };
    }
    case "ext_set_cookies": {
      const r = await bridge.send("cookies.setAll", { tabId: a.tabId, cookies: a.cookies });
      return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
    }
    case "ext_clear_cookies": {
      const r = await bridge.send("cookies.clearAll", { tabId: a.tabId }) as { cleared: number };
      return { content: [{ type: "text", text: `Cleared ${r.cleared} cookie(s)` }] };
    }

    // ── Alert handling ────────────────────────────────────────────────────────
    case "ext_accept_alert": {
      await bridge.send("scripting.acceptAlert", { tabId: a.tabId, promptText: a.promptText });
      return { content: [{ type: "text", text: "Alert accepted (OK)" }] };
    }
    case "ext_cancel_alert": {
      await bridge.send("scripting.cancelAlert", { tabId: a.tabId });
      return { content: [{ type: "text", text: "Alert cancelled" }] };
    }
    case "ext_detect_alert": {
      const r = await bridge.send("scripting.detectAlert", { tabId: a.tabId, timeout: a.timeout }) as { detected: boolean; type?: string; message?: string };
      return { content: [{ type: "text", text: r.detected ? `Alert detected: type="${r.type}", message="${r.message}"` : "No alert detected" }] };
    }

    // ── Evaluate JS ───────────────────────────────────────────────────────────
    case "ext_evaluate": {
      const r = await bridge.send("scripting.evaluate", { tabId: a.tabId, expression: a.expression }) as unknown;
      return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
    }

    // ── Console logs ──────────────────────────────────────────────────────────
    case "ext_inject_console_capture": {
      await bridge.send("scripting.injectConsoleCapture", { tabId: a.tabId });
      return { content: [{ type: "text", text: "Console capture injected. Call ext_get_console_logs to read logs." }] };
    }
    case "ext_get_console_logs": {
      const r = await bridge.send("scripting.getConsoleLogs", { tabId: a.tabId, clear: a.clear }) as { logs: unknown[] };
      const formatted = r.logs.map((l: any) => `[${l.level?.toUpperCase()}] ${new Date(l.ts).toISOString()} — ${l.msg}`).join("\n");
      return { content: [{ type: "text", text: formatted || "(no logs captured)" }] };
    }
    case "ext_clear_console_logs": {
      await bridge.send("scripting.clearConsoleLogs", { tabId: a.tabId });
      return { content: [{ type: "text", text: "Console log buffer cleared." }] };
    }
    case "ext_get_page_errors": {
      const r = await bridge.send("scripting.getPageErrors", { tabId: a.tabId }) as { errors: unknown[] };
      const formatted = (r.errors as any[]).map(l => `[ERROR] ${new Date(l.ts).toISOString()} — ${l.msg}`).join("\n");
      return { content: [{ type: "text", text: formatted || "(no errors — call ext_inject_console_capture first if not done yet)" }] };
    }

    // ── Network monitoring ────────────────────────────────────────────────────
    case "ext_inject_network_capture": {
      await bridge.send("scripting.injectNetworkCapture", { tabId: a.tabId });
      return { content: [{ type: "text", text: "Network capture injected. Call ext_get_network_logs to read requests." }] };
    }
    case "ext_get_network_logs": {
      const r = await bridge.send("scripting.getNetworkLogs", {
        tabId: a.tabId, clear: a.clear, filterUrl: a.filterUrl, filterStatus: a.filterStatus,
      }) as { logs: unknown[] };
      const formatted = (r.logs as any[]).map(l =>
        `[${l.type?.toUpperCase()}] ${l.method} ${l.url} → ${l.status} (${l.duration}ms)${l.error ? ` ERROR: ${l.error}` : ""}`
      ).join("\n");
      return { content: [{ type: "text", text: formatted || "(no network requests captured)" }] };
    }

    // ── DOM Snapshot ──────────────────────────────────────────────────────────
    case "ext_get_dom_snapshot": {
      const r = await bridge.send("scripting.getDomSnapshot", { tabId: a.tabId, maxElements: a.maxElements }) as {
        title: string; url: string; elements: Array<{ role: string; selector: string; label: string; value?: string; href?: string; level?: number }>;
      };
      const lines = [
        `Page: ${r.title}`,
        `URL: ${r.url}`,
        `Elements (${r.elements.length}):`,
        ...r.elements.map(el => {
          let s = `  [${el.role}] ${el.selector}`;
          if (el.label) s += ` — "${el.label}"`;
          if (el.value) s += ` = "${el.value}"`;
          if (el.href) s += ` (${el.href})`;
          if (el.level) s += ` (h${el.level})`;
          return s;
        }),
      ];
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }

    default:
      throw new Error(`Unknown bridge tool: ${name}`);
  }
}

/** Resolve a CdpClient — handles both dk-browser profiles and GPM profiles */
async function resolveCdpClient(profileId: string): Promise<import("./cdp-client.js").CdpClient> {
  // Check GPM connections first
  const gpmEntry = gpmCdpClients.get(profileId);
  if (gpmEntry) return gpmEntry.cdpClient;

  // Fallback to dk-browser profile manager
  return resolveCdpClient(profileId);
}

async function handleGpmTool(name: string, a: Record<string, unknown>): Promise<{ content: { type: string; text: string }[] }> {
  switch (name) {
    case "gpm_list_providers": {
      const providers = await listGpmProviders();
      const text = providers.map(p =>
        `${p.provider}: ${p.reachable ? "✓ online" : "✗ offline"} (${p.apiUrl})`
      ).join("\n");
      return { content: [{ type: "text", text: text || "No GPM providers configured" }] };
    }

    case "gpm_list_profiles": {
      const provider = a.provider as GpmProvider;
      const adapter = new GpmAdapter(provider);
      const profiles = await adapter.listProfiles();
      if (profiles.length === 0) {
        return { content: [{ type: "text", text: `No profiles found in ${provider}` }] };
      }
      const text = profiles.map(p =>
        `${p.id} — ${p.name}${p.group_name ? ` [${p.group_name}]` : ""}${p.browser_type ? ` (${p.browser_type})` : ""}`
      ).join("\n");
      return { content: [{ type: "text", text: `${profiles.length} profiles in ${provider}:\n${text}` }] };
    }

    case "gpm_start_profile": {
      const provider = a.provider as GpmProvider;
      const profileId = a.profileId as string;
      const adapter = new GpmAdapter(provider);
      gpmAdapters.set(`${provider}-${profileId}`, adapter);

      const { profile, cdpClient } = await adapter.launchAndConnect(profileId);
      const gpmProfileId = `gpm-${profileId}`;
      gpmCdpClients.set(gpmProfileId, { cdpClient, port: profile.debugPort });

      return {
        content: [{
          type: "text",
          text: `GPM profile started:\n` +
            `  Provider: ${provider}\n` +
            `  Profile: ${profileId}\n` +
            `  Debug port: ${profile.debugPort}\n` +
            `  CDP ID: ${gpmProfileId} (use this with browser_* tools)`,
        }],
      };
    }

    case "gpm_stop_profile": {
      const provider = a.provider as GpmProvider;
      const profileId = a.profileId as string;
      const adapter = gpmAdapters.get(`${provider}-${profileId}`) ?? new GpmAdapter(provider);

      await adapter.stopProfile(profileId);

      const gpmProfileId = `gpm-${profileId}`;
      const entry = gpmCdpClients.get(gpmProfileId);
      if (entry) {
        entry.cdpClient.close();
        gpmCdpClients.delete(gpmProfileId);
      }
      gpmAdapters.delete(`${provider}-${profileId}`);

      return { content: [{ type: "text", text: `GPM profile ${profileId} stopped` }] };
    }

    case "gpm_connect_existing": {
      const profileId = a.profileId as string;
      const debugPort = a.debugPort as number;
      const { CdpClient } = await import("./cdp-client.js");
      const cdpClient = new CdpClient(debugPort, profileId);
      await cdpClient.connect();
      gpmCdpClients.set(profileId, { cdpClient, port: debugPort });
      return {
        content: [{
          type: "text",
          text: `Connected to browser on port ${debugPort} as "${profileId}". Use this ID with browser_* tools.`,
        }],
      };
    }

    default:
      throw new Error(`Unknown GPM tool: ${name}`);
  }
}

async function handleRecorderTool(name: string, a: Record<string, unknown>): Promise<{ content: { type: string; text: string }[] }> {
  switch (name) {
    case "recorder_start": {
      const profileId = a.profileId as string;
      const cdpClient = await resolveCdpClient(profileId);
      const session = await actionRecorder.startRecording(cdpClient, profileId, a.sessionId as string | undefined);
      return {
        content: [{
          type: "text",
          text: `Recording started!\n  Session: ${session.id}\n  Profile: ${profileId}\n\nPerform actions in the browser. Use recorder_stop to finish and get the workflow.`,
        }],
      };
    }

    case "recorder_stop": {
      const sessionId = a.sessionId as string;
      const session = actionRecorder.stopRecording(sessionId);
      if (!session) {
        return { content: [{ type: "text", text: `Session ${sessionId} not found` }] };
      }
      const steps = actionRecorder.toWorkflowSteps(sessionId);
      return {
        content: [{
          type: "text",
          text: `Recording stopped! ${session.actions.length} actions captured.\n\nWorkflow steps:\n${JSON.stringify(steps, null, 2)}`,
        }],
      };
    }

    case "recorder_pause": {
      actionRecorder.pauseRecording(a.sessionId as string);
      return { content: [{ type: "text", text: `Recording paused: ${a.sessionId}` }] };
    }

    case "recorder_resume": {
      actionRecorder.resumeRecording(a.sessionId as string);
      return { content: [{ type: "text", text: `Recording resumed: ${a.sessionId}` }] };
    }

    case "recorder_get_actions": {
      const sessionId = a.sessionId as string;
      const format = (a.format as string) ?? "workflow";
      const session = actionRecorder.getSession(sessionId);
      if (!session) {
        return { content: [{ type: "text", text: `Session ${sessionId} not found` }] };
      }

      let output: unknown;
      switch (format) {
        case "flow":
          output = actionRecorder.toFlowSteps(sessionId);
          break;
        case "raw":
          output = session.actions;
          break;
        default:
          output = actionRecorder.toWorkflowSteps(sessionId);
      }

      return {
        content: [{
          type: "text",
          text: `${session.actions.length} actions (${session.status}):\n${JSON.stringify(output, null, 2)}`,
        }],
      };
    }

    case "recorder_list_sessions": {
      const sessions = actionRecorder.listSessions();
      if (sessions.length === 0) {
        return { content: [{ type: "text", text: "No recording sessions" }] };
      }
      const text = sessions.map(s =>
        `${s.id} [${s.status}] — ${s.actions.length} actions (profile: ${s.profileId})`
      ).join("\n");
      return { content: [{ type: "text", text }] };
    }

    default:
      throw new Error(`Unknown recorder tool: ${name}`);
  }
}

async function main() {
  const httpPort = process.env.DK_HTTP_PORT ? parseInt(process.env.DK_HTTP_PORT) : null;

  if (httpPort) {
    // ── SSE/HTTP transport (for remote agents: Hermes, Ollama, Open WebUI, etc.)
    const sseTransports = new Map<string, SSEServerTransport>();

    const httpServer = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", `http://localhost:${httpPort}`);

      // CORS headers
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

      if (url.pathname === "/sse" && req.method === "GET") {
        // SSE endpoint — client connects here
        const transport = new SSEServerTransport("/message", res);
        sseTransports.set(transport.sessionId, transport);
        res.on("close", () => sseTransports.delete(transport.sessionId));
        const sseServer = new Server({ name: "dk-browser", version: "0.4.0" }, { capabilities: { tools: {} } });
        configureServer(sseServer);
        await sseServer.connect(transport);
        process.stderr.write(`[sse] Client connected: ${transport.sessionId}\n`);
      } else if (url.pathname === "/message" && req.method === "POST") {
        // SSE message endpoint
        const sessionId = url.searchParams.get("sessionId") ?? "";
        const transport = sseTransports.get(sessionId);
        if (!transport) { res.writeHead(404); res.end("Session not found"); return; }
        await transport.handlePostMessage(req, res);
      } else if (url.pathname === "/" || url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          name: "dk-browser-mcp",
          version: "0.4.0",
          transport: "SSE",
          endpoints: { sse: "/sse", message: "/message" },
          bridge: { connected: bridge.isConnected, port: bridge.port },
        }));
      } else {
        res.writeHead(404); res.end("Not found");
      }
    });

    httpServer.listen(httpPort, "0.0.0.0", () => {
      process.stderr.write(`dk-browser MCP server (SSE) listening on http://0.0.0.0:${httpPort}/sse\n`);
      process.stderr.write(`dk-browser MCP server (bridge) ws://127.0.0.1:${bridge.port}\n`);
    });
  } else {
    // ── Default: stdio transport (Windsurf, Cursor, Claude Desktop, VS Code)
    const transport = new StdioServerTransport();
    await server.connect(transport);
    process.stderr.write(`dk-browser MCP server running (stdio) | bridge: ws://127.0.0.1:${bridge.port}\n`);
    process.stderr.write(`TIP: Set DK_HTTP_PORT=8808 to also expose SSE endpoint for remote agents\n`);
  }
}

function configureServer(s: Server) {
  s.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
  s.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    return callToolDispatcher(name, (args ?? {}) as Record<string, unknown>);
  });
}

main().catch((e) => {
  process.stderr.write(`Fatal: ${e}\n`);
  process.exit(1);
});
