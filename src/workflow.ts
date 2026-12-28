import { access, stat } from "node:fs/promises"
import { resolve } from "node:path"
import { WORKFLOW_SESSION_MARKER } from "./workflow-constants.js"

export { WORKFLOW_SESSION_MARKER } from "./workflow-constants.js"

export const WORKFLOW_STEPS = ["specs", "planner", "builder"] as const

export type WorkflowStep = (typeof WORKFLOW_STEPS)[number]

export const NEXT_STEP: Record<WorkflowStep, WorkflowStep | null> = {
  specs: "planner",
  planner: "builder",
  builder: null,
}

export function isWorkflowStep(agent: string): agent is WorkflowStep {
  return WORKFLOW_STEPS.includes(agent as WorkflowStep)
}

export async function existingReference(directory: string, reference: string): Promise<string | undefined> {
  if (!reference.trim()) return undefined

  const path = resolve(directory, reference)
  try {
    await access(path)
    return (await stat(path)).isFile() ? path : undefined
  } catch {
    return undefined
  }
}

export function workflowTitle(step: WorkflowStep, reference: string): string {
  return `Workflow: ${step} — ${reference}`
}

/**
 * The initial prompt submitted to a newly created session for `step` so it
 * begins work immediately instead of waiting for user input. The wording
 * matches each agent's own trigger phrases.
 */
export function initialPrompt(step: WorkflowStep, reference: string): string {
  switch (step) {
    case "planner":
      return `Make a plan for ${reference}.`
    case "builder":
      return `Implement the plan ${reference}.`
    case "specs":
      return `Write the spec for ${reference}.`
  }
}
