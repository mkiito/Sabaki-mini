'use strict'

// Builds small .asar and .zip files for the tests (not a test itself: the name does not end in .test.js).

const zlib = require('node:zlib')

// tree: {'name': 'text' | Buffer | {nested folder}}
function buildAsar(tree, {mangle} = {}) {
  const chunks = []
  let offset = 0

  const toHeader = (node) => {
    const files = {}

    for (const [name, value] of Object.entries(node)) {
      if (typeof value === 'string' || Buffer.isBuffer(value)) {
        const bytes = Buffer.from(value)

        files[name] = {size: bytes.length, offset: String(offset)}
        chunks.push(bytes)
        offset += bytes.length
      } else {
        files[name] = toHeader(value)
      }
    }

    return {files}
  }

  const header = toHeader(tree)
  if (mangle) mangle(header)

  const json = Buffer.from(JSON.stringify(header))
  const padded = Math.ceil(json.length / 4) * 4
  const head = Buffer.alloc(16 + padded)

  head.writeUInt32LE(4, 0)
  head.writeUInt32LE(padded + 8, 4)
  head.writeUInt32LE(padded + 4, 8)
  head.writeUInt32LE(json.length, 12)
  json.copy(head, 16)

  return new Uint8Array(Buffer.concat([head, ...chunks]))
}

// entries: [{name, data: Buffer, store?: true, declaredSize?: number}]
function buildZip(entries) {
  const locals = []
  const directory = []
  let offset = 0

  for (const {name, data, store, declaredSize} of entries) {
    const nameBytes = Buffer.from(name)
    const packed = store ? data : zlib.deflateRawSync(data)
    const method = store ? 0 : 8
    const size = declaredSize == null ? data.length : declaredSize

    const local = Buffer.alloc(30 + nameBytes.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    nameBytes.copy(local, 30)

    const entry = Buffer.alloc(46 + nameBytes.length)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt16LE(method, 10)
    entry.writeUInt32LE(packed.length, 20)
    entry.writeUInt32LE(size, 24)
    entry.writeUInt16LE(nameBytes.length, 28)
    entry.writeUInt32LE(offset, 42)
    nameBytes.copy(entry, 46)

    locals.push(local, packed)
    directory.push(entry)
    offset += local.length + packed.length
  }

  const directoryBytes = Buffer.concat(directory)
  const end = Buffer.alloc(22)

  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directoryBytes.length, 12)
  end.writeUInt32LE(offset, 16)

  return new Uint8Array(Buffer.concat([...locals, directoryBytes, end]))
}

module.exports = {buildAsar, buildZip}
