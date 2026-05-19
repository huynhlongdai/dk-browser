export type RecipeCondition = {
  type: "if_element_exists" | "if_text_contains" | "if_url_matches" | "if_variable_equals";
  selector?: string;
  text?: string;
  pattern?: string;
  variable?: string;
  value?: unknown;
};

export type RecipeLoop = {
  type: "for_each" | "while_element_exists" | "while_true" | "repeat";
  variable?: string;
  items?: unknown[];
  selector?: string;
  condition?: RecipeCondition;
  count?: number;
  maxIterations?: number;
};

export type RecipeStep = {
  method: string;
  params: Record<string, unknown>;
  saveAs?: string;
  waitAfter?: number;
  required?: boolean;
  condition?: RecipeCondition;
  loop?: RecipeLoop;
  onError?: "skip" | "retry" | "abort";
  retryCount?: number;
};

export function evaluateCondition(condition: RecipeCondition, ctx: Record<string, unknown>): boolean {
  switch (condition.type) {
    case "if_variable_equals":
      return ctx[condition.variable!] === condition.value;
    case "if_text_contains":
      return typeof ctx._pageText === "string" && ctx._pageText.includes(condition.text!);
    case "if_url_matches":
      return typeof ctx._url === "string" && new RegExp(condition.pattern!).test(ctx._url);
    case "if_element_exists":
      return ctx._elementFound === true;
    default:
      return true;
  }
}

export function resolveLoopItems(loop: RecipeLoop, ctx: Record<string, unknown>): unknown[] {
  switch (loop.type) {
    case "for_each":
      return (loop.items ?? []) as unknown[];
    case "repeat":
      return Array.from({ length: loop.count ?? 1 }, (_, i) => i);
    default:
      return [null];
  }
}

export function substituteVars(value: unknown, ctx: Record<string, unknown>): unknown {
  if (typeof value === "string") {
    return value.replace(/\$\{?(\w+)\}?|\{\{(\w+)\}\}/g, (_, a, b) => {
      const key = a || b;
      const val = ctx[key];
      return val !== undefined ? String(val) : (a ? `$${key}` : `{{${key}}}`);
    });
  }
  if (Array.isArray(value)) return value.map((v) => substituteVars(v, ctx));
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = substituteVars(v, ctx);
    }
    return out;
  }
  return value;
}
