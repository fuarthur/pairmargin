import { test } from "node:test"
import assert from "node:assert/strict"
import { currentNotes, HistoryError, moonNotes } from "../build/model.js"
import { loadNotebook, transition, StaleNotebook } from "../build/notebook.js"

const first = moonNotes[0]
const start = () => loadNotebook(undefined)
const step = (state, action) => transition(state, state.generation, action)
const save = version => ({ type: "save", version })
function edit(author, text, parents = [first.id]) {
  return { ...first, author, id: crypto.randomUUID(), text, parents }
}

test("pausing separates the readers across reloads and resuming keeps every change", () => {
  let state = step(start(), { type: "pause" })
  const mira = edit("Mira", "First draft")
  const second = edit("Mira", "Final draft", [mira.id])
  const sol = edit("Sol", "Other reading")
  for (const rev of [mira, second, sol]) state = step(state, save(rev))
  state = loadNotebook(structuredClone(state))
  assert.equal(state.paused, true)
  assert.deepEqual(currentNotes(state.copies.Mira).get(first.id), [second])
  assert.deepEqual(currentNotes(state.copies.Sol).get(first.id), [sol])
  const merged = step(state, { type: "resume" })
  assert.deepEqual(merged.copies.Mira, merged.copies.Sol)
  assert.deepEqual(currentNotes(merged.copies.Sol).get(first.id).map(v => v.text).sort(), ["Final draft", "Other reading"])
  assert.deepEqual(step(merged, { type: "resume" }), merged)
  assert.deepEqual(step(merged, save(sol)), merged)
})

test("the guided conflict branches off a single note, resolves normally and can only run once", () => {
  const conflict = step(start(), { type: "example" })
  const heads = currentNotes(conflict.copies.Mira).get(first.id)
  assert.deepEqual(heads.map(r => r.author).sort(), ["Mira", "Sol"])
  assert.ok(heads.every(r => r.parents.length === 1 && r.parents[0] === first.id))
  assert.deepEqual(step(conflict, { type: "example" }), conflict)
  const agreed = edit("Mira", "Both ideas", heads.map(h => h.id).sort())
  const resolved = step(conflict, save(agreed))
  assert.deepEqual(currentNotes(resolved.copies.Sol).get(first.id), [agreed])
  assert.equal(resolved.copies.Sol.filter(v => v.note === first.id).length, 4)
  assert.deepEqual(step(resolved, { type: "example" }), resolved)
})

test("a stale example action never overwrites manual work or reconnects a paused notebook", () => {
  const paused = step(start(), { type: "pause" })
  assert.deepEqual(step(paused, { type: "example" }), paused)
  const changed = step(start(), save(edit("Mira", "My own note")))
  assert.deepEqual(step(changed, { type: "example" }), changed)
})

test("reset invalidates every other tab’s open editor and outstanding commands", () => {
  const old = step(start(), { type: "example" })
  const fresh = step(old, { type: "reset" })
  assert.notEqual(old.generation, fresh.generation)
  assert.deepEqual(fresh.copies, { Mira: moonNotes, Sol: moonNotes })
  for (const action of [save(edit("Sol", "Stale draft")), { type: "reset" }, { type: "pause" }]) {
    assert.throws(() => transition(fresh, old.generation, action), StaleNotebook)
  }
})

test("reject invalid storage without silently replacing it with sample notes", () => {
  const initial = start()
  for (const value of [null, {}, { ...initial, paused: "yes" }, { ...initial, copies: { Sol: [first] } },
    { ...initial, copies: { Mira: [first, first], Sol: moonNotes } },
    { ...initial, copies: { Mira: [edit("Sol", "No parent")], Sol: [] } }]) {
    assert.throws(() => loadNotebook(value), HistoryError)
  }
})
