import { expect, test } from "bun:test"
import { isWorkflowStep, NEXT_STEP, WORKFLOW_STEPS, workflowTitle } from "./workflow.js"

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
