import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { once } from "node:events"
import { createApp } from "../build/server.js"

async function start(t, path = ":memory:") {
  const app = createApp(path)
  app.listen(0, "127.0.0.1")
  await once(app, "listening")
  const close = async () => {
    if (!app.listening) return
    app.close()
    await once(app, "close")
  }
  t.after(close)
  const base = `http://127.0.0.1:${app.address().port}/api/rooms/`
  return {
    close,
    read: async room => (await fetch(base + room)).json(),
    post: (room, revisions, headers) => fetch(base + room, {
      method: "POST", headers: { "content-type": "application/json", ...headers },
      body: typeof revisions === "string" ? revisions : JSON.stringify(revisions)
    })
  }
}

function root(text) {
  const id = crypto.randomUUID()
  return { id, note: id, parents: [], paragraph: 1, author: "Mira", text }
}

test("concurrent writes and retries survive a restart without crossing rooms", async t => {
  const dir = await mkdtemp(join(tmpdir(), "pairmargin-"))
  const path = join(dir, "test.sqlite")
  const server = await start(t, path)
  const original = root("Original")
  const a = { ...original, id: crypto.randomUUID(), parents: [original.id], text: "Left" }
  const b = { ...a, id: crypto.randomUUID(), text: "Right", author: "Sol" }
  const batches = [[a, original], [original, b], [original, a]]
  const responses = await Promise.all(batches.map(batch => server.post("moon", batch)))
  for (const response of responses) assert.equal(response.status, 200)
  assert.deepEqual(await server.read("mars"), [])
  assert.equal((await server.post("mars", [a])).status, 400)
  await server.close()
  const restart = await start(t, path)
  const results = await restart.read("moon")
  assert.deepEqual(results.map(item => item.text).sort(), ["Left", "Original", "Right"])
  assert.deepEqual(await restart.read("mars"), [])
  await restart.close()
  await rm(dir, { recursive: true })
})

test("one invalid revision rejects the entire batch and rolls back", async t => {
  const server = await start(t)
  const existing = root("Unchanged")
  await server.post("orbit", [existing])
  const corrupt = { ...existing, text: "Different text at same ID" }
  assert.equal((await server.post("orbit", [root("Fresh"), corrupt])).status, 400)
  assert.deepEqual(await server.read("orbit"), [existing])
  assert.equal((await server.post("orbit", [root("Later")])).status, 200)
})

test("reject malformed requests, invalid room names, oversized input and foreign origins", async t => {
  const server = await start(t)
  assert.equal((await server.post("moon", "{")).status, 400)
  assert.equal((await server.post("moon", " ".repeat(1_048_577))).status, 413)
  assert.equal((await server.post("bad/name", [])).status, 404)
  assert.equal((await server.post("moon", [], { "content-type": "text/plain" })).status, 415)
  assert.equal((await server.post("moon", [root("Blocked")], { origin: "https://example.org" })).status, 403)
  assert.deepEqual(await server.read("moon"), [])
})
