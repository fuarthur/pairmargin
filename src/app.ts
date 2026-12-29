import { HistoryError, isRoom, moonNotes, parseRevisions, type Reader, type Revision } from "./model.js"
import { attachNotebook, element, setupOffline } from "./reader.js"
import { openBook } from "./store.js"

const params = new URLSearchParams(location.search)
const room = params.get("room") ?? "moon"
const reader: Reader = params.get("reader") === "Sol" ? "Sol" : "Mira"
const partner = reader === "Mira" ? "Sol" : "Mira"
const replica = `${room}/${reader}`
const dialog = element<HTMLDialogElement>("#partner")
const roomName = element<HTMLInputElement>("#room-name")
const pause = element<HTMLButtonElement>("#sync")
const notice = element("#notice")
const connection = element("#connection")

function showRoom() {
  roomName.value = isRoom(room) ? room : "moon"
  dialog.showModal()
}

element("#reader").textContent = reader
element("#room").textContent = isRoom(room) ? room : "Choose a room"
element("#partner-current").textContent = reader
const link = element<HTMLAnchorElement>("#partner-link")
link.textContent = `Open ${partner}’s copy`
link.href = `/?room=${isRoom(room) ? room : "moon"}&reader=${partner}`
for (const id of ["#invite", "#guide", "#room"]) element(id).onclick = showRoom

element<HTMLFormElement>("#change-room").onsubmit = event => {
  event.preventDefault()
  location.search = new URLSearchParams({ room: roomName.value, reader }).toString()
}

const { render } = attachNotebook(async edit => {
  await apply(parseRevisions([{ ...edit, author: reader }]))
  display("Saved locally")
  requestSync()
})

let saveLocal: Awaited<ReturnType<typeof openBook>>
async function apply(changes: Revision[]) {
  const history = await saveLocal(changes)
  render(history)
  return history
}

function display(message: string, help = "") {
  if (connection.textContent !== message) connection.textContent = message
  connection.classList.toggle("ok", message === "Synced")
  notice.hidden = !help
  if (notice.textContent !== help) notice.textContent = help
}

const endpoint = `/api/rooms/${room}`
async function exchange(signal: AbortSignal, changes?: Revision[]) {
  const response = await fetch(endpoint, {
    method: changes ? "POST" : "GET",
    body: changes ? JSON.stringify(changes) : undefined,
    headers: changes ? { "Content-Type": "application/json" } : {},
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)])
  })
  if (!response.ok) throw new HistoryError("Sync rejected.")
  return parseRevisions(await response.json())
}

let paused = false
let running: AbortController | undefined
let queued = false

async function requestSync() {
  const mode = paused ? "Resume sync" : "Pause sync"
  pause.title = mode
  pause.setAttribute("aria-label", mode)
  pause.classList.toggle("paused", paused)
  if (paused || !navigator.onLine) {
    running?.abort()
    display(paused ? "Sync paused" : "Offline", "Notes stay in this browser until sync resumes.")
    return
  }
  if (running) {
    queued = true
    return
  }
  running = new AbortController()
  const signal = running.signal
  try {
    const remote = await exchange(signal)
    const history = await apply(remote)
    const known = new Set(remote.map(version => version.id))
    const missing = history.filter(version => !known.has(version.id))
    for (let i = 0; i < missing.length; i += 32) {
      await apply(await exchange(signal, missing.slice(i, i + 32)))
    }
    if (!signal.aborted && !queued) display("Synced")
  } catch (error) {
    if (signal.aborted) return
    if (error instanceof HistoryError) {
      display("Sync problem", "The room could not accept these notes. Your local copy is intact. Try another room.")
    } else {
      display("Disconnected", "Cannot reach the room. Keep writing here. PairMargin will retry automatically.")
    }
  } finally {
    running = undefined
    if (queued) {
      queued = false
      requestSync()
    }
  }
}

async function start() {
  if (!isRoom(room)) {
    pause.disabled = true
    display("Unavailable", "Invalid room name. Choose a room to begin.")
    return
  }
  try {
    saveLocal = await openBook(replica)
    await apply(room === "moon" ? moonNotes : [])
  } catch {
    pause.disabled = true
    display("Unavailable", "Cannot open this notebook. Allow site storage in your browser and reload.")
    return
  }

  paused = sessionStorage.getItem(replica) === "paused"
  pause.onclick = () => {
    paused = !paused
    sessionStorage.setItem(replica, paused ? "paused" : "online")
    requestSync()
  }
  window.addEventListener("online", requestSync)
  window.addEventListener("offline", requestSync)
  window.addEventListener("focus", requestSync)
  window.setInterval(requestSync, 2500)
  requestSync()
}

setupOffline()
start()
