"use client";

import { ConceptArtwork, isConceptArtworkKind, type ConceptArtworkKind } from "@/components/notebook/art/ConceptArtwork";

/** The pictures an agent may wear (the icon picker's choice). */
export const AGENT_ICON_KINDS: readonly ConceptArtworkKind[] = [
  "agent", "qa", "assign", "status", "feedback", "kb", "onboarding", "meeting", "schedule", "database", "comment",
  "chat", "web", "memory", "shield", "people", "send", "spark", "code", "editor",
];

export const agentIconValue = (kind: ConceptArtworkKind) => `art:${kind}`;

export function agentIconKind(icon: string | null | undefined): ConceptArtworkKind {
  const name = (icon ?? "").startsWith("art:") ? (icon ?? "").slice(4) : "";
  return isConceptArtworkKind(name) ? name : "agent";
}

export function AgentIcon({ icon, className }: { icon: string | null | undefined; className?: string }) {
  return <ConceptArtwork kind={agentIconKind(icon)} className={className} />;
}
