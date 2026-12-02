'use strict'

// A small POSIX version of Node's `path` module for the browser build.

function normalizeParts(parts, allowAboveRoot) {
  const out = []

  for (const part of parts) {
    if (part === '' || part === '.') continue

    if (part === '..') {
      if (out.length > 0 && out[out.length - 1] !== '..') out.pop()
      else if (allowAboveRoot) out.push('..')
    } else {
      out.push(part)
    }
  }

  return out
}

function isAbsolute(p) {
  return p.charAt(0) === '/'
}

function normalize(p) {
  p = String(p)
  if (p === '') return '.'

  const abs = isAbsolute(p)
  const trailing = p.charAt(p.length - 1) === '/'
  let result = normalizeParts(p.split('/'), !abs).join('/')

  if (result === '' && !abs) result = '.'
  if (result !== '' && trailing) result += '/'

  return (abs ? '/' : '') + result
}

function join(...args) {
  const joined = args
    .filter((x) => x != null && x !== '')
    .map(String)
    .join('/')

  return joined === '' ? '.' : normalize(joined)
}

function resolve(...args) {
  let resolved = ''
  let abs = false

  for (let i = args.length - 1; i >= -1 && !abs; i--) {
    const p = i >= 0 ? String(args[i]) : '/'
    if (p === '') continue

    resolved = p + '/' + resolved
    abs = isAbsolute(p)
  }

  resolved = normalizeParts(resolved.split('/'), !abs).join('/')
  return (abs ? '/' : '') + resolved || '.'
}

function stripTrailingSlashes(p) {
  let end = p.length
  while (end > 1 && p.charAt(end - 1) === '/') end--
  return p.slice(0, end)
}

function dirname(p) {
  p = stripTrailingSlashes(String(p))
  if (p === '') return '.'

  const i = p.lastIndexOf('/')
  if (i === -1) return '.'
  if (i === 0) return '/'

  return p.slice(0, i)
}

function basename(p, ext) {
  p = stripTrailingSlashes(String(p))
  let base = p.slice(p.lastIndexOf('/') + 1)
  if (p === '/') base = ''

  if (ext != null && base.endsWith(ext) && base !== ext) {
    base = base.slice(0, base.length - ext.length)
  }

  return base
}

function extname(p) {
  const base = basename(p)
  const i = base.lastIndexOf('.')

  return i <= 0 || base === '..' ? '' : base.slice(i)
}

function relative(from, to) {
  const a = resolve(from).split('/').filter(Boolean)
  const b = resolve(to).split('/').filter(Boolean)

  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++

  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/')
}

function parse(p) {
  const base = basename(p)
  const ext = extname(p)
  const dir = dirname(p)

  return {
    root: isAbsolute(p) ? '/' : '',
    dir: dir === '.' && !p.includes('/') ? '' : dir,
    base,
    ext,
    name: ext ? base.slice(0, base.length - ext.length) : base,
  }
}

function format(obj) {
  const dir = obj.dir || obj.root || ''
  const base = obj.base || (obj.name || '') + (obj.ext || '')

  if (!dir) return base
  return dir === obj.root ? dir + base : dir + '/' + base
}

const path = {
  sep: '/',
  delimiter: ':',
  isAbsolute,
  normalize,
  join,
  resolve,
  dirname,
  basename,
  extname,
  relative,
  parse,
  format,
}

path.posix = path

module.exports = path
