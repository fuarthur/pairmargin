import test from "node:test"
import assert from "node:assert/strict"
import { combine, currentNotes, HistoryError, parseRevisions } from "../build/model.js"

function id(n) {
  return `aadd0022-0101-4444-9999-${String(n).padStart(12, "0")}`
}

const [root, independent, first, second, resolution, late] = parseRevisions([
  { id: id(1), note: id(1), paragraph: 1, author: "Mira", text: "One", parents: [] },
  { id: id(2), note: id(2), paragraph: 1, author: "Sol", text: "Separate", parents: [] },
  { id: id(3), note: id(1), paragraph: 1, author: "Mira", text: "A", parents: [id(1)] },
  { id: id(4), note: id(1), paragraph: 1, author: "Sol", text: "B", parents: [id(1)] },
  { id: id(5), note: id(1), paragraph: 1, author: "Mira", text: "AB", parents: [id(3), id(4)] },
  { id: id(6), note: id(1), paragraph: 1, author: "Sol", text: "C", parents: [id(4)] }
])

test("different delivery orders and repeated sends leave both edits and an independent note", () => {
  const mira = combine([root, first], [root, independent, second])
  const sol = combine([second, independent, root], [first, root, first])
  assert.deepEqual(mira, sol)
  assert.deepEqual(combine(mira, sol), mira)
  const notes = currentNotes(mira)
  assert.equal(notes.size, 2)
  assert.deepEqual(notes.get(id(1)), [first, second])
  assert.deepEqual(notes.get(id(2)), [independent])
})

test("a merge retires only its chosen versions and preserves unseen work", () => {
  const merged = combine([], [resolution, first, second, root])
  assert.deepEqual(currentNotes(merged).get(id(1)), [resolution])
  assert.deepEqual(currentNotes(combine(merged, [late])).get(id(1)), [resolution, late])
  assert.deepEqual(combine(merged, [first, root]), merged)
})

test("the same merge can arrive with its parents in either order", () => {
  const reversed = parseRevisions([{ ...resolution, parents: [...resolution.parents].reverse() }])
  const merged = combine([], [root, first, second, resolution])
  assert.deepEqual(combine(merged, reversed), merged)
})

test("reject conflicting IDs, missing parents, cross-note links, jumps between paragraphs and cycles", () => {
  for (const invalid of [
    [{ ...root, text: "replacement" }], [resolution],
    [{ ...first, parents: [independent.id] }], [{ ...first, paragraph: 2 }],
    [{ ...first, parents: [] }], [{ ...first, parents: [first.id] }],
    [{ ...first, parents: [second.id] }, { ...second, parents: [first.id] }]
  ]) assert.throws(() => combine([root, independent], invalid), HistoryError)
})

test("reject malformed source records before they enter local or shared storage", () => {
  for (const bad of [
    null, {}, [1], [null], [{ ...root, author: "Someone" }], [{ ...root, id: "bad" }],
    [{ ...root, paragraph: 0 }], [{ ...root, text: "  " }], [{ ...root, text: "x".repeat(801) }],
    [{ ...root, parents: [root.id, root.id] }]
  ]) assert.throws(() => parseRevisions(bad), HistoryError)
})


test("batches can replay a long, out-of-order edit chain with each parent before its child", () => {
  const edits = [root]
  for (let i = 2; i <= 89; i++) {
    edits.push({ ...root, id: id(100 - i), text: String(i), parents: [edits.at(-1).id] })
  }
  const ordered = combine([], [...edits].reverse())
  let delivered = []
  for (let i = 0; i < ordered.length; i += 32) {
    const batch = ordered.slice(i, i + 32)
    delivered = combine(delivered, batch)
    assert.deepEqual(combine(delivered, batch), delivered)
  }
  assert.deepEqual(delivered, edits)
  assert.deepEqual(currentNotes(delivered).get(root.id), [edits.at(-1)])
})
