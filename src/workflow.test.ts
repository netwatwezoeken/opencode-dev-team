import { expect, test } from "bun:test"
import { initialPrompt, isWorkflowStep, NEXT_STEP, WORKFLOW_STEPS, workflowTitle } from "./workflow.js"

test("WORKFLOW_STEPS contains the expected steps", () => {
  expect(WORKFLOW_STEPS).toEqual(["specs", "planner", "builder"])
})

test("NEXT_STEP maps each step to the next one", () => {
  expect(NEXT_STEP.specs).toBe("planner")
  expect(NEXT_STEP.planner).toBe("builder")
  expect(NEXT_STEP.builder).toBeNull()
})

test("isWorkflowStep returns true for valid steps", () => {
  expect(isWorkflowStep("specs")).toBe(true)
  expect(isWorkflowStep("planner")).toBe(true)
  expect(isWorkflowStep("builder")).toBe(true)
})

test("isWorkflowStep returns false for invalid steps", () => {
  expect(isWorkflowStep("unknown")).toBe(false)
  expect(isWorkflowStep("")).toBe(false)
})

test("workflowTitle returns a formatted string", () => {
  expect(workflowTitle("specs", "docs/spec.md")).toBe("Workflow: specs — docs/spec.md")
  expect(workflowTitle("builder", "plan.md")).toBe("Workflow: builder — plan.md")
})

test("initialPrompt returns a planner prompt for the planner step", () => {
  expect(initialPrompt("planner", "docs/specs/login.md")).toBe("Make a plan for docs/specs/login.md.")
})

test("initialPrompt returns a builder prompt for the builder step", () => {
  expect(initialPrompt("builder", "plans/login.md")).toBe("Implement the plan plans/login.md.")
})

test("initialPrompt returns a spec prompt for the specs step", () => {
  expect(initialPrompt("specs", "feature.md")).toBe("Write the spec for feature.md.")
})
