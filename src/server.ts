import { createServer, type IncomingMessage } from "node:http"
import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { combine, HistoryError, isRoom, parseRevisions, type Revision } from "./model.js"

const files = new Map([
  ["/", ["../web/index.html", "text/html"]],
  ["/styles.css", ["../web/styles.css", "text/css"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/reader.js", ["reader.js", "text/javascript"]],
  ["/store.js", ["store.js", "text/javascript"]],
  ["/model.js", ["model.js", "text/javascript"]],
  ["/sw.js", ["../web/sw.js", "text/javascript"]],
  ["/mark.svg", ["../web/mark.svg", "image/svg+xml"]]
] satisfies [string, [string, string]][])

function openRooms(filename: string) {
  mkdirSync(dirname(filename), { recursive: true })
  const db = new DatabaseSync(filename)
  db.exec(`CREATE TABLE IF NOT EXISTS revisions (
    room TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(room, id)
  ) STRICT`)
  const select = db.prepare("SELECT data FROM revisions WHERE room = ? ORDER BY id")
  const insert = db.prepare("INSERT INTO revisions(room, id, data) VALUES (?, ?, ?)")

  function read(room: string) {
    return parseRevisions(select.all(room).map(row => JSON.parse(String(row.data))))
  }

  function append(room: string, revisions: Revision[]) {
    db.exec("BEGIN IMMEDIATE")
    try {
      const stored = read(room)
      const combined = combine(stored, revisions)
      const known = new Set(stored.map(revision => revision.id))
      for (const revision of combined) {
        if (!known.has(revision.id)) insert.run(room, revision.id, JSON.stringify(revision))
      }
      db.exec("COMMIT")
      return combined
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }
  }

  return { read, append, close: () => db.close() }
}

async function readBatch(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > 1_048_576) {
      request.resume()
      return null
    }
    chunks.push(chunk)
  }
  try {
    return parseRevisions(JSON.parse(Buffer.concat(chunks).toString("utf8")))
  } catch (error) {
    if (error instanceof SyntaxError) throw new HistoryError("Expected JSON.")
    throw error
  }
}

export function createApp(filename: string) {
  const rooms = openRooms(filename)
  const server = createServer(async (request, response) => {
    const send = (status: number, value: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" })
      response.end(JSON.stringify(value))
    }
    response.setHeader("Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
    response.setHeader("X-Content-Type-Options", "nosniff")
    response.setHeader("Cache-Control", "no-store")

    const { host, origin } = request.headers
    const port = request.socket.localPort
    if ((host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) ||
        (origin && origin !== `http://${host}`)) {
      return send(403, "Use this computer's local room address.")
    }

    try {
      const path = request.url?.split("?")[0] ?? ""
      const file = files.get(path)
      if (file && request.method === "GET") {
        const [name, mime] = file
        const content = readFileSync(join(import.meta.dirname, name))
        response.writeHead(200, { "Content-Type": `${mime}; charset=utf-8` })
        response.end(content)
        return
      }
      const room = path.slice("/api/rooms/".length)
      if (!path.startsWith("/api/rooms/") || !isRoom(room)) return send(404, "Unknown room or path.")
      if (request.method === "GET") return send(200, rooms.read(room))
      if (request.method !== "POST") return send(405, "Use GET or POST.")
      if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
        return send(415, "Send application/json.")
      }
      const changes = await readBatch(request)
      if (changes === null) return send(413, "Limit each batch to 1 MiB.")
      send(200, rooms.append(room, changes))
    } catch (error) {
      if (error instanceof HistoryError) return send(400, error.message)
      send(500, "Cannot open the reading room. Check the server and disk.")
    }
  })
  server.once("close", rooms.close)
  return server
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4387)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT.")
  const server = createApp(process.env.PAIRMARGIN_DB ?? ".pairmargin/notes.sqlite")
  server.listen(port, "127.0.0.1", () => {
    process.stdout.write(`Open http://127.0.0.1:${port}/\n`)
  })
}
