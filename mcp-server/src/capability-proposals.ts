/**
 * DK Browser — Capability Proposal System
 *
 * When the MCP server encounters a task that requires a missing feature,
 * it generates a structured proposal and waits for user approval before
 * implementing.
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";
import { homedir } from "os";

export interface CapabilityProposal {
  id: string;
  createdAt: string;
  status: "pending" | "approved" | "rejected";
  title: string;
  problem: string;
  solution: string;
  toolName: string;
  toolDescription: string;
  implementation: string;
  effort: "small" | "medium" | "large";
}

const PROPOSALS_FILE = join(homedir(), ".cascade-browser-profiles", "capability-proposals.json");

function loadProposals(): CapabilityProposal[] {
  if (!existsSync(PROPOSALS_FILE)) return [];
  try {
    return JSON.parse(readFileSync(PROPOSALS_FILE, "utf-8")) as CapabilityProposal[];
  } catch {
    return [];
  }
}

function saveProposals(proposals: CapabilityProposal[]): void {
  writeFileSync(PROPOSALS_FILE, JSON.stringify(proposals, null, 2), "utf-8");
}

export class CapabilityProposalManager {
  propose(params: {
    title: string;
    problem: string;
    solution: string;
    toolName: string;
    toolDescription: string;
    implementation: string;
    effort?: "small" | "medium" | "large";
  }): CapabilityProposal {
    const proposals = loadProposals();
    const proposal: CapabilityProposal = {
      id: `cap_${Date.now()}`,
      createdAt: new Date().toISOString(),
      status: "pending",
      title: params.title,
      problem: params.problem,
      solution: params.solution,
      toolName: params.toolName,
      toolDescription: params.toolDescription,
      implementation: params.implementation,
      effort: params.effort ?? "small",
    };
    proposals.push(proposal);
    saveProposals(proposals);
    return proposal;
  }

  approve(id: string): CapabilityProposal | null {
    const proposals = loadProposals();
    const p = proposals.find((x) => x.id === id);
    if (!p) return null;
    p.status = "approved";
    saveProposals(proposals);
    return p;
  }

  reject(id: string): CapabilityProposal | null {
    const proposals = loadProposals();
    const p = proposals.find((x) => x.id === id);
    if (!p) return null;
    p.status = "rejected";
    saveProposals(proposals);
    return p;
  }

  list(status?: "pending" | "approved" | "rejected"): CapabilityProposal[] {
    const all = loadProposals();
    return status ? all.filter((p) => p.status === status) : all;
  }

  get(id: string): CapabilityProposal | null {
    return loadProposals().find((p) => p.id === id) ?? null;
  }

  formatProposal(p: CapabilityProposal): string {
    const effortEmoji = { small: "🟢", medium: "🟡", large: "🔴" }[p.effort];
    return [
      `╔══════════════════════════════════════════`,
      `║ 🆕 CAPABILITY PROPOSAL [${p.id}]`,
      `║ Status: ${p.status.toUpperCase()} | Effort: ${effortEmoji} ${p.effort}`,
      `╠══════════════════════════════════════════`,
      `║ 📌 ${p.title}`,
      `║`,
      `║ ❓ Vấn đề:`,
      `║   ${p.problem}`,
      `║`,
      `║ 💡 Giải pháp:`,
      `║   ${p.solution}`,
      `║`,
      `║ 🔧 Tool mới: ${p.toolName}`,
      `║   ${p.toolDescription}`,
      `║`,
      `║ 📝 Implementation:`,
      p.implementation.split("\n").map((l) => `║   ${l}`).join("\n"),
      `║`,
      `║ ✅ Duyệt: capability_approve id="${p.id}"`,
      `║ ❌ Từ chối: capability_reject id="${p.id}"`,
      `╚══════════════════════════════════════════`,
    ].join("\n");
  }
}

export const capabilityManager = new CapabilityProposalManager();
