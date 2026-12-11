'use strict'

// Reads the table of contents of an .asar archive: the format Electron apps, and Sabaki's
// themes, use to pack a whole folder into one file. Layout:
//
//   4 bytes   always 4
//   4 bytes   size of the header block that follows
//   4 bytes   size of the text block inside it
//   4 bytes   length of the JSON text
//   N bytes   the JSON text, e.g. {"files": {"a.css": {"size": 10, "offset": "0"}, "img": {"files": {...}}}}
//   ...       the contents of all files, one after the other
//
// Returns {entries}, where entries maps a path inside the archive ("" is the top folder, then
// "styles.css", "img/a.png") to {dir: true} or {dir: false, start, size} (position in `bytes`),
// or null when the bytes are not a well-formed archive.

function parseAsar(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16) return null

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0, true) !== 4) return null

  const headerSize = view.getUint32(4, true)
  const jsonLength = view.getUint32(12, true)
  const base = 8 + headerSize

  if (base > bytes.length || 16 + jsonLength > base) return null

  let header

  try {
    header = JSON.parse(new TextDecoder('utf-8').decode(bytes.subarray(16, 16 + jsonLength)))
  } catch (err) {
    return null
  }

  const entries = new Map([['', {dir: true}]])
  let total = 0

  const walk = (node, prefix) => {
    if (node == null || typeof node.files !== 'object' || node.files == null) return false

    for (const name of Object.keys(node.files)) {
      // A name that could point outside its folder would be a trap for whoever copies the files.
      if (name === '' || name === '.' || name === '..' || /[\\/\0]/.test(name)) return false

      const child = node.files[name]
      const rel = prefix === '' ? name : `${prefix}/${name}`

      if (child == null || typeof child !== 'object') return false

      if (child.files != null) {
        entries.set(rel, {dir: true})
        if (!walk(child, rel)) return false
        continue
      }

      // Links and "unpacked" files live outside the archive, where they cannot be reached.
      if (child.link != null || child.unpacked) continue

      const size = Number(child.size)
      const offset = Number(child.offset)

      if (!Number.isSafeInteger(size) || !Number.isSafeInteger(offset) || size < 0 || offset < 0) {
        return false
      }

      if (base + offset + size > bytes.length) return false

      // Files are stored one after the other, so they cannot add up to more than the contents.
      total += size
      if (total > bytes.length - base) return false

      entries.set(rel, {dir: false, start: base + offset, size})
    }

    return true
  }

  return walk(header, '') ? {entries} : null
}

module.exports = {parseAsar}
