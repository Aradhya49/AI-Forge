import type { RequirementsContent } from "@/types/agents";

/** Frontend description of each requirements section; drives both the read-only view and the editor. */
export type FieldKind = "text" | "long" | "priority" | "level" | "category" | "refs" | "ref";
export interface FieldDef {
  name: string;
  label: string;
  kind: FieldKind;
  optional?: boolean;
}
export interface SectionDef {
  key: Exclude<keyof RequirementsContent, "summary">;
  title: string;
  singular: string;
  fields: FieldDef[];
}

export const PRIORITY_LABELS: Record<string, string> = { must: "Must", should: "Should", could: "Could", wont: "Won't" };
export const LEVELS = ["low", "medium", "high"];
export const CATEGORIES = [
  "performance", "security", "usability", "reliability", "availability", "scalability",
  "maintainability", "compatibility", "compliance", "accessibility", "portability", "other",
];

export const SECTIONS: SectionDef[] = [
  { key: "objectives", title: "Project objectives", singular: "objective", fields: [{ name: "text", label: "Objective", kind: "long" }] },
  {
    key: "functionalRequirements", title: "Functional requirements", singular: "functional requirement",
    fields: [
      { name: "title", label: "Title", kind: "text" },
      { name: "description", label: "Description", kind: "long" },
      { name: "priority", label: "Priority", kind: "priority" },
      { name: "rationale", label: "Rationale", kind: "long", optional: true },
    ],
  },
  {
    key: "nonFunctionalRequirements", title: "Non-functional requirements", singular: "non-functional requirement",
    fields: [
      { name: "category", label: "Category", kind: "category" },
      { name: "description", label: "Description", kind: "long" },
      { name: "priority", label: "Priority", kind: "priority" },
      { name: "metric", label: "Measurable target", kind: "text", optional: true },
    ],
  },
  {
    key: "userStories", title: "User stories", singular: "user story",
    fields: [
      { name: "role", label: "As a", kind: "text" },
      { name: "goal", label: "I want to", kind: "long" },
      { name: "benefit", label: "So that", kind: "long" },
      { name: "priority", label: "Priority", kind: "priority" },
      { name: "requirementIds", label: "Linked requirement IDs (comma separated)", kind: "refs" },
    ],
  },
  {
    key: "acceptanceCriteria", title: "Acceptance criteria", singular: "acceptance criterion",
    fields: [
      { name: "targetId", label: "Applies to (ID)", kind: "ref" },
      { name: "given", label: "Given", kind: "long" },
      { name: "when", label: "When", kind: "long" },
      { name: "then", label: "Then", kind: "long" },
    ],
  },
  { key: "assumptions", title: "Assumptions", singular: "assumption", fields: [{ name: "text", label: "Assumption", kind: "long" }] },
  { key: "constraints", title: "Constraints", singular: "constraint", fields: [{ name: "text", label: "Constraint", kind: "long" }] },
  {
    key: "risks", title: "Risks", singular: "risk",
    fields: [
      { name: "description", label: "Risk", kind: "long" },
      { name: "likelihood", label: "Likelihood", kind: "level" },
      { name: "impact", label: "Impact", kind: "level" },
      { name: "mitigation", label: "Mitigation", kind: "long", optional: true },
      { name: "relatedIds", label: "Related IDs (comma separated)", kind: "refs", optional: true },
    ],
  },
  {
    key: "ambiguities", title: "Ambiguities", singular: "ambiguity",
    fields: [
      { name: "text", label: "Ambiguity", kind: "long" },
      { name: "relatedIds", label: "Related IDs (comma separated)", kind: "refs", optional: true },
    ],
  },
  {
    key: "clarificationQuestions", title: "Clarification questions", singular: "question",
    fields: [
      { name: "question", label: "Question", kind: "long" },
      { name: "relatedIds", label: "Related IDs (comma separated)", kind: "refs", optional: true },
    ],
  },
];

/** Mirrors the backend rule: requirements-related phases across the seven methodology templates (and custom hybrid names). */
export const isRequirementsPhase = (name: string) => /requirement|backlog|objective|scope and priorit/i.test(name);

export const PHASE_STATUS_LABELS: Record<string, string> = {
  pending: "Not started",
  active: "Active",
  awaiting_approval: "Awaiting approval",
  completed: "Completed",
};
