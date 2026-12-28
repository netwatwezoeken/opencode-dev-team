import { Plugin } from "@opencode/plugin"
import { relative } from "node:path"
import {
  existingReference,
  initialPrompt,
  isWorkflowStep,
  NEXT_STEP,
  WORKFLOW_SESSION_MARKER,
  WORKFLOW_STEPS,
  workflowTitle,
  type WorkflowStep,
} from "./workflow.js"
import { installAll } from "./install.js"

type PluginContext = Parameters<Parameters<typeof Plugin.define>[0]["setup"]>[0]

async function createNextSession(
  ctx: PluginContext,
  sessionID: string,
  current: WorkflowStep,
  referencePath: string,
) {
  const next = NEXT_STEP[current]
  if (!next) return { complete: true as const }

  const session = await ctx.session.get({ sessionID })
  const agents = await ctx.agent.list({ location: { directory: session.location.directory } })
  const targetAgent = agents.data.find((agent) => agent.id === next)
  if (!targetAgent || targetAgent.mode === "subagent") {
    throw new Error(`Workflow agent "${next}" is not available as a primary agent.`)
  }
  const reference = relative(session.location.directory, referencePath) || referencePath

  const created = await ctx.session.create({
    title: workflowTitle(next, reference),
    agent: next,
    location: { directory: session.location.directory },
    ...(session.model ? { model: session.model } : {}),
    metadata: {
      [WORKFLOW_SESSION_MARKER]: true,
      workflow: { from: current, to: next, reference },
    },
  })

  // Auto-start the new session with an initial prompt so it begins work
  // without waiting for user input. Best-effort: a failure leaves the
  // session created (the user can start it manually) rather than aborting.
  let promptSent = false
  try {
    await ctx.session.prompt({
      sessionID: created.id,
      text: initialPrompt(next, reference),
    })
    promptSent = true
  } catch {
    // Leave the session created; it will be started manually.
  }

  return { complete: false as const, next, reference, sessionID: created.id, promptSent }
}

export default Plugin.define({
  id: "nwwz-agentic-dev",
  async setup(ctx) {
    await ctx.storage.set("loaded", true)

    // On first use (or after a version bump) install the bundled agents,
    // commands, knowledge, references, skills and subagents into the
    // project's .opencode/ directory.
    await installAll(ctx.location.directory)

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "workflow_advance",
        description:
          "Approve the current workflow step and create a clean session for the next step. Only call after the user explicitly approves the current artifact.",
        input: {
          type: "object",
          properties: {
            approve: { type: "boolean", description: "True only after explicit user approval." },
            current: { type: "string", enum: [...WORKFLOW_STEPS] },
            reference: { type: "string", description: "Path to the approved spec or plan artifact." },
          },
          required: ["approve", "current", "reference"],
          additionalProperties: false,
        },
        execute: async (input, toolContext) => {
          const { approve, current, reference } = input as {
            approve: boolean
            current: string
            reference: string
          }

          if (!approve) return { content: `Step "${current}" was not approved; staying in this session.` }
          if (!isWorkflowStep(current) || current !== toolContext.agent) {
            return { content: `Refusing workflow transition: current session agent is "${toolContext.agent}", not "${current}".` }
          }

          const next = NEXT_STEP[current]
          if (!next) return { content: "Workflow complete. All steps (specs → planner → builder) are approved." }

          const session = await ctx.session.get({ sessionID: toolContext.sessionID })
          const referencePath = await existingReference(session.location.directory, reference)
          if (!referencePath) {
            return { content: `Referenced artifact does not exist or is not a file: ${reference}. Staying on the "${current}" step.` }
          }

          await ctx.permission.assert({
            sessionID: toolContext.sessionID,
            agent: toolContext.agent,
            action: "workflow.advance",
            resources: [reference],
            save: [],
            source: { type: "tool", messageID: toolContext.messageID, id: toolContext.id },
          })

          const result = await createNextSession(ctx, toolContext.sessionID, current, referencePath)
          if (result.complete) return { content: "Workflow complete. All steps (specs → planner → builder) are approved." }

          const started = result.promptSent
            ? ` Started it with: "${initialPrompt(result.next, result.reference)}"`
            : " (auto-start failed; start it manually)"
          return {
            content: `"${current}" approved. Created a clean "${result.next}" session (${result.sessionID}) titled "${workflowTitle(result.next, result.reference)}".${started} The TUI will open it when that plugin part is loaded.`,
          }
        },
      })

      editor.add({
        name: "workflow_status",
        description: "Report the active workflow step and its next step.",
        input: { type: "object", properties: {}, additionalProperties: false },
        execute: async (_input, toolContext) => {
          if (!isWorkflowStep(toolContext.agent)) {
            return { content: `Active agent "${toolContext.agent}" is not a workflow step.` }
          }
          const next = NEXT_STEP[toolContext.agent as WorkflowStep]
          return {
            content: [`Active step: ${toolContext.agent}`, next ? `Next step: ${next}` : "This is the final step."].join("\n"),
          }
        },
      })
    })

    await ctx.command.transform((editor) => {
      editor.add({
        name: "advance",
        description: "Approve the current workflow artifact and open a clean session for the next agent: /advance <artifact-path>",
        execute: async ({ sessionID, prompt }) => {
          const session = await ctx.session.get({ sessionID })
          const current = session.agent

          if (!current || !isWorkflowStep(current)) {
            await ctx.session.synthetic({
              sessionID,
              text: `The active agent "${current ?? "unknown"}" is not a workflow step.`,
            })
            return
          }

          const next = NEXT_STEP[current]
          if (!next) {
            await ctx.session.synthetic({
              sessionID,
              text: "Workflow complete. All steps (specs → planner → builder) are approved.",
            })
            return
          }

          const reference = (prompt.text ?? "").trim()
          if (!reference) {
            await ctx.session.synthetic({
              sessionID,
              text: `Usage: /advance <artifact-path>\nCurrent step: ${current}\nNext step: ${next}`,
            })
            return
          }

          const referencePath = await existingReference(session.location.directory, reference)
          if (!referencePath) {
            await ctx.session.synthetic({
              sessionID,
              text: `Referenced artifact does not exist or is not a file: ${reference}. Staying on the "${current}" step.`,
            })
            return
          }

          try {
            const result = await createNextSession(ctx, sessionID, current, referencePath)
            if (result.complete) return
            const started = result.promptSent
              ? ` Started it with: "${initialPrompt(result.next, result.reference)}"`
              : " (auto-start failed; start it manually)"
            await ctx.session.synthetic({
              sessionID,
              text: `Created a clean "${result.next}" session (${result.sessionID}) titled "${workflowTitle(result.next, result.reference)}".${started} The TUI will open it when that plugin part is loaded.`,
            })
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            await ctx.session.synthetic({ sessionID, text: `Could not advance workflow: ${message}` })
          }
        },
      })
    })

    // /switch-model <providerID>/<modelID>
    // Switches the session's active model. With no argument it lists the
    // available models so the user knows what to pick.
    await ctx.command.transform((editor) => {
      editor.add({
        name: "switch-model",
        description: "Switch the session model: /switch-model <providerID>/<modelID>",
        execute: async ({ sessionID, prompt }) => {
          const target = (prompt.text ?? "").trim()

          const list = (models: { providerID: string; id: string }[]) =>
            models.map((m) => `  ${m.providerID}/${m.id}`).join("\n")

          // No argument: show what's available.
          if (!target) {
            const { data: models } = await ctx.model.list()
            await ctx.session.synthetic({
              sessionID,
              text: `Available models:\n${list(models)}\n\nUsage: /switch-model <providerID>/<modelID>`,
            })
            return
          }

          // Expect "providerID/modelID".
          const slash = target.indexOf("/")
          if (slash === -1) {
            await ctx.session.synthetic({
              sessionID,
              text: `Invalid model "${target}". Use the format <providerID>/<modelID>.`,
            })
            return
          }

          const providerID = target.slice(0, slash)
          const id = target.slice(slash + 1)

          const { data: models } = await ctx.model.list()
          const found = models.find((m) => m.providerID === providerID && m.id === id)
          if (!found) {
            await ctx.session.synthetic({
              sessionID,
              text: `Model "${target}" not found.\nAvailable models:\n${list(models)}`,
            })
            return
          }

          await ctx.session.switchModel({ sessionID, model: { providerID, id } })
          await ctx.session.synthetic({
            sessionID,
            text: `Switched model to ${providerID}/${id}.`,
          })
        },
      })
    })
  },
})
