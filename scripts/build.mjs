import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"

const shared = ["model.js", "reader.js", "store.js", "styles.css", "mark.svg"]

function build(directory, template, scripts) {
  const read = name => readFileSync("web/" + name, "utf8")
  const html = read(template).replace(/\{\{(cover|passage|editor)\}\}/g, (_, part) => read(part + ".html").trimEnd())
  const resources = new Map([["index.html", html]])
  for (const file of [...shared, ...scripts]) {
    const origin = file.endsWith(".js") ? "build/" : "web/"
    resources.set(file, readFileSync(origin + file, "utf8"))
  }

  const source = read("sw.js")
  const version = createHash("sha256").update(source).update(JSON.stringify([...resources])).digest("hex")
  const manifest = JSON.stringify({ files: [...resources.keys()], version })
  for (const [name, data] of resources) {
    if (directory !== "build" || !name.endsWith(".js")) writeFileSync(directory + "/" + name, data)
  }
  writeFileSync(directory + "/sw.js", "const manifest = " + manifest + "\n" + source)
}

build("build", "index.html", ["app.js"])
rmSync("dist", { recursive: true, force: true })
mkdirSync("dist")
build("dist", "demo.html", ["demo.js", "notebook.js", "demo.css"])
