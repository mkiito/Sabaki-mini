'use strict'

// Puts everything the page needs next to the bundle in ../dist, and writes the service worker
// that lets the app start without internet.

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist')

function copy(from, to) {
  fs.cpSync(path.join(root, from), path.join(dist, to), {recursive: true})
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? listFiles(full, base) : [path.relative(base, full)]
  })
}

function sourceFiles(dir) {
  return fs.readdirSync(path.join(root, dir), {recursive: true})
    .filter((name) => /\.(js|css)$/.test(name))
    .map((name) => path.join(root, dir, name))
}

// Sabaki's own files, which the page loads by relative path.
for (const dir of ['style', 'img', 'data']) copy(dir, dir)

copy('node_modules/@sabaki/shudan/css', 'node_modules/@sabaki/shudan/css')
copy('node_modules/@sabaki/deadstones/wasm', 'node_modules/@sabaki/deadstones/wasm')
copy('node_modules/pikaday/css', 'node_modules/pikaday/css')

// Only the icons that Sabaki mentions.
const iconNames = new Set(['triangle-right-16', 'square-fill-16'])

for (const file of [...sourceFiles('src'), ...sourceFiles('style')]) {
  const text = fs.readFileSync(file, 'utf8')

  for (const match of text.matchAll(/octicons\/build\/svg\/([a-z0-9-]+)\.svg/g)) {
    iconNames.add(match[1])
  }
}

fs.mkdirSync(path.join(dist, 'node_modules/@primer/octicons/build/svg'), {recursive: true})

for (const name of iconNames) {
  copy(
    `node_modules/@primer/octicons/build/svg/${name}.svg`,
    `node_modules/@primer/octicons/build/svg/${name}.svg`,
  )
}

// The web layer's own files.
copy('web/icons', 'icons')
copy('web/mobile.css', 'mobile.css')
copy('web/manifest.webmanifest', 'manifest.webmanifest')
copy('web/index.html', 'index.html')
copy('LICENSE.md', 'LICENSE.md')
fs.writeFileSync(path.join(dist, '.nojekyll'), '')

// Service worker: remember every file, so the app opens without internet.
const files = listFiles(dist).filter((f) => !['sw.js', '.nojekyll'].includes(f)).sort()
const hash = crypto.createHash('sha256')

for (const file of files) hash.update(file).update(fs.readFileSync(path.join(dist, file)))

const worker = fs
  .readFileSync(path.join(__dirname, 'sw.js'), 'utf8')
  .replace('__VERSION__', hash.digest('hex').slice(0, 12))
  .replace('__FILES__', JSON.stringify(['./', ...files]))

fs.writeFileSync(path.join(dist, 'sw.js'), worker)

console.log(`dist: ${files.length} files, ${iconNames.size} icons`)
