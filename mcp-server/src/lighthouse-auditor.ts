import { execFile } from "child_process";
import { promisify } from "util";
import { existsSync } from "fs";

const execFileAsync = promisify(execFile);

export type AuditCategory = "performance" | "accessibility" | "seo" | "best-practices" | "all";

export interface AuditScore {
  score: number | null;
  displayValue?: string;
}

export interface LighthouseResult {
  url: string;
  performance?: AuditScore;
  accessibility?: AuditScore;
  seo?: AuditScore;
  "best-practices"?: AuditScore;
  details: Record<string, { title: string; description: string; score: number | null; displayValue?: string }>;
  fetchTime: string;
}

export interface AuditOptions {
  url: string;
  categories?: AuditCategory[];
  /** Chromium debugging port from an already running browser (optional) */
  debuggingPort?: number;
  /** Maximum time in ms to wait for Lighthouse (default: 60000) */
  timeout?: number;
}

function categoriesToFlags(cats: AuditCategory[]): string[] {
  if (cats.includes("all")) return ["--only-categories=performance,accessibility,seo,best-practices"];
  const unique = [...new Set(cats.filter(c => c !== "all"))];
  return [`--only-categories=${unique.join(",")}`];
}

function formatScore(s: number | null): string {
  if (s === null) return "N/A";
  const pct = Math.round(s * 100);
  const emoji = pct >= 90 ? "✅" : pct >= 50 ? "⚠️" : "❌";
  return `${emoji} ${pct}/100`;
}

/**
 * Run Lighthouse against a URL using Chrome's remote debugging protocol.
 * Falls back to launching a fresh headless Chrome if no debuggingPort is given.
 */
export async function runLighthouseAudit(options: AuditOptions): Promise<string> {
  const { url, categories = ["all"], debuggingPort, timeout = 90000 } = options;

  // Build lighthouse CLI args
  const catFlags = categoriesToFlags(categories);
  const args = [
    url,
    "--output=json",
    "--output-path=stdout",
    "--no-enable-error-reporting",
    "--chrome-flags=--headless=new --no-sandbox --disable-dev-shm-usage",
    ...catFlags,
  ];

  if (debuggingPort) {
    args.push(`--port=${debuggingPort}`);
    // When using existing browser, skip launching
    args.push("--skip-autolaunch-chrome");
  }

  // Find lighthouse binary
  const lhPaths = [
    new URL("../../node_modules/.bin/lighthouse", import.meta.url).pathname,
    new URL("../../../node_modules/.bin/lighthouse", import.meta.url).pathname,
  ];
  const lhBin = lhPaths.find(p => existsSync(p)) ?? "lighthouse";

  let stdout: string;
  try {
    const result = await Promise.race([
      execFileAsync(lhBin, args, { maxBuffer: 20 * 1024 * 1024, encoding: "utf8" }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Lighthouse timed out")), timeout)),
    ]) as Awaited<ReturnType<typeof execFileAsync>>;
    stdout = result.stdout as string;
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("timed out")) throw new Error("Lighthouse audit timed out. Try a simpler URL or fewer categories.");
    // If the error includes JSON, it may still have partial results
    const jsonMatch = msg.match(/\{[\s\S]+"requestedUrl"/);
    if (!jsonMatch) throw new Error(`Lighthouse failed: ${msg.slice(0, 500)}`);
    stdout = jsonMatch[0];
  }

  // Parse and format
  let lhr: any;
  try {
    lhr = JSON.parse(stdout);
  } catch {
    throw new Error("Failed to parse Lighthouse output. Make sure the target URL is accessible.");
  }

  const cats = lhr.categories ?? {};
  const audits = lhr.audits ?? {};
  const fetchTime = lhr.fetchTime ?? new Date().toISOString();

  const lines: string[] = [
    `# Lighthouse Audit — ${lhr.finalUrl ?? url}`,
    `Fetched: ${fetchTime}`,
    "",
    "## Category Scores",
  ];

  for (const [key, cat] of Object.entries<any>(cats)) {
    lines.push(`- **${cat.title}**: ${formatScore(cat.score)}`);
  }

  // Key audit details by category
  const INTERESTING_AUDITS = [
    // Performance
    "first-contentful-paint", "largest-contentful-paint", "total-blocking-time",
    "cumulative-layout-shift", "speed-index", "interactive", "server-response-time",
    "render-blocking-resources", "unused-javascript", "unused-css-rules",
    // Accessibility
    "color-contrast", "image-alt", "label", "link-name", "button-name",
    "document-title", "html-has-lang", "meta-description",
    // SEO
    "meta-description", "document-title", "canonical", "crawlable-anchors",
    "robots-txt", "image-alt", "structured-data",
    // Best Practices
    "no-vulnerable-libraries", "uses-https", "csp-xss", "doctype",
  ];

  const failed: string[] = [];
  const passed: string[] = [];

  for (const auditId of INTERESTING_AUDITS) {
    const audit = audits[auditId];
    if (!audit) continue;
    const score = audit.score;
    const line = `  - ${audit.title}${audit.displayValue ? `: ${audit.displayValue}` : ""}`;
    if (score === null || score >= 0.9) {
      passed.push(`${line} ✅`);
    } else {
      failed.push(`${line} ${score >= 0.5 ? "⚠️" : "❌"} (score: ${Math.round((score ?? 0) * 100)})`);
    }
  }

  if (failed.length > 0) {
    lines.push("", "## Issues to Fix");
    lines.push(...failed);
  }
  if (passed.length > 0) {
    lines.push("", "## Passing Checks (sample)");
    lines.push(...passed.slice(0, 10));
  }

  // Opportunities (performance improvements)
  const opportunities = Object.values<any>(audits).filter(
    a => a.details?.type === "opportunity" && a.score !== null && a.score < 0.9
  ).slice(0, 5);

  if (opportunities.length > 0) {
    lines.push("", "## Top Opportunities");
    for (const opp of opportunities) {
      const savings = opp.details?.overallSavingsMs ? ` (save ~${Math.round(opp.details.overallSavingsMs)}ms)` : "";
      lines.push(`  - ${opp.title}${savings}`);
      if (opp.description) lines.push(`    ${opp.description.slice(0, 120)}`);
    }
  }

  return lines.join("\n");
}
