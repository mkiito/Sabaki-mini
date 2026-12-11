'use strict'

// Reads files out of a .zip. A Sabaki theme is an .asar file, and people usually get it
// inside a .zip; this lets the phone take the .zip as it is.
//
// Only what ordinary zip programs produce is understood: stored or "deflate" files, no passwords,
// no zip64 (files over 4 GB). Anything else is skipped rather than guessed at.

const MAX_SIZE = 64 * 1024 * 1024

const SIGNATURE = {
  endOfDirectory: 0x06054b50,
  directoryEntry: 0x02014b50,
  localHeader: 0x04034b50,
}

async function inflate(bytes, expectedSize) {
  if (typeof DecompressionStream === 'undefined') return null

  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader()
  const chunks = []
  let total = 0

  try {
    for (;;) {
      const {done, value} = await reader.read()
      if (done) break

      total += value.length

      // The zip says how big the file is; a file that grows past that is not to be trusted.
      if (total > expectedSize) {
        await reader.cancel()
        return null
      }

      chunks.push(value)
    }
  } catch (err) {
    return null
  }

  if (total !== expectedSize) return null

  const result = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }

  return result
}

// Returns [{name, bytes}] for the files whose path in the zip matches `wanted` (a RegExp),
// or [] when there are none or the bytes are not a zip this reader can handle.
async function readZip(bytes, wanted) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) return []

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1

  // The "end of directory" record is the last thing in the file, followed only by a comment.
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === SIGNATURE.endOfDirectory) {
      end = i
      break
    }
  }

  if (end < 0) return []

  const count = view.getUint16(end + 10, true)
  const directoryOffset = view.getUint32(end + 16, true)

  if (count === 0xffff || directoryOffset === 0xffffffff) return []

  const found = []
  let pos = directoryOffset

  for (let i = 0; i < count; i++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== SIGNATURE.directoryEntry) break

    const flags = view.getUint16(pos + 8, true)
    const method = view.getUint16(pos + 10, true)
    const compressedSize = view.getUint32(pos + 20, true)
    const size = view.getUint32(pos + 24, true)
    const nameLength = view.getUint16(pos + 28, true)
    const extraLength = view.getUint16(pos + 30, true)
    const commentLength = view.getUint16(pos + 32, true)
    const localOffset = view.getUint32(pos + 42, true)

    if (pos + 46 + nameLength > bytes.length) break

    const name = new TextDecoder('utf-8').decode(bytes.subarray(pos + 46, pos + 46 + nameLength))

    pos += 46 + nameLength + extraLength + commentLength

    const encrypted = (flags & 1) !== 0

    if (encrypted || name.endsWith('/') || !wanted.test(name) || size > MAX_SIZE) continue
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== SIGNATURE.localHeader) {
      continue
    }

    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true)

    if (start + compressedSize > bytes.length) continue

    const packed = bytes.subarray(start, start + compressedSize)
    let data = null

    if (method === 0) data = compressedSize === size ? new Uint8Array(packed) : null
    else if (method === 8) data = await inflate(packed, size)

    if (data) found.push({name, bytes: data})
  }

  return found
}

module.exports = {readZip}
