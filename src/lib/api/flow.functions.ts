import { createServerFn } from "@tanstack/react-start";
import { generateText, Output } from "ai";
import { z } from "zod";

import { createLovableAiGatewayProvider } from "../ai-gateway.server";

const NodeSchema = z.object({
  id: z.string(),
  title: z.string(),
  owner: z.string(),
  ownerInitials: z.string(),
  deadline: z.string(),
  status: z.enum(["done", "in_progress", "blocked", "todo"]),
  progress: z.number().min(0).max(100),
  summary: z.string(),
  blockers: z.array(z.string()).optional(),
  done: z.array(z.string()).optional(),
  missing: z.array(z.string()).optional(),
  column: z.number().int().min(0),
  row: z.number().int().min(0),
});

const EdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
});

const FlowSchema = z.object({
  projectName: z.string(),
  projectCode: z.string(),
  nodes: z.array(NodeSchema).min(3).max(14),
  edges: z.array(EdgeSchema),
});

export type GeneratedFlow = z.infer<typeof FlowSchema>;

export const generateFlow = createServerFn({ method: "POST" })
  .inputValidator(z.object({ prompt: z.string().min(5).max(2000) }))
  .handler(async ({ data }) => {
    const key = process.env.LOVABLE_API_KEY;
    if (!key) throw new Error("Missing LOVABLE_API_KEY");

    const gateway = createLovableAiGatewayProvider(key);

    const { output } = await generateText({
      model: gateway("google/gemini-3-flash-preview"),
      output: Output.object({ schema: FlowSchema }),
      system:
        "You are a senior program manager. Given a project statement, design a clear execution flowchart of 5-10 stages. " +
        "Each node is a critical-path stage with a realistic owner (full name + 2-letter initials), deadline (e.g. 'Mar 04' or 'Q2 2026'), " +
        "status, % progress, 1-sentence summary, and optional done/missing/blockers bullets. " +
        "Use 'column' (0=leftmost) and 'row' (0=top) to position nodes on a flowchart grid. Branches share columns. " +
        "Edges connect stage ids; mark dependency edges that are currently blocking with label 'blocks'. " +
        "Use varied statuses to look realistic (some done, some in_progress, maybe 1 blocked, the rest todo). " +
        "Use lowercase-kebab ids like 'site-selection'. Return ONLY the structured object.",
      prompt: `Project statement:\n${data.prompt}`,
    });

    return output;
  });