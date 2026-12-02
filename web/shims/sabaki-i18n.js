'use strict'

// Replaces @sabaki/i18n. The translation files are packed into the bundle as text and
// placed in the in-memory file system, where Sabaki's own i18n code reads them from.

const fs = require('./fs.js')
const index = require('../../node_modules/@sabaki/i18n/index.json')
const files = require.context('../../node_modules/@sabaki/i18n/src', false, /\.i18n\.js$/)

const available = new Set(files.keys())
const languages = {}

for (const locale of Object.keys(index)) {
  const key = `./${locale}.i18n.js`
  if (!available.has(key)) continue

  const mod = files(key)
  const filename = `/i18n/${locale}.i18n.js`

  fs.__register(filename, typeof mod === 'string' ? mod : mod.default)
  languages[locale] = Object.assign({}, index[locale], {filename})
}

module.exports = languages
