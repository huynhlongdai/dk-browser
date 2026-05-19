export interface SharedRecipe {
  id: string;
  name: string;
  description: string;
  steps: unknown[];
  author: string;
  createdAt: string;
  downloads: number;
}

export class TeamSharing {
  private supabaseUrl: string;
  private supabaseKey: string;

  constructor() {
    this.supabaseUrl = process.env.SUPABASE_URL ?? "";
    this.supabaseKey = process.env.SUPABASE_ANON_KEY ?? "";
  }

  get isConfigured(): boolean {
    return !!(this.supabaseUrl && this.supabaseKey);
  }

  async shareRecipe(name: string, description: string, steps: unknown[], author: string): Promise<string> {
    if (!this.isConfigured) {
      return `Team sharing not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY env vars.`;
    }

    try {
      const r = await fetch(`${this.supabaseUrl}/rest/v1/shared_recipes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: this.supabaseKey,
          Authorization: `Bearer ${this.supabaseKey}`,
        },
        body: JSON.stringify({
          name,
          description,
          steps,
          author,
          downloads: 0,
        }),
      });

      if (!r.ok) throw new Error(`HTTP ${r.status}: ${await r.text()}`);
      const data = (await r.json()) as SharedRecipe[];
      return `Shared: ${data[0]?.id ?? "unknown"}`;
    } catch (e) {
      return `Share failed: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  async listSharedRecipes(): Promise<SharedRecipe[]> {
    if (!this.isConfigured) return [];

    try {
      const r = await fetch(`${this.supabaseUrl}/rest/v1/shared_recipes?order=downloads.desc&limit=20`, {
        headers: { apikey: this.supabaseKey, Authorization: `Bearer ${this.supabaseKey}` },
      });
      if (!r.ok) return [];
      return (await r.json()) as SharedRecipe[];
    } catch {
      return [];
    }
  }

  async downloadRecipe(id: string): Promise<SharedRecipe | null> {
    if (!this.isConfigured) return null;

    try {
      const r = await fetch(`${this.supabaseUrl}/rest/v1/shared_recipes?id=eq.${id}`, {
        headers: { apikey: this.supabaseKey, Authorization: `Bearer ${this.supabaseKey}` },
      });
      if (!r.ok) return null;
      const data = (await r.json()) as SharedRecipe[];
      return data[0] ?? null;
    } catch {
      return null;
    }
  }
}

export const teamSharing = new TeamSharing();
