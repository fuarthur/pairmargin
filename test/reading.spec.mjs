import { once } from "node:events"
import { test as base, expect } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"
import { createApp } from "../build/server.js"

async function listen(port = 0) {
  const server = createApp(":memory:")
  server.listen(port, "127.0.0.1")
  await once(server, "listening")
  return server
}

async function stop(server) {
  if (!server.listening) return
  const stopped = once(server, "close")
  server.close()
  server.closeAllConnections()
  await stopped
}

const test = base.extend({
  url: async ({}, use) => {
    const server = await listen()
    try {
      await use(`http://127.0.0.1:${server.address().port}/`)
    } finally {
      await stop(server)
    }
  }
})

const button = (container, name) => container.getByRole("button", { name, exact: true })
const margin = (page, paragraph) => page.getByRole("complementary", { name: `Notes for paragraph ${paragraph}` })
const synced = page => expect(page.getByText("Synced", { exact: true })).toBeVisible()

async function write(page, paragraph, action, text) {
  await button(margin(page, paragraph), action).click()
  await page.getByLabel("Your note").fill(text)
  await button(page, "Save note").click()
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(margin(page, paragraph).getByText(text, { exact: true })).toBeVisible()
}

async function checkA11y(page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze()
  expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([])
}

test("independent offline edits survive reload, conflict, explicit merge and a fresh reader", async ({ browser, url }) => {
  const left = await browser.newContext()
  const right = await browser.newContext()
  const mira = await left.newPage()
  const sol = await right.newPage()
  try {
    await mira.goto(url)
    await synced(mira)
    await mira.evaluate(async () => { await navigator.serviceWorker.ready })
    await sol.goto(url + "?reader=Sol")
    await synced(sol)

    await left.setOffline(true)
    await expect(mira.getByText("Offline", { exact: true })).toBeVisible()
    await write(mira, 1, "Edit", "I will hold the ball.")
    await write(mira, 1, "Edit", "I will hold the ball at arm’s length.")
    await write(mira, 4, "Add note", "Which way does the orbit tilt?")
    await mira.reload()
    await expect(margin(mira, 1)).toContainText("at arm’s length")
    await expect(margin(mira, 4)).toContainText("Which way")
    await expect(margin(sol, 1)).not.toContainText("arm’s length")

    await write(sol, 1, "Edit", "I can bring a lamp.")
    await write(sol, 4, "Add note", "Draw the plane of the orbit.")
    await synced(sol)
    await left.setOffline(false)
    for (const page of [mira, sol]) {
      const notes = margin(page, 1)
      await expect(button(notes, "Resolve")).toBeVisible()
      await expect(notes.getByText("I will hold the ball at arm’s length.")).toBeVisible()
      await expect(notes.getByText("I can bring a lamp.")).toBeVisible()
      await expect(margin(page, 4).getByRole("article")).toHaveCount(2)
    }

    await button(margin(mira, 1), "Resolve").click()
    await checkA11y(mira)
    await button(mira, "Combine both").click()
    await expect(mira.getByLabel("Final note")).toHaveValue(/I can bring a lamp[.]/)
    await expect(mira.getByLabel("Final note")).toHaveValue(/at arm’s length[.]/)
    await mira.getByLabel("Final note").fill("Sol brings the lamp. Mira holds the ball.")
    await button(mira, "Save resolution").click()
    await expect(margin(sol, 1)).toContainText("Sol brings the lamp.")
    await expect(button(margin(sol, 1), "Resolve")).toHaveCount(0)
    await margin(sol, 1).getByText("History (4)").click()
    await expect(margin(sol, 1).getByText("I can bring a lamp.")).toBeVisible()
    await expect(margin(sol, 1).getByText("I will hold the ball at arm’s length.")).toBeVisible()

    const fresh = await browser.newContext()
    try {
      const reader = await fresh.newPage()
      await reader.goto(url)
      await synced(reader)
      await expect(margin(reader, 1)).toContainText("Sol brings the lamp.")
      await expect(margin(reader, 4).getByRole("article")).toHaveCount(2)
    } finally {
      await fresh.close()
    }
  } finally {
    await left.close()
    await right.close()
  }
})

test("an open editor retains its original parent when another reader syncs", async ({ page, url }) => {
  await page.goto(url)
  await synced(page)
  await button(page, "Read together").click()
  const partnerTab = page.waitForEvent("popup")
  await page.getByRole("link", { name: "Open Sol’s copy" }).click()
  const sol = await partnerTab
  await synced(sol)
  await button(page, "Close").click()
  await button(margin(page, 1), "Edit").click()
  await page.getByLabel("Your note").fill("A draft started first.")
  await write(sol, 1, "Edit", "A remote change saved first.")
  await expect(page.getByText(/Another version arrived/)).toBeVisible()
  await expect(page.getByLabel("Your note")).toHaveValue("A draft started first.")
  await button(page, "Save note").click()
  await expect(margin(page, 1).getByRole("article")).toBeFocused()
  await button(margin(page, 1), "Resolve").click()
  await button(page, "Use Sol’s text").click()
  await button(page, "Save resolution").click()
  await expect(margin(sol, 1).getByText("History (3)")).toBeVisible()
  await expect(margin(sol, 1).getByText("A remote change saved first.").first()).toBeVisible()
})

test("a paused tab stays separate, validates input and displays note text literally", async ({ page, url }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url)
  await synced(page)
  await checkA11y(page)
  await button(page, "Read together").click()
  await page.getByLabel("Open or start a room").fill("room-2")
  await button(page, "Open room").click()
  await expect(page.getByText("0 notes")).toBeVisible()
  await button(page, "Pause sync").click()
  await button(margin(page, 2), "Add note").click()
  await page.getByLabel("Your note").fill("   ")
  await expect(button(page, "Save note")).toBeDisabled()
  await page.keyboard.press("Escape")
  const literal = "<em>Full moon</em> " + "x".repeat(360)
  await write(page, 2, "Add note", literal)
  await expect(margin(page, 2).locator("em")).toHaveCount(0)
  await page.reload()
  await expect(button(page, "Resume sync")).toBeVisible()
  await expect(margin(page, 2)).toContainText(literal)
  const remote = await page.request.get(url + "api/rooms/room-2")
  expect(await remote.json()).toEqual([])
  for (const width of [320, 390, 720, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await button(page, "Resume sync").click()
  await synced(page)
  await page.goto(url + "?room=room-2&reader=Sol")
  await expect(margin(page, 2)).toContainText(literal)
  await page.goto(url)
  await synced(page)
  await expect(margin(page, 2).getByRole("article")).toHaveCount(0)
  await page.goto(url + "?room=bad%2Fname")
  await expect(page.getByText(/Invalid room name/)).toBeVisible()
  await expect(button(page, "Pause sync")).toBeDisabled()
})

test("a notebook rebuilds an empty server after an outage, including a long edit chain", async ({ page }) => {
  let server = await listen()
  const { port } = server.address()
  const url = `http://127.0.0.1:${port}/`
  const endpoint = url + "api/rooms/recovery"
  try {
    const note = crypto.randomUUID()
    const history = [{ id: note, note, paragraph: 2, parents: [], author: "Sol", text: "Original" }]
    for (let i = 1; i <= 40; i++) {
      history.push({ ...history[0], id: crypto.randomUUID(), parents: [history.at(-1).id], text: `Draft ${i}` })
    }
    const response = await page.request.post(endpoint, { data: [...history].reverse() })
    expect(response.status()).toBe(200)
    await page.goto(url + "?room=recovery")
    await synced(page)
    await expect(margin(page, 2).getByText("Draft 40")).toBeVisible()
    await stop(server)
    await write(page, 2, "Edit", "Saved without the server.")
    await expect(page.getByText("Disconnected", { exact: true })).toBeVisible()

    server = await listen(port)
    await synced(page)
    const restored = await (await page.request.get(endpoint)).json()
    expect(restored).toHaveLength(history.length + 1)
    expect(restored).toEqual(expect.arrayContaining(history))
    expect(restored).toContainEqual(expect.objectContaining({
      parents: [history.at(-1).id], text: "Saved without the server."
    }))
  } finally {
    await stop(server)
  }
})
