# PairMargin

Two readers annotate a short article about the Moon. If they edit the same note while disconnected, both versions appear beside the paragraph. Either reader can pick one or write a combined note. The earlier text stays in the history.

<details>
<summary>See how competing edits appear</summary>

![Two versions of a note beside the first paragraph of the Moon article await a decision from the readers.](docs/preview.png)

</details>

## Try it on one computer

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

[The browser](src/store.ts) saves changes to IndexedDB before sending anything. Each room and reader pair has its own copy. A service worker caches the article and app files for offline reload after its first installation. The sync pause applies to the current tab and survives a reload. Other tabs open as the **same reader** share local storage and can still sync.

[The client](src/app.ts) fetches the room when it opens, after a save, on reconnect and every 2.5 seconds. It sends missing revisions in batches of up to 32, with parents first. [The server](src/server.ts) validates each batch against the room and commits it in one SQLite transaction. Identical retries have no effect. A conflicting ID, a missing parent, a cycle or a link to a different note rejects the entire batch.

## Storage and limits

- Use fictional notes. Mira and Sol are labels. Anyone who can reach this local server can read or edit its rooms. There are no accounts or access controls.
- Saved history stays in browser storage and in `.pairmargin/notes.sqlite`. The app has no permanent deletion command. Unsaved drafts disappear when the editor closes. Clearing browser data before sync loses unsent edits.
- If the server stops, keep writing in the open tab. Restart it on the same port to sync again. Use `PORT` and `PAIRMARGIN_DB` to choose a different port or database before starting.
- A note holds up to 800 UTF-16 code units. The server accepts at most 1 MiB per request. Each reader receives the entire room history, so this design suits small reading groups.
- PairMargin currently supports one fixed article. A note belongs to a paragraph. The yellow marks highlight key phrases in paragraphs with notes.

## Run the checks

```sh
npm test
npx playwright install --only-shell chromium
npm run test:browser
```

The [model tests](test/model.test.mjs) cover replay, ordering, concurrent revisions and malformed histories. The [HTTP tests](test/server.test.mjs) reopen a real database after concurrent writes and check room isolation and rollback.

The [browser tests](test/reading.spec.mjs) disconnect one Chromium context, reload offline, reconnect and verify the result in a fresh context. A recovery test restores a long edit history to an empty local server. The tests also exercise the two-tab instructions, check narrow layouts and run automated accessibility checks on the article and resolution dialog. To use an existing Chromium binary, set `PAIRMARGIN_CHROMIUM` to its full path.
