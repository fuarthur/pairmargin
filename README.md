# PairMargin

[Open the live demo](https://fuarthur.github.io/pairmargin/)

Two readers mark up a short lesson about the Moon. If they change the same note offline, PairMargin keeps both versions. They can choose one, combine the text or write a new note. Every earlier version remains readable.

## Try it in one browser

1. Select **Try a conflict**. Mira and Sol each revise the same note from their own copy of the lesson.
2. Select **Combine both**. Edit the result if you like, then select **Save resolution**.
3. Switch to **Sol** and open **Show history**. The original note and both edits are still there.

To try your own example, choose **Pause sync**, edit a note as Mira and change that same note as Sol. Reload between edits if you like. Select **Resume sync**, then **Resolve**.

[The demo](src/demo.ts) runs entirely in your browser. It uses IndexedDB to keep both copies in this browser profile. Sharing the URL opens a separate notebook for each visitor. If site storage is unavailable, a warning explains that the demo lasts only in this tab. **Reset demo** restores the original samples and clears the demo history in this profile, including other open tabs. Use fictional notes.

![Two versions of the lamp experiment appear in the margin of the Moon lesson.](docs/preview.png)

## Run the local server

Use Node.js 24.13 or newer and a current Chromium browser.

```sh
npm ci
npm start
```

1. Open [Mira's copy](http://127.0.0.1:4387/). The `moon` room starts with two fictional notes.
2. Click **Read together**, then **Open Sol’s copy**. Wait until both tabs show **Synced**.
3. In Mira's tab, click the pause button beside **Synced**. Edit the note beside *Borrowed light* and save.
4. Edit that same note in Sol's tab. Save a different idea.
5. Resume sync in Mira's tab. Both copies show both versions. Click **Resolve** and save your choice.
6. Open **History** to read the earlier versions.

Click the room name to start an empty room. Use 1 to 32 lowercase letters, digits or hyphens. The server listens on `127.0.0.1`. The two readers can use different browser profiles on the same machine.

## How edits survive a disconnect

A note starts with a unique revision ID. Each edit records the versions visible **when the editor opened**. An edit never replaces an existing record. A note shows every revision that no later edit names as a parent.

```text
Original note
  ├── Mira's edit ─┐
  └── Sol's edit ──┴── Agreed text
```

If another edit arrives while the agreement is being written, that edit stays visible for a new decision. Independent notes keep separate histories, even in the same paragraph.

Both editions use the same [revision graph](src/model.ts), [editor](src/reader.ts) and [IndexedDB transactions](src/store.ts). A service worker saves the article and app files after the first online visit for offline reloads. The cache is scoped to the project path and versioned with its contents.

### Browser demo

[The notebook](src/notebook.ts) keeps separate revision lists while sync is paused. Resuming reconciles both in one transaction. **Try a conflict** creates two edits from the original sample through that same save and resume path.

The pause applies to both readers in this browser profile. A BroadcastChannel tells other tabs to reread the notebook. Reset assigns a new notebook ID. An editor left open in another tab can still show its draft for copying, but cannot save it over the new samples.

### Local server

[The client](src/app.ts) fetches the room when it opens, after a save, on reconnect and every 2.5 seconds. It sends missing revisions in batches of up to 32, with parents first. [The server](src/server.ts) validates each batch against the room and commits it in one SQLite transaction. Identical retries have no effect. A conflicting ID, a missing parent, a cycle or a link to a different note rejects the entire batch.

Each room and reader pair has its own copy. The sync pause applies to the current tab and survives a reload. Other tabs open as the **same reader** share local storage and can still sync.

## Storage and limits

- Use fictional notes. Mira and Sol are labels. Anyone who can reach the local server can read or edit its rooms. There are no accounts or access controls.
- In server mode, saved history stays in browser storage and in `.pairmargin/notes.sqlite`. The server has no permanent deletion command. Both editions discard unsaved drafts when you close the editor. Clearing browser data before sync loses unsent edits.
- If the server stops, keep writing in the open tab. Restart it on the same port to sync again. Use `PORT` and `PAIRMARGIN_DB` to choose a different port or database before starting.
- A note holds up to 800 UTF-16 code units. If two versions together exceed the limit, write a shorter resolution. The full versions stay in history.
- The server accepts at most 1 MiB per request. Each reader receives the entire room history, so this design suits small reading groups.
- PairMargin currently supports one fixed article. A note belongs to a paragraph. The yellow marks highlight key phrases in paragraphs with notes.

## Build the static demo

```sh
npm ci --ignore-scripts
npm run build:demo
```

Serve only `dist/` at a directory URL such as `/pairmargin/`. Use HTTPS or localhost for offline reloads. The [build script](scripts/build.mjs) includes the browser modules and article assets. The Node.js server stays in `build/`. The demo includes only fictional sample notes and the project’s own scripts.

## Run the checks

```sh
npm test
npx playwright install --only-shell chromium
npm run test:browser
```

The [model](test/model.test.mjs) and [notebook](test/notebook.test.mjs) tests cover replay, ordering, concurrent edits, invalid histories and stale writes after reset. The [HTTP tests](test/server.test.mjs) reopen a real database after concurrent writes and check room isolation and rollback.

The [demo tests](test/demo.spec.mjs) mount the production files at `/pairmargin/`. They exercise both readers, offline reloads, cross-tab changes, reset, storage restrictions, isolated browser profiles and a second site on the same origin.

The [server browser tests](test/reading.spec.mjs) disconnect one Chromium context, reload offline, reconnect and verify the result in a fresh context. A recovery test restores a long edit history to an empty local server. Both suites exercise small screens and run automated accessibility checks. To use an existing Chromium binary, set `PAIRMARGIN_CHROMIUM` to its full path.

## Publish the demo

Run the **Publish PairMargin demo** workflow on a tested `main` commit. The build publishes only the static files in `dist/` and the link preview image. A push runs the checks without replacing the live site.
