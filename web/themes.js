'use strict'

// A theme is a folder in the in-memory file system (a style sheet and its pictures), and a page
// cannot load a file from there by name. These helpers hand the page blob: addresses instead.
//   cssHref(file)  address of a style sheet, with the pictures in it pointing to blob: addresses
//   urlFor(file)   address of a single picture (the ones picked in Preferences → Themes)

const fs = require('./shims/fs.js')
const path = require('./shims/path.js')

const TYPES = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
}

const MAX_IMPORT_DEPTH = 4

// The file a name in a style sheet points to, or null for addresses that are not files
// (https://..., data:..., blob:..., #fragment).
function localFile(reference, folder) {
  const raw = String(reference).trim()

  if (raw === '' || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(raw)) return null

  let name = raw.replace(/[?#].*$/, '')

  try {
    name = decodeURIComponent(name)
  } catch (err) {}

  return path.resolve(folder, name)
}

const URL_TOKEN = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)\s"']*))\s*\)/gi
const IMPORT_RULE =
  /@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']*))\s*\)|"([^"]*)"|'([^']*)')\s*([^;]*);?/gi

// Makes a style sheet's files findable when it is loaded from somewhere else than its own
// folder. `folder` is where the sheet lives; `lookup` provides:
//   urlFor(file)   address for a picture, or null if there is no such file
//   readCss(file)  the text of a style sheet that is @imported, or null
function rewriteCss(css, folder, lookup, depth = 0) {
  // Comments can hold anything, including pictures that no longer exist.
  css = String(css).replace(/\/\*[\s\S]*?\*\//g, '')

  css = css.replace(IMPORT_RULE, (whole, a, b, c, d, e, media) => {
    const target = [a, b, c, d, e].find((x) => x != null)
    const file = localFile(target, folder)

    if (file == null) return whole // remote: the page can fetch that itself
    if (depth >= MAX_IMPORT_DEPTH) return ''

    const text = lookup.readCss(file)
    if (text == null) return ''

    const inner = rewriteCss(text, path.dirname(file), lookup, depth + 1)

    return media.trim() === '' ? inner : `@media ${media.trim()} {\n${inner}\n}`
  })

  return css.replace(URL_TOKEN, (whole, a, b, c) => {
    const reference = [a, b, c].find((x) => x != null)
    const file = localFile(reference || '', folder)
    const address = file == null ? null : lookup.urlFor(file)

    return address == null ? whole : `url("${address}")`
  })
}

// Browser part: blob: addresses, made once and reused.

const blobs = new Map() // file -> {stamp, url}
const sheets = new Map() // style sheet file -> {text, url}

function pictureUrl(file) {
  let stat

  try {
    stat = fs.statSync(file)
  } catch (err) {
    return null
  }

  if (!stat.isFile()) return null

  const stamp = `${stat.size}:${stat.mtimeMs}`
  const old = blobs.get(file)

  if (old && old.stamp === stamp) return old.url

  const type = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream'
  const url = URL.createObjectURL(new Blob([fs.readFileSync(file)], {type}))

  blobs.set(file, {stamp, url})
  return url
}

function readCss(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (err) {
    return null
  }
}

// An address for a picture that Sabaki knows by its path. Anything else stays as it is.
function urlFor(file) {
  if (file == null || file === '' || /^(?:data|blob|https?):/i.test(file)) return file

  return pictureUrl(file) || file
}

function cssHref(file) {
  const css = readCss(file)
  if (css == null) return file

  const text = rewriteCss(css, path.dirname(file), {urlFor: pictureUrl, readCss})
  const old = sheets.get(file)

  if (old && old.text === text) return old.url

  const url = URL.createObjectURL(new Blob([text], {type: 'text/css;charset=utf-8'}))

  sheets.set(file, {text, url})
  return url
}

module.exports = {localFile, rewriteCss, urlFor, cssHref}
