// Only the current tab keeps the server capability. Audio chunks live in IndexedDB
// so a reload can resume at the last committed byte, including during ZIP assembly.
export interface Transfer {
  requestKey?: string
  token?: string
  size?: number
  filename?: string | null
  mime?: string
}

interface Part { token: string; offset: number; blob: Blob; updated: number }

let database: Promise<IDBDatabase> | undefined
function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ct-transfer-parts', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('parts', { keyPath: ['token', 'offset'] })
        .createIndex('updated', 'updated')
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('缓存不可用'))
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); database = undefined }
      resolve(db)
      const expired = db.transaction('parts', 'readwrite').objectStore('parts')
        .index('updated').openCursor(IDBKeyRange.upperBound(Date.now() - 86400000))
      expired.onsuccess = () => {
        const cursor = expired.result
        if (cursor) { cursor.delete(); cursor.continue() }
      }
    }
  })
}

function range(token: string) {
  return IDBKeyRange.bound([token, 0], [token, Number.MAX_SAFE_INTEGER])
}

export async function readParts(token: string): Promise<Blob[]> {
  try {
    const db = await open()
    const parts = await new Promise<Part[]>((resolve, reject) => {
      const request = db.transaction('parts').objectStore('parts').getAll(range(token))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    let offset = 0
    for (const part of parts) {
      if (part.offset !== offset) return []
      offset += part.blob.size
    }
    return parts.map(part => part.blob)
  } catch { return [] }
}

async function change(fn: (store: IDBObjectStore) => void) {
  try {
    const db = await open()
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction('parts', 'readwrite')
      tx.oncomplete = () => resolve(true)
      tx.onabort = () => reject(tx.error)
      fn(tx.objectStore('parts'))
    })
  } catch { return false }
}

export function storePart(token: string, offset: number, blob: Blob) {
  return change(store => store.put({ token, offset, blob, updated: Date.now() }))
}

export function discardParts(transfer: Transfer) {
  const token = transfer.token
  if (token) void change(store => store.delete(range(token)))
}
