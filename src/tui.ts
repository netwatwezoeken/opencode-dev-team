import { Plugin } from "@opencode/plugin/tui"
import { WORKFLOW_SESSION_MARKER } from "./workflow-constants.js"

export default Plugin.define({
  id: "nwwz-agentic-dev.tui",
  setup(context) {
    return context.data.on("session.created", (event) => {
      if (event.data.metadata?.[WORKFLOW_SESSION_MARKER] !== true) return

      context.ui.router.navigate({
        type: "session",
        sessionID: event.data.sessionID,
      })
    })
  },
})
