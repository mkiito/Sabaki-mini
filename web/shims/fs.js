'use strict'

// A small in-memory file system with the parts of Node's `fs` that Sabaki uses.
// A browser has no disk to read from, so:
//   /userdata/*  settings, styles, themes, pictures. Kept in localStorage between visits.
//   /uploads/*   files the person opened. Kept in memory.
//   elsewhere    writing a file there hands it to the phone as a download.
// As in Electron, an .asar file (a packed folder, which is what a Sabaki theme is) can be read
// like a folder.

const path = require('./path')
const asar = require('./asar')
const {Buffer} = require('buffer')

const USERDATA = '/userdata'

// Settings are small and must never be lost, so they are saved apart from themes and pictures:
// if those do not fit in the browser's storage, the settings are still kept.
const STORAGE_KEY = 'sabaki-web:userdata'
const BULK_KEY = 'sabaki-web:userdata-bulk'
const BULK_FOLDERS = [USERDATA + '/themes/', USERDATA + '/images/']

const files = new Map() // absolute path -> Uint8Array
const mtimes = new Map()
const dirs = new Set(['/'])
const archives = new Map() // path of an .asar file -> {bytes, index}
const hooks = {onDownload: null, onPersistError: null}

const constants = {F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1}

function fail(code, syscall, p, message) {
  const err = new Error(`${code}: ${message}, ${syscall} '${p}'`)
  err.code = code
  err.syscall = syscall
  err.path = String(p)
  return err
}

function abs(p) {
  if (typeof URL !== 'undefined' && p instanceof URL) p = p.pathname
  return path.resolve('/', String(p))
}

function encodingOf(options) {
  return typeof options === 'string' ? options : options && options.encoding
}

function toBytes(data, encoding) {
  if (typeof data === 'string') {
    return encoding != null && !['utf8', 'utf-8'].includes(encoding)
      ? new Uint8Array(Buffer.from(data, encoding))
      : new TextEncoder().encode(data)
  }

  if (data instanceof Uint8Array) return new Uint8Array(data)
  if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0))

  return new TextEncoder().encode(String(data))
}

function mkdirp(full) {
  let current = ''

  for (const part of full.split('/').filter(Boolean)) {
    current += '/' + part
    dirs.add(current)
  }
}

function isUserData(full) {
  return full.startsWith(USERDATA + '/')
}

function isInternal(full) {
  return isUserData(full) || full.startsWith('/i18n/')
}

function isBulk(full) {
  return BULK_FOLDERS.some((folder) => full.startsWith(folder))
}

function collect(bulk) {
  const data = {}

  for (const [p, bytes] of files) {
    if (isUserData(p) && isBulk(p) === bulk) data[p] = Buffer.from(bytes).toString('base64')
  }

  return data
}

function save(key, data) {
  try {
    if (key === BULK_KEY && Object.keys(data).length === 0) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, JSON.stringify(data))
    }
  } catch (err) {
    // Storage may be full or blocked. Only a theme or picture that does not fit is worth telling about.
    if (key === BULK_KEY && hooks.onPersistError) hooks.onPersistError(err)
  }
}

// `full` is the file that changed (null: several). Only the part of the storage it lives in is
// written again, so changing a setting does not re-save a whole theme.
function persist(full = null) {
  if (full == null || !isBulk(full)) save(STORAGE_KEY, collect(false))
  if (full == null || isBulk(full)) save(BULK_KEY, collect(true))
}

function restore() {
  for (const key of [STORAGE_KEY, BULK_KEY]) {
    try {
      const data = JSON.parse(localStorage.getItem(key) || '{}')

      for (const p in data) {
        if (!isUserData(p)) continue

        mkdirp(path.dirname(p))
        files.set(p, new Uint8Array(Buffer.from(data[p], 'base64')))
        mtimes.set(p, Date.now())
      }
    } catch (err) {
      // No storage, or damaged data: start with an empty folder.
    }
  }
}

// Where `full` is an .asar file, or a file or folder inside one, says which and where inside.
function inArchive(full) {
  const match = /^(.*?\.asar)(?:\/(.*))?$/i.exec(full)
  if (!match) return null

  const bytes = files.get(match[1])
  if (!bytes) return null

  let cached = archives.get(match[1])

  if (!cached || cached.bytes !== bytes) {
    cached = {bytes, index: asar.parseAsar(bytes)}
    archives.set(match[1], cached)
  }

  if (!cached.index) return null

  return {
    bytes,
    entries: cached.index.entries,
    rel: (match[2] || '').replace(/\/+$/, ''),
    mtime: mtimes.get(match[1]) || 0,
  }
}

function makeStats(isDir, size, mtime) {
  return {
    size,
    mtimeMs: mtime,
    ctimeMs: mtime,
    atimeMs: mtime,
    mtime: new Date(mtime),
    ctime: new Date(mtime),
    atime: new Date(mtime),
    isFile: () => !isDir,
    isDirectory: () => isDir,
    isSymbolicLink: () => false,
  }
}

function existsSync(p) {
  try {
    const full = abs(p)
    const archive = inArchive(full)

    if (archive) return archive.entries.has(archive.rel)
    return files.has(full) || dirs.has(full)
  } catch (err) {
    return false
  }
}

function statSync(p, options) {
  const full = abs(p)
  const archive = inArchive(full)

  if (archive) {
    const entry = archive.entries.get(archive.rel)

    if (entry) return makeStats(entry.dir, entry.dir ? 0 : entry.size, archive.mtime)
    if (options && options.throwIfNoEntry === false) return undefined
    throw fail('ENOENT', 'stat', p, 'no such file or directory')
  }

  if (files.has(full)) {
    return makeStats(false, files.get(full).length, mtimes.get(full) || 0)
  }

  if (dirs.has(full)) return makeStats(true, 0, 0)

  if (options && options.throwIfNoEntry === false) return undefined
  throw fail('ENOENT', 'stat', p, 'no such file or directory')
}

function accessSync(p) {
  if (!existsSync(p)) {
    throw fail('ENOENT', 'access', p, 'no such file or directory')
  }
}

function mkdirSync(p, options) {
  const full = abs(p)
  const recursive = options != null && typeof options === 'object' && options.recursive

  if (dirs.has(full) && recursive) return

  if (files.has(full) || dirs.has(full)) {
    throw fail('EEXIST', 'mkdir', p, 'file already exists')
  }

  const parent = path.dirname(full)

  if (!dirs.has(parent)) {
    if (!recursive) throw fail('ENOENT', 'mkdir', p, 'no such file or directory')
    mkdirp(parent)
  }

  dirs.add(full)
}

function readdirSync(p, options) {
  const full = abs(p)
  const archive = inArchive(full)

  if (archive) {
    const folder = archive.entries.get(archive.rel)

    if (!folder) throw fail('ENOENT', 'scandir', p, 'no such file or directory')
    if (!folder.dir) throw fail('ENOTDIR', 'scandir', p, 'not a directory')

    const prefix = archive.rel === '' ? '' : archive.rel + '/'
    const children = []

    for (const [rel, entry] of archive.entries) {
      if (rel === '' || !rel.startsWith(prefix)) continue

      const name = rel.slice(prefix.length)
      if (!name.includes('/')) children.push({name, isDir: entry.dir})
    }

    children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

    if (options && options.withFileTypes) {
      return children.map(({name, isDir}) => ({
        name,
        isFile: () => !isDir,
        isDirectory: () => isDir,
      }))
    }

    return children.map((x) => x.name)
  }

  if (files.has(full)) throw fail('ENOTDIR', 'scandir', p, 'not a directory')
  if (!dirs.has(full)) throw fail('ENOENT', 'scandir', p, 'no such file or directory')

  const names = new Set()

  for (const list of [files.keys(), dirs]) {
    for (const entry of list) {
      if (entry !== full && path.dirname(entry) === full) {
        names.add(path.basename(entry))
      }
    }
  }

  const sorted = [...names].sort()

  if (options && options.withFileTypes) {
    return sorted.map((name) => {
      const isDir = dirs.has(path.join(full, name))

      return {name, isFile: () => !isDir, isDirectory: () => isDir}
    })
  }

  return sorted
}

function readFileSync(p, options) {
  const full = abs(p)
  const archive = inArchive(full)
  let bytes

  if (archive) {
    const entry = archive.entries.get(archive.rel)

    if (!entry) throw fail('ENOENT', 'open', p, 'no such file or directory')
    if (entry.dir) throw fail('EISDIR', 'read', p, 'illegal operation on a directory')

    bytes = archive.bytes.subarray(entry.start, entry.start + entry.size)
  } else {
    bytes = files.get(full)
  }

  if (bytes == null) {
    if (dirs.has(full)) throw fail('EISDIR', 'read', p, 'illegal operation on a directory')
    throw fail('ENOENT', 'open', p, 'no such file or directory')
  }

  const encoding = encodingOf(options)
  if (!encoding) return Buffer.from(bytes)

  if (['utf8', 'utf-8'].includes(String(encoding).toLowerCase())) {
    return new TextDecoder('utf-8', {ignoreBOM: true}).decode(bytes)
  }

  return Buffer.from(bytes).toString(encoding)
}

function writeFileSync(p, data, options) {
  const full = abs(p)

  if (dirs.has(full)) throw fail('EISDIR', 'open', p, 'illegal operation on a directory')

  const dir = path.dirname(full)

  if (!dirs.has(dir)) {
    // Files saved by the person land in a folder that is made on demand.
    if (isInternal(full)) throw fail('ENOENT', 'open', p, 'no such file or directory')
    mkdirp(dir)
  }

  files.set(full, toBytes(data, encodingOf(options)))
  mtimes.set(full, Date.now())

  if (isUserData(full)) persist(full)
  else if (!isInternal(full) && hooks.onDownload) {
    hooks.onDownload(path.basename(full), files.get(full))
  }
}

function appendFileSync(p, data, options) {
  const full = abs(p)
  const old = files.has(full) ? files.get(full) : new Uint8Array(0)
  const add = toBytes(data, encodingOf(options))
  const merged = new Uint8Array(old.length + add.length)

  merged.set(old, 0)
  merged.set(add, old.length)
  writeFileSync(p, merged)
}

function copyFileSync(from, to) {
  writeFileSync(to, readFileSync(from))
}

function unlinkSync(p) {
  const full = abs(p)

  if (!files.delete(full)) {
    throw fail('ENOENT', 'unlink', p, 'no such file or directory')
  }

  mtimes.delete(full)
  if (isUserData(full)) persist(full)
}

function rmSync(p, options = {}) {
  const full = abs(p)

  if (files.has(full)) return unlinkSync(p)

  if (!dirs.has(full)) {
    if (options.force) return
    throw fail('ENOENT', 'rm', p, 'no such file or directory')
  }

  const prefix = full === '/' ? '/' : full + '/'

  for (const file of [...files.keys()]) {
    if (file.startsWith(prefix)) {
      files.delete(file)
      mtimes.delete(file)
    }
  }

  for (const dir of [...dirs]) {
    if (dir === full || dir.startsWith(prefix)) dirs.delete(dir)
  }

  persist()
}

function rmdirSync(p, options) {
  const full = abs(p)

  if (!dirs.has(full)) throw fail('ENOENT', 'rmdir', p, 'no such file or directory')
  rmSync(p, options)
}

function renameSync(from, to) {
  writeFileSync(to, readFileSync(from))
  unlinkSync(from)
}

const promises = {
  readFile: async (...args) => readFileSync(...args),
  writeFile: async (...args) => writeFileSync(...args),
  appendFile: async (...args) => appendFileSync(...args),
  readdir: async (...args) => readdirSync(...args),
  stat: async (...args) => statSync(...args),
  lstat: async (...args) => statSync(...args),
  mkdir: async (...args) => mkdirSync(...args),
  access: async (...args) => accessSync(...args),
  unlink: async (...args) => unlinkSync(...args),
  rm: async (...args) => rmSync(...args),
  rename: async (...args) => renameSync(...args),
  copyFile: async (...args) => copyFileSync(...args),
}

// Used by the web layer, not part of Node's API:

function register(p, data) {
  // Puts a file in place without saving or downloading it.
  const full = abs(p)

  mkdirp(path.dirname(full))
  files.set(full, toBytes(data))
  mtimes.set(full, Date.now())
}

function onDownload(callback) {
  hooks.onDownload = callback
}

function onPersistError(callback) {
  // Called when a theme or picture does not fit in the browser's storage.
  hooks.onPersistError = callback
}

for (const dir of [USERDATA, USERDATA + '/themes', '/uploads', '/downloads', '/i18n']) {
  mkdirp(dir)
}

restore()

module.exports = {
  constants,
  F_OK: constants.F_OK,
  R_OK: constants.R_OK,
  W_OK: constants.W_OK,
  X_OK: constants.X_OK,
  existsSync,
  statSync,
  lstatSync: statSync,
  accessSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  copyFileSync,
  unlinkSync,
  rmSync,
  rmdirSync,
  renameSync,
  promises,
  __register: register,
  __onDownload: onDownload,
  __onPersistError: onPersistError,
}
