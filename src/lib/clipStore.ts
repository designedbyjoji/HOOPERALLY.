/**
 * 賽事錄影 keeps the recording's pieces in IndexedDB as they come in, not in memory: a whole game is
 * hundreds of MB, more than a phone's browser tab is allowed to hold, and the browser stores IndexedDB
 * blobs on disk. It also means a recording survives the tab being closed or crashing; the page offers
 * it back on the next visit. One recording at a time.
 */

const DB = 'hooperally-gamecam'
const CHUNKS = 'chunks'
const META = 'meta'

let opening: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(CHUNKS, { autoIncrement: true })
      req.result.createObjectStore(META)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }).catch((e) => {
    opening = null
    throw e
  })
  return opening
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(store, mode)
        const req = fn(tx.objectStore(store))
        tx.oncomplete = () => resolve(req.result)
        tx.onerror = tx.onabort = () => reject(tx.error ?? req.error)
      }),
  )
}

/** Forget the stored recording. */
export async function clearClip(): Promise<void> {
  await run(CHUNKS, 'readwrite', (s) => s.clear())
  await run(META, 'readwrite', (s) => s.clear())
}

/** Starts a new recording of this type (after clearing the last one). */
export async function beginClip(type: string): Promise<void> {
  await clearClip()
  await run(META, 'readwrite', (s) => s.put({ type, startedAt: Date.now() }, 'clip'))
}

export const addChunk = (blob: Blob) => run(CHUNKS, 'readwrite', (s) => s.add(blob)).then(() => undefined)

/** 精華: the moments marked so far (seconds into the recording), kept with it. */
export async function saveMarks(marks: number[]): Promise<void> {
  const meta = (await run(META, 'readonly', (s) => s.get('clip'))) as object | undefined
  if (meta) await run(META, 'readwrite', (s) => s.put({ ...meta, marks }, 'clip'))
}

/** The stored recording's pieces, in order, or null if there is none. */
export async function readClip(): Promise<{ parts: Blob[]; type: string; startedAt: number; marks: number[] } | null> {
  const meta = (await run(META, 'readonly', (s) => s.get('clip'))) as { type: string; startedAt: number; marks?: number[] } | undefined
  if (!meta) return null
  const parts = (await run(CHUNKS, 'readonly', (s) => s.getAll())) as Blob[]
  return parts.length ? { parts, type: meta.type, startedAt: meta.startedAt, marks: meta.marks ?? [] } : null
}
