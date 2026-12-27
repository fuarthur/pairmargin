import { currentNotes, HistoryError, isParagraph, isRoom, maxLength, parseRevisions } from "./model.js"
import type { Paragraph, Reader, Revision } from "./model.js"
import { openBook } from "./store.js"

function element<T extends HTMLElement = HTMLElement>(selector: string) {
  const item = document.querySelector<T>(selector)
  if (!item) throw new Error(`Missing page element ${selector}`)
  return item
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = "") {
  const item = document.createElement(tag)
  item.textContent = text
  item.className = className
  return item
}

const params = new URLSearchParams(location.search)
const room = params.get("room") ?? "moon"
const reader: Reader = params.get("reader") === "Sol" ? "Sol" : "Mira"
const partner = reader === "Mira" ? "Sol" : "Mira"
const replica = `${room}/${reader}`
const samples = [
  { id: "c2aa69fd-c32e-4339-bb57-e252a73fcfc1", paragraph: 1, author: "Sol",
    text: "Could we model this with a lamp and a tennis ball? The lamp would be the Sun." },
  { id: "cfea0620-450d-404d-a4af-adbd506ada17", paragraph: 3, author: "Mira",
    text: "A quarter of a cycle is about a week. We could check the Moon again next Tuesday." }
]

const dialog = element<HTMLDialogElement>("#partner")
const roomName = element<HTMLInputElement>("#room-name")
const editor = element<HTMLDialogElement>("#editor")
const draft = element<HTMLTextAreaElement>("#draft")
const save = element<HTMLButtonElement>("#save")
const errorText = element("#edit-error")
const changed = element("#changed")
let editing: { paragraph: Paragraph, heads: Revision[] } | undefined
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

function attribution(version: Revision) {
  const name = make("strong", version.author, "by")
  name.dataset.author = version.author
  return name
}

function renderNote(heads: Revision[], history: Revision[]) {
  const note = make("article")
  const first = heads[0]
  if (!first) return note
  const split = heads.length > 1
  note.setAttribute("aria-label", split ? "Note with competing versions" : `${first.author}’s note`)
  note.dataset.note = first.note
  note.tabIndex = -1
  if (split) {
    note.className = "split"
    note.append(make("strong", `${heads.length} versions to review`))
  } else {
    note.dataset.author = first.author
  }
  for (const version of heads) {
    const card = make("div", "", "version")
    card.append(attribution(version), make("p", version.text))
    note.append(card)
  }

  const actions = make("div", "", "note-actions")
  const edit = make("button", split ? "Resolve" : "Edit")
  edit.onclick = () => editNote(first.paragraph, heads)
  actions.append(edit)
  const earlier = history.filter(v => v.note === first.note && !heads.includes(v))
  if (earlier.length) {
    const archive = make("details")
    archive.append(make("summary", `History (${earlier.length})`))
    for (const version of earlier.reverse()) {
      archive.append(attribution(version), make("p", version.text))
    }
    actions.append(archive)
  }
  note.append(actions)
  return note
}

const sections = document.querySelectorAll<HTMLElement>("#passage section")

function render(history: Revision[]) {
  const notes = currentNotes(history)
  const heads = editing?.heads
  const original = heads?.[0]
  if (editor.open && !draft.readOnly && heads && original) {
    const latest = notes.get(original.note)
    changed.hidden = latest?.length === heads.length && latest.every((v, i) => v.id === heads[i]?.id)
  }
  const count = element<HTMLAnchorElement>("#count")
  const conflicts = [...notes.values()].filter(heads => heads.length > 1)
  count.textContent = `${notes.size} ${notes.size === 1 ? "note" : "notes"}`
  if (conflicts.length) count.textContent += ` · ${conflicts.length} to resolve`
  count.href = conflicts.length ? "#unresolved" : "#passage"

  sections.forEach((section, index) => {
    const paragraph = index + 1
    if (!isParagraph(paragraph)) throw new Error("Unexpected passage.")
    const aside = section.querySelector("aside")
    if (!aside) throw new Error("Missing margin.")
    const versions = history.filter(r => r.paragraph === paragraph)
    const key = versions.map(r => r.id).join(",")
    if (aside.dataset.versions === key) return
    aside.dataset.versions = key
    aside.replaceChildren()
    section.classList.toggle("annotated", versions.length > 0)
    for (const heads of notes.values()) {
      if (heads[0]?.paragraph !== paragraph) continue
      aside.append(renderNote(heads, versions))
    }
    const add = make("button", "Add note", "add")
    add.setAttribute("aria-label", "Add note")
    add.onclick = () => editNote(paragraph, [])
    aside.append(add)
  })
  document.querySelector("#unresolved")?.removeAttribute("id")
  const firstSplit = document.querySelector("article.split")
  if (firstSplit) firstSplit.id = "unresolved"
}

function updateDraft() {
  element("#remaining").textContent = `${draft.value.length} / ${maxLength}`
  save.disabled = !draft.value.trim()
}

draft.maxLength = maxLength
draft.oninput = updateDraft
element("#cancel").onclick = () => editor.close()

function editNote(paragraph: Paragraph, heads: Revision[]) {
  const split = heads.length > 1
  const parent = heads[0]
  editing = { paragraph, heads }
  changed.hidden = true
  element("#edit-title").textContent = split ? "Resolve versions" : parent ? "Edit note" : "Add note"
  const section = sections.item(paragraph - 1)
  element(".source").textContent = `Paragraph ${paragraph} · ${section.querySelector("h2")?.textContent}`
  const choices = element("#versions")
  choices.replaceChildren()
  if (split) {
    choices.append(make("p", "Pick one version or write a combined note. All versions stay in history."))
    for (const version of heads) {
      const keep = make("button", `Use ${version.author}’s text`)
      keep.type = "button"
      keep.onclick = () => {
        if (draft.readOnly) return
        draft.value = version.text
        updateDraft()
        draft.focus()
      }
      const row = make("div")
      row.append(make("p", version.text), keep)
      choices.append(row)
    }
  }
  draft.value = split ? "" : parent?.text ?? ""
  element("#draft-label").textContent = split ? "Final note" : "Your note"
  save.textContent = split ? "Save resolution" : "Save note"
  errorText.hidden = true
  updateDraft()
  editor.showModal()
  draft.focus()
}

editor.oncancel = event => {
  if (draft.readOnly) event.preventDefault()
}

element<HTMLFormElement>("#edit-form").onsubmit = async event => {
  event.preventDefault()
  if (!editing || draft.readOnly || !draft.value.trim()) return
  const { paragraph, heads } = editing
  const id = crypto.randomUUID()
  const note = heads[0]?.note ?? id
  const cancel = element<HTMLButtonElement>("#cancel")
  save.disabled = true
  cancel.disabled = true
  draft.readOnly = true
  try {
    await apply(parseRevisions([{
      id, note, paragraph, author: reader, text: draft.value.trim(),
      parents: heads.map(version => version.id)
    }]))
    editor.close()
    document.querySelector<HTMLElement>(`article[data-note="${note}"]`)?.focus()
    display("Saved locally")
    requestSync()
  } catch {
    errorText.textContent = "Cannot save in this browser. Copy your text and check site storage."
    errorText.hidden = false
  } finally {
    draft.readOnly = false
    cancel.disabled = false
    updateDraft()
  }
}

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
    const seed = room === "moon" ? samples.map(v => ({ ...v, note: v.id, parents: [] })) : []
    await apply(parseRevisions(seed))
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

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {
    element("footer").prepend("Offline reload is unavailable. Keep this tab open. ")
  })
}
start()
