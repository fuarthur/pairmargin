import { combine, parseRevisions, type Revision } from "./model.js"

export async function openBook(replica: string) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("pairmargin", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("books")
    open.onerror = () => reject(open.error)
    open.onsuccess = () => resolve(open.result)
  })
  db.onversionchange = () => db.close()

  return (changes: readonly Revision[]) => new Promise<Revision[]>((saved, failed) => {
    const tx = db.transaction("books", "readwrite")
    const books = tx.objectStore("books")
    const read = books.get(replica)
    tx.onabort = () => failed(tx.error)
    read.onsuccess = () => {
      try {
        const stored = parseRevisions(read.result ?? [])
        const merged = combine(stored, changes)
        if (merged.length !== stored.length) books.put(merged, replica)
        tx.oncomplete = () => saved(merged)
      } catch (error) {
        tx.abort()
        failed(error)
      }
    }
  })
}
