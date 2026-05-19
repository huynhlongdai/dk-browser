export interface HealStrategy {
  name: string;
  match: (error: string) => boolean;
  heal: (error: string, context: Record<string, unknown>) => HealResult;
}

export interface HealResult {
  action: "retry" | "retry_with_fallback" | "wait_and_retry" | "ask_user" | "skip";
  fallbackSelector?: string;
  waitMs?: number;
  message?: string;
}

const SELECTOR_FALLBACK_CHAIN = [
  "[data-testid]",
  "[aria-label]",
  "[name]",
  "[id]",
  "[class]",
];

export class SelfHealer {
  private strategies: HealStrategy[] = [];
  private learnedWorkarounds = new Map<string, string>();

  constructor() {
    this.registerDefaults();
  }

  private registerDefaults() {
    this.addStrategy({
      name: "element_not_found",
      match: (e) => /element not found|not found/i.test(e),
      heal: (_error, ctx) => {
        const originalSelector = ctx.selector as string;
        if (!originalSelector) return { action: "ask_user", message: "No selector to fallback from" };

        const fallback = this.generateFallback(originalSelector);
        if (fallback) {
          return { action: "retry_with_fallback", fallbackSelector: fallback };
        }
        return { action: "wait_and_retry", waitMs: 2000 };
      },
    });

    this.addStrategy({
      name: "timeout",
      match: (e) => /timeout|timed out/i.test(e),
      heal: () => ({ action: "wait_and_retry", waitMs: 3000 }),
    });

    this.addStrategy({
      name: "navigation_fail",
      match: (e) => /navigation|net::err/i.test(e),
      heal: () => ({ action: "retry", message: "Retrying navigation" }),
    });

    this.addStrategy({
      name: "disconnected",
      match: (e) => /disconnect|closed|transport/i.test(e),
      heal: () => ({ action: "wait_and_retry", waitMs: 5000 }),
    });
  }

  addStrategy(strategy: HealStrategy) {
    this.strategies.push(strategy);
  }

  learnWorkaround(errorPattern: string, solution: string) {
    this.learnedWorkarounds.set(errorPattern, solution);
  }

  diagnose(error: string, context: Record<string, unknown> = {}): HealResult {
    for (const strategy of this.strategies) {
      if (strategy.match(error)) {
        return strategy.heal(error, context);
      }
    }
    return { action: "ask_user", message: `Unrecognized error: ${error}` };
  }

  private generateFallback(selector: string): string | null {
    if (selector.startsWith("[") || selector.startsWith(".") || selector.startsWith("#")) {
      return null;
    }

    for (const prefix of SELECTOR_FALLBACK_CHAIN) {
      if (!selector.includes(prefix)) {
        return `${prefix}${selector.replace(/^[.#]/, "")}`;
      }
    }
    return null;
  }

  async autoRetry(
    fn: () => Promise<unknown>,
    tool: string,
    params: Record<string, unknown>,
    maxRetries = 3,
  ): Promise<{ result: unknown; retries: number }> {
    let lastError: string = "";

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const result = await fn();
        return { result, retries: attempt };
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        if (attempt === maxRetries) throw e;

        const heal = this.diagnose(lastError, params);
        if (heal.action === "ask_user" || heal.action === "skip") throw e;
        if (heal.waitMs) await new Promise((r) => setTimeout(r, heal.waitMs));
        if (heal.fallbackSelector) params = { ...params, selector: heal.fallbackSelector };
      }
    }

    throw new Error(lastError);
  }
}

export const selfHealer = new SelfHealer();
