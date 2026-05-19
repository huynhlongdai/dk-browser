import { writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";

export type ExportFormat = "json" | "csv" | "jsonl";

export interface ExtractConfig {
  selector: string;
  attribute?: string;
  name: string;
  transform?: "trim" | "number" | "lowercase" | "uppercase" | "strip_html";
}

export interface ExtractionPipeline {
  configs: ExtractConfig[];
  format: ExportFormat;
  outputPath?: string;
}

export class DataPipeline {
  private results: Record<string, unknown>[] = [];

  addRow(row: Record<string, unknown>) {
    this.results.push(row);
  }

  extractFromText(text: string, configs: ExtractConfig[]): Record<string, unknown> {
    const row: Record<string, unknown> = {};
    for (const cfg of configs) {
      let value: unknown = text;
      if (cfg.transform) {
        switch (cfg.transform) {
          case "trim": value = String(value).trim(); break;
          case "number": value = Number(value); break;
          case "lowercase": value = String(value).toLowerCase(); break;
          case "uppercase": value = String(value).toUpperCase(); break;
          case "strip_html": value = String(value).replace(/<[^>]*>/g, ""); break;
        }
      }
      row[cfg.name] = value;
    }
    return row;
  }

  toJSON(): string {
    return JSON.stringify(this.results, null, 2);
  }

  toCSV(): string {
    if (this.results.length === 0) return "";
    const headers = Object.keys(this.results[0]);
    const lines = [headers.join(",")];
    for (const row of this.results) {
      lines.push(headers.map((h) => {
        const val = String(row[h] ?? "");
        return val.includes(",") || val.includes('"') ? `"${val.replace(/"/g, '""')}"` : val;
      }).join(","));
    }
    return lines.join("\n");
  }

  toJSONL(): string {
    return this.results.map((r) => JSON.stringify(r)).join("\n");
  }

  export(format: ExportFormat, outputPath?: string): string {
    let data: string;
    switch (format) {
      case "csv": data = this.toCSV(); break;
      case "jsonl": data = this.toJSONL(); break;
      default: data = this.toJSON();
    }

    if (outputPath) {
      const dir = outputPath.replace(/\/[^/]+$/, "");
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      writeFileSync(outputPath, data);
    }

    return data;
  }

  clear() {
    this.results = [];
  }

  get count(): number {
    return this.results.length;
  }
}

export const dataPipeline = new DataPipeline();
