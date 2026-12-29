import { once } from "node:events"
import { createServer } from "node:http"
import { readdirSync, readFileSync } from "node:fs"
import { extname } from "node:path"

export async function serveDemo() {
  const files = new Map(readdirSync("dist").map(name => [name, readFileSync("dist/" + name)]))
  const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml" }
  const requests = []
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost")
    requests.push([request.method, url.pathname])
    const path = /^\/(pairmargin|other)\/([^/]*)$/.exec(url.pathname)
    const name = path?.[2] || "index.html"
    if (!path || request.method !== "GET" || !files.has(name)) {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, { "Content-Type": types[extname(name)] + "; charset=utf-8" })
    response.end(files.get(name))
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const origin = "http://127.0.0.1:" + server.address().port
  return {
    url: origin + "/pairmargin/", origin, requests,
    close: async () => {
      const done = once(server, "close")
      server.close()
      server.closeAllConnections()
      await done
    }
  }
}
