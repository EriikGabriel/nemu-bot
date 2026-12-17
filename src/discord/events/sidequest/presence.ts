import { presenceChanged } from "@features/sidequest/sidequestPresence.js"
import { createEvent } from "#base"

export default createEvent({
  name: "sidequestPresence",
  event: "presenceUpdate",
  run: presenceChanged,
})
