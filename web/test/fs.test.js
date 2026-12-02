const test = require('node:test')
const assert = require('node:assert/strict')

function freshFs(storage) {
  globalThis.localStorage = storage
  delete require.cache[require.resolve('../shims/fs.js')]
  return require('../shims/fs.js')
}

function memoryStorage(initial = {}) {
  const data = {...initial}
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => void (data[k] = String(v)),
    data,
  }
}

test('reads back what was written, as text and as bytes', () => {
  const fs = freshFs(memoryStorage())
  fs.writeFileSync('/uploads/a.sgf', '(;GM[1]ü)')

  assert.equal(fs.readFileSync('/uploads/a.sgf', 'utf8'), '(;GM[1]ü)')
  assert.equal(fs.readFileSync('/uploads/a.sgf', {encoding: 'utf8'}), '(;GM[1]ü)')

  const bytes = fs.readFileSync('/uploads/a.sgf')
  assert.ok(Buffer.isBuffer(bytes))
  assert.equal(bytes.toString('utf8'), '(;GM[1]ü)')

  bytes[0] = 0
  assert.equal(fs.readFileSync('/uploads/a.sgf', 'utf8'), '(;GM[1]ü)', 'reads give copies')
})

test('errors look like Node errors', () => {
  const fs = freshFs(memoryStorage())

  assert.throws(() => fs.readFileSync('/nope'), {code: 'ENOENT'})
  assert.throws(() => fs.readFileSync('/uploads'), {code: 'EISDIR'})
  assert.throws(() => fs.mkdirSync('/uploads'), {code: 'EEXIST'})
  assert.throws(() => fs.mkdirSync('/x/y'), {code: 'ENOENT'})
  assert.throws(() => fs.readdirSync('/nope'), {code: 'ENOENT'})
  assert.throws(() => fs.accessSync('/nope', fs.W_OK), {code: 'ENOENT'})
  assert.throws(() => fs.writeFileSync('/userdata/missing/x', 'a'), {code: 'ENOENT'})
  assert.equal(fs.existsSync('/nope'), false)
  assert.equal(fs.existsSync('/uploads'), true)
})

test('directories, listings and stats', () => {
  const fs = freshFs(memoryStorage())

  fs.mkdirSync('/userdata/themes/a/b', {recursive: true})
  fs.writeFileSync('/userdata/themes/a/package.json', '{}')
  fs.writeFileSync('/userdata/themes/b.txt', 'x')

  assert.deepEqual(fs.readdirSync('/userdata/themes'), ['a', 'b.txt'])
  assert.deepEqual(fs.readdirSync('/userdata/themes/a'), ['b', 'package.json'])
  assert.equal(fs.statSync('/userdata/themes/a').isDirectory(), true)
  assert.equal(fs.lstatSync('/userdata/themes/b.txt').isFile(), true)
  assert.equal(fs.statSync('/userdata/themes/b.txt').size, 1)

  fs.copyFileSync('/userdata/themes/b.txt', '/userdata/themes/c.txt')
  assert.equal(fs.readFileSync('/userdata/themes/c.txt', 'utf8'), 'x')

  fs.rmSync('/userdata/themes/a', {recursive: true, force: true})
  assert.deepEqual(fs.readdirSync('/userdata/themes'), ['b.txt', 'c.txt'])
  assert.doesNotThrow(() => fs.rmSync('/userdata/themes/zzz', {force: true}))
})

test('/userdata survives a reload, other paths do not', () => {
  const storage = memoryStorage()
  let fs = freshFs(storage)

  fs.writeFileSync('/userdata/settings.json', '{"a":1}')
  fs.writeFileSync('/uploads/game.sgf', '(;)')

  fs = freshFs(storage)
  assert.equal(fs.readFileSync('/userdata/settings.json', 'utf8'), '{"a":1}')
  assert.equal(fs.existsSync('/uploads/game.sgf'), false)
})

test('saving outside /userdata is handed to the download hook', () => {
  const fs = freshFs(memoryStorage())
  const downloads = []
  fs.__onDownload((name, bytes) => downloads.push([name, Buffer.from(bytes).toString()]))

  fs.writeFileSync('/downloads/new game.sgf', '(;GM[1])')
  fs.writeFileSync('/uploads/old.sgf', '(;GM[2])')
  fs.writeFileSync('/userdata/settings.json', '{}')
  fs.__register('/i18n/en.i18n.js', 'x')

  assert.deepEqual(downloads, [['new game.sgf', '(;GM[1])'], ['old.sgf', '(;GM[2])']])
  assert.equal(fs.readFileSync('/i18n/en.i18n.js', 'utf8'), 'x')
})
