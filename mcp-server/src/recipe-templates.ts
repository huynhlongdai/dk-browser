export interface RecipeTemplate {
  name: string;
  description: string;
  category: string;
  steps: { method: string; params: Record<string, unknown>; waitAfter?: number; saveAs?: string }[];
  requiredVars?: string[];
}

export const RECIPE_TEMPLATES: RecipeTemplate[] = [
  {
    name: "signup-generic",
    description: "Đăng ký tài khoản với email, password, name",
    category: "auth",
    requiredVars: ["email", "password", "firstName", "lastName", "signupUrl"],
    steps: [
      { method: "tabs.create", params: { url: "{{signupUrl}}" }, waitAfter: 1000 },
      { method: "tabs.waitForLoad", params: { tabId: "$tab", timeout: 15000 }, waitAfter: 500 },
      { method: "scripting.typeNative", params: { selector: "input[type='email'], input[name='email']", tabId: "$tab", text: "{{email}}" }, waitAfter: 300 },
      { method: "scripting.typeNative", params: { selector: "input[type='text']:first-of-type", tabId: "$tab", text: "{{firstName}}" }, waitAfter: 200 },
      { method: "scripting.typeNative", params: { selector: "input[type='text']:nth-of-type(2)", tabId: "$tab", text: "{{lastName}}" }, waitAfter: 200 },
      { method: "scripting.typeNative", params: { selector: "input[type='password']", tabId: "$tab", text: "{{password}}" }, waitAfter: 200 },
      { method: "scripting.click", params: { selector: "button[type='submit']", tabId: "$tab" }, waitAfter: 500 },
      { method: "tabs.waitForLoad", params: { tabId: "$tab", timeout: 10000 } },
    ],
  },
  {
    name: "login-generic",
    description: "Đăng nhập với email + password",
    category: "auth",
    requiredVars: ["email", "password", "loginUrl"],
    steps: [
      { method: "tabs.create", params: { url: "{{loginUrl}}" }, waitAfter: 1000 },
      { method: "tabs.waitForLoad", params: { tabId: "$tab", timeout: 15000 }, waitAfter: 500 },
      { method: "scripting.typeNative", params: { selector: "input[type='email'], input[name='email']", tabId: "$tab", text: "{{email}}" }, waitAfter: 300 },
      { method: "scripting.typeNative", params: { selector: "input[type='password']", tabId: "$tab", text: "{{password}}" }, waitAfter: 200 },
      { method: "scripting.click", params: { selector: "button[type='submit']", tabId: "$tab" }, waitAfter: 500 },
      { method: "tabs.waitForLoad", params: { tabId: "$tab", timeout: 10000 } },
    ],
  },
  {
    name: "scrape-list",
    description: "Scroll + extract danh sách items từ trang",
    category: "scraping",
    requiredVars: ["url", "itemSelector"],
    steps: [
      { method: "tabs.create", params: { url: "{{url}}" }, waitAfter: 1000 },
      { method: "tabs.waitForLoad", params: { tabId: "$tab", timeout: 15000 }, waitAfter: 500 },
      { method: "scripting.scroll", params: { tabId: "$tab", deltaY: 2000 }, waitAfter: 1000 },
      { method: "scripting.extract", params: { tabId: "$tab", selector: "{{itemSelector}}" }, saveAs: "items" },
    ],
  },
  {
    name: "search-and-extract",
    description: "Tìm kiếm + extract kết quả",
    category: "scraping",
    requiredVars: ["url", "searchSelector", "keyword", "resultSelector"],
    steps: [
      { method: "tabs.create", params: { url: "{{url}}" }, waitAfter: 1000 },
      { method: "tabs.waitForLoad", params: { tabId: "$tab", timeout: 15000 }, waitAfter: 500 },
      { method: "scripting.typeNative", params: { selector: "{{searchSelector}}", tabId: "$tab", text: "{{keyword}}" }, waitAfter: 300 },
      { method: "scripting.pressEnter", params: { tabId: "$tab" }, waitAfter: 500 },
      { method: "tabs.waitForLoad", params: { tabId: "$tab", timeout: 10000 }, waitAfter: 1000 },
      { method: "scripting.extract", params: { tabId: "$tab", selector: "{{resultSelector}}" }, saveAs: "results" },
    ],
  },
  {
    name: "form-fill",
    description: "Điền form với các field cho trước",
    category: "form",
    requiredVars: ["url", "fields"],
    steps: [
      { method: "tabs.create", params: { url: "{{url}}" }, waitAfter: 1000 },
      { method: "tabs.waitForLoad", params: { tabId: "$tab", timeout: 15000 }, waitAfter: 500 },
      { method: "scripting.evaluate", params: { tabId: "$tab", expression: "JSON.parse('{{fields}}')" }, saveAs: "fieldData" },
    ],
  },
  {
    name: "screenshot-all",
    description: "Chụp màn hình tất cả profile đang chạy",
    category: "utility",
    steps: [
      { method: "browser_broadcast", params: { method: "browser_screenshot", params: {} } },
    ],
  },
  {
    name: "health-check",
    description: "Kiểm tra sức khỏe tất cả profile",
    category: "utility",
    steps: [
      { method: "profile_health", params: {} },
      { method: "browser_status", params: {} },
    ],
  },
];

export function getTemplate(name: string): RecipeTemplate | undefined {
  return RECIPE_TEMPLATES.find((t) => t.name === name);
}

export function listTemplates(category?: string): RecipeTemplate[] {
  if (category) return RECIPE_TEMPLATES.filter((t) => t.category === category);
  return RECIPE_TEMPLATES;
}

export function getTemplateCategories(): string[] {
  return [...new Set(RECIPE_TEMPLATES.map((t) => t.category))];
}
