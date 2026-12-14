export interface ZipFile {
  name: string
  data: ArrayBuffer
}

interface CentralEntry {
  name: ArrayBuffer
  crc: number
  size: number
  offset: number
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1)
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let checksum = 0xffffffff
  for (const byte of data) checksum = CRC_TABLE[(checksum ^ byte) & 0xff] ^ (checksum >>> 8)
  return (checksum ^ 0xffffffff) >>> 0
}

function writeDateTime(view: DataView, timeOffset: number, dateOffset: number, now: Date) {
  view.setUint16(timeOffset, (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2), true)
  const year = Math.max(1980, Math.min(2107, now.getFullYear()))
  view.setUint16(dateOffset, ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(), true)
}

/** Build an uncompressed ZIP archive so a collection is saved as one browser download. */
export function createZip(files: readonly ZipFile[]): Blob {
  if (files.length > 0xffff) throw new RangeError('A ZIP archive cannot contain more than 65,535 files')

  const encoder = new TextEncoder()
  const now = new Date()
  const localParts: BlobPart[] = []
  const centralParts: BlobPart[] = []
  const entries: CentralEntry[] = []
  let offset = 0

  for (const file of files) {
    const encodedName = encoder.encode(file.name)
    if (encodedName.length > 0xffff) throw new RangeError('ZIP entry name is too long')
    const name = new ArrayBuffer(encodedName.length)
    new Uint8Array(name).set(encodedName)
    const size = file.data.byteLength
    if (size > 0xffffffff || offset + 30 + name.byteLength + size > 0xffffffff) {
      throw new RangeError('ZIP archive exceeds the supported 4 GiB limit')
    }
    const checksum = crc32(new Uint8Array(file.data))
    const localHeader = new DataView(new ArrayBuffer(30))
    localHeader.setUint32(0, 0x04034b50, true)
    localHeader.setUint16(4, 20, true)
    localHeader.setUint16(6, 0x0800, true)
    localHeader.setUint16(8, 0, true)
    writeDateTime(localHeader, 10, 12, now)
    localHeader.setUint32(14, checksum, true)
    localHeader.setUint32(18, size, true)
    localHeader.setUint32(22, size, true)
    localHeader.setUint16(26, name.byteLength, true)
    localHeader.setUint16(28, 0, true)
    localParts.push(localHeader.buffer, name, file.data)
    entries.push({ name, crc: checksum, size, offset })
    offset += 30 + name.byteLength + size
  }

  const centralStart = offset
  for (const entry of entries) {
    const header = new DataView(new ArrayBuffer(46))
    header.setUint32(0, 0x02014b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 20, true)
    header.setUint16(8, 0x0800, true)
    header.setUint16(10, 0, true)
    writeDateTime(header, 12, 14, now)
    header.setUint32(16, entry.crc, true)
    header.setUint32(20, entry.size, true)
    header.setUint32(24, entry.size, true)
    header.setUint16(28, entry.name.byteLength, true)
    header.setUint32(42, entry.offset, true)
    centralParts.push(header.buffer, entry.name)
    offset += 46 + entry.name.byteLength
  }

  const directorySize = offset - centralStart
  const endRecord = new DataView(new ArrayBuffer(22))
  endRecord.setUint32(0, 0x06054b50, true)
  endRecord.setUint16(8, entries.length, true)
  endRecord.setUint16(10, entries.length, true)
  endRecord.setUint32(12, directorySize, true)
  endRecord.setUint32(16, centralStart, true)

  return new Blob([...localParts, ...centralParts, endRecord.buffer], {
    type: 'application/zip',
  })
}
