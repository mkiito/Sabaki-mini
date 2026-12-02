'use strict'

// A small in-memory file system with the parts of Node's `fs` that Sabaki uses.
// A browser has no disk to read from, so:
//   /userdata/*  settings and styles. Kept in localStorage between visits.
//   /uploads/*   files the person opened. Kept in memory.
//   elsewhere    writing a file there hands it to the phone as a download.

const path = require('./path')
const {Buffer} = require('buffer')

const STORAGE_KEY = 'sabaki-web:userdata'
const USERDATA = '/userdata'

const files = new Map() // absolute path -> Uint8Array
const mtimes = new Map()
const dirs = new Set(['/'])
const hooks = {onDownload: null}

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

function persist() {
  try {
    const data = {}

    for (const [p, bytes] of files) {
      if (isUserData(p)) data[p] = Buffer.from(bytes).toString('base64')
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch (err) {
    // Storage may be full or blocked; Sabaki then simply forgets the settings.
  }
}

function restore() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')

    for (const p in data) {
      mkdirp(path.dirname(p))
      files.set(p, new Uint8Array(Buffer.from(data[p], 'base64')))
      mtimes.set(p, Date.now())
    }
  } catch (err) {
    // No storage, or damaged data: start with an empty folder.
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
    return files.has(full) || dirs.has(full)
  } catch (err) {
    return false
  }
}

function statSync(p, options) {
  const full = abs(p)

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
  const bytes = files.get(full)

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

  if (isUserData(full)) persist()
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
  if (isUserData(full)) persist()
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
}
