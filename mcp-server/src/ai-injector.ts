export interface AiPromptStep {
  type: "ai_prompt";
  prompt: string;
  saveAs: string;
  model?: string;
}

export class AiInjector {
  private endpoint: string;

  constructor(endpoint = "https://api.openai.com/v1/chat/completions") {
    this.endpoint = endpoint;
  }

  async execute(prompt: string, context: Record<string, unknown>): Promise<string> {
    const resolvedPrompt = prompt.replace(/\$\{?(\w+)\}?|\{\{(\w+)\}\}/g, (_, a, b) => {
      const key = a || b;
      const val = context[key];
      return val !== undefined ? String(val) : (a ? `$${key}` : `{{${key}}}`);
    });

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return `[AI prompt requires OPENAI_API_KEY env var] Prompt: ${resolvedPrompt}`;
    }

    try {
      const r = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [{ role: "user", content: resolvedPrompt }],
          max_tokens: 500,
        }),
      });

      const data = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return data.choices?.[0]?.message?.content ?? JSON.stringify(data);
    } catch (e) {
      return `AI call failed: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
}

export const aiInjector = new AiInjector();
