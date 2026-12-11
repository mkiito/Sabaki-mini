const test = require('node:test')
const assert = require('node:assert/strict')

function freshFs(storage) {
  globalThis.localStorage = storage
  delete require.cache[require.resolve('../shims/fs.js')]
  return require('../shims/fs.js')
}

function memoryStorage(initial = {}, limit = Infinity) {
  const data = {...initial}
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      // like a browser whose storage is full: too much text is refused
      if (String(v).length > limit) throw new Error('QuotaExceededError')
      data[k] = String(v)
    },
    removeItem: (k) => void delete data[k],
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

// ---- packed folders (.asar), as Sabaki's "Install Theme" reads them ----

const {buildAsar} = require('./make-archives.js')

// The same steps as copyFolderSync in src/modules/helper.js, which installs a theme on a computer.
function copyFolderSync(fs, path, from, to) {
  fs.mkdirSync(to)
  fs.readdirSync(from).forEach((element) => {
    if (fs.lstatSync(path.join(from, element)).isFile()) {
      fs.copyFileSync(path.join(from, element), path.join(to, element))
    } else {
      copyFolderSync(fs, path, path.join(from, element), path.join(to, element))
    }
  })
}

const sampleTheme = () =>
  buildAsar({
    'package.json': '{"name":"sample"}',
    'styles.css': 'a { color: red }',
    img: {'board.jpg': Buffer.from([1, 2, 3, 4]), deeper: {'x.svg': '<svg/>'}},
  })

test('a picked .asar file can be read like a folder', () => {
  const fs = freshFs(memoryStorage())
  fs.__register('/uploads/theme.asar', sampleTheme())

  assert.deepEqual(fs.readdirSync('/uploads/theme.asar'), ['img', 'package.json', 'styles.css'])
  assert.deepEqual(fs.readdirSync('/uploads/theme.asar/img'), ['board.jpg', 'deeper'])
  assert.deepEqual(
    fs.readdirSync('/uploads/theme.asar', {withFileTypes: true}).map((x) => [x.name, x.isDirectory()]),
    [['img', true], ['package.json', false], ['styles.css', false]],
  )

  assert.equal(fs.existsSync('/uploads/theme.asar'), true)
  assert.equal(fs.existsSync('/uploads/theme.asar/styles.css'), true)
  assert.equal(fs.existsSync('/uploads/theme.asar/nope.css'), false)

  assert.equal(fs.statSync('/uploads/theme.asar').isDirectory(), true)
  assert.equal(fs.lstatSync('/uploads/theme.asar/styles.css').isFile(), true)
  assert.equal(fs.lstatSync('/uploads/theme.asar/styles.css').size, 16)
  assert.equal(fs.lstatSync('/uploads/theme.asar/img').isFile(), false)

  assert.equal(fs.readFileSync('/uploads/theme.asar/styles.css', 'utf8'), 'a { color: red }')
  assert.deepEqual([...fs.readFileSync('/uploads/theme.asar/img/board.jpg')], [1, 2, 3, 4])
  assert.equal(fs.readFileSync('/uploads/theme.asar/img/deeper/x.svg', 'utf8'), '<svg/>')

  assert.throws(() => fs.readFileSync('/uploads/theme.asar/nope.css'), {code: 'ENOENT'})
  assert.throws(() => fs.readFileSync('/uploads/theme.asar/img'), {code: 'EISDIR'})
  assert.throws(() => fs.readdirSync('/uploads/theme.asar/styles.css'), {code: 'ENOTDIR'})
  assert.throws(() => fs.readdirSync('/uploads/theme.asar/nope'), {code: 'ENOENT'})
  assert.throws(() => fs.statSync('/uploads/theme.asar/nope'), {code: 'ENOENT'})
  assert.equal(fs.statSync('/uploads/theme.asar/nope', {throwIfNoEntry: false}), undefined)
})

test('Sabaki can install a theme from a picked .asar and it stays after a restart', () => {
  const path = require('../shims/path.js')
  const storage = memoryStorage()
  let fs = freshFs(storage)

  fs.__register('/uploads/theme.asar', sampleTheme())
  copyFolderSync(fs, path, '/uploads/theme.asar', '/userdata/themes/abc')

  assert.deepEqual(fs.readdirSync('/userdata/themes/abc'), ['img', 'package.json', 'styles.css'])
  assert.equal(fs.readFileSync('/userdata/themes/abc/styles.css', 'utf8'), 'a { color: red }')
  assert.equal(fs.readFileSync('/userdata/themes/abc/img/deeper/x.svg', 'utf8'), '<svg/>')

  // the installed copy is ordinary files, so it does not need the .asar any more
  fs = freshFs(storage)
  assert.equal(fs.existsSync('/uploads/theme.asar'), false)
  assert.equal(fs.readFileSync('/userdata/themes/abc/package.json', 'utf8'), '{"name":"sample"}')
  assert.deepEqual([...fs.readFileSync('/userdata/themes/abc/img/board.jpg')], [1, 2, 3, 4])
})

test('a file that only looks like an .asar is an ordinary file', () => {
  const fs = freshFs(memoryStorage())
  fs.__register('/uploads/fake.asar', new TextEncoder().encode('just some text, not a packed folder'))

  assert.equal(fs.statSync('/uploads/fake.asar').isFile(), true)
  assert.equal(fs.readFileSync('/uploads/fake.asar', 'utf8'), 'just some text, not a packed folder')
  assert.throws(() => fs.readdirSync('/uploads/fake.asar'), {code: 'ENOTDIR'})
  assert.throws(() => fs.readFileSync('/uploads/fake.asar/styles.css'), {code: 'ENOENT'})
})

test('an .asar that was replaced is read again', () => {
  const fs = freshFs(memoryStorage())

  fs.__register('/uploads/theme.asar', buildAsar({'a.css': '1'}))
  assert.deepEqual(fs.readdirSync('/uploads/theme.asar'), ['a.css'])

  fs.__register('/uploads/theme.asar', buildAsar({'b.css': '2'}))
  assert.deepEqual(fs.readdirSync('/uploads/theme.asar'), ['b.css'])
})

// ---- where settings and themes are kept ----

test('settings and themes are kept in separate places', () => {
  const storage = memoryStorage()
  const fs = freshFs(storage)

  fs.writeFileSync('/userdata/settings.json', '{"a":1}')
  fs.mkdirSync('/userdata/themes/t', {recursive: true})
  fs.writeFileSync('/userdata/themes/t/styles.css', 'a{}')
  fs.mkdirSync('/userdata/images', {recursive: true})
  fs.writeFileSync('/userdata/images/black.png', Buffer.from([1, 2]))

  assert.deepEqual(Object.keys(JSON.parse(storage.data['sabaki-web:userdata'])), ['/userdata/settings.json'])
  assert.deepEqual(Object.keys(JSON.parse(storage.data['sabaki-web:userdata-bulk'])).sort(), [
    '/userdata/images/black.png',
    '/userdata/themes/t/styles.css',
  ])

  const again = freshFs(storage)
  assert.equal(again.readFileSync('/userdata/settings.json', 'utf8'), '{"a":1}')
  assert.equal(again.readFileSync('/userdata/themes/t/styles.css', 'utf8'), 'a{}')
  assert.deepEqual([...again.readFileSync('/userdata/images/black.png')], [1, 2])
})

test('changing a setting does not save the themes again', () => {
  const storage = memoryStorage()
  const writes = []
  const original = storage.setItem

  storage.setItem = (k, v) => (writes.push(k), original(k, v))

  const fs = freshFs(storage)
  fs.mkdirSync('/userdata/themes/t', {recursive: true})
  fs.writeFileSync('/userdata/themes/t/styles.css', 'a{}')

  writes.length = 0
  fs.writeFileSync('/userdata/settings.json', '{}')

  assert.deepEqual(writes, ['sabaki-web:userdata'])
})

test('a theme that does not fit cannot make Sabaki forget its settings', () => {
  const storage = memoryStorage({}, 400)
  const fs = freshFs(storage)
  const complaints = []

  fs.__onPersistError((err) => complaints.push(err.message))

  fs.writeFileSync('/userdata/settings.json', '{"theme.current":"t"}')
  fs.mkdirSync('/userdata/themes/t', {recursive: true})
  fs.writeFileSync('/userdata/themes/t/big.jpg', Buffer.alloc(2000, 7)) // far over the limit
  fs.writeFileSync('/userdata/settings.json', '{"theme.current":"t","x":2}')

  assert.ok(complaints.length >= 1)
  assert.match(complaints[0], /Quota/)

  // still usable now...
  assert.equal(fs.readFileSync('/userdata/themes/t/big.jpg').length, 2000)

  // ...and the settings made it to the storage even though the theme did not
  const again = freshFs(storage)
  assert.equal(again.readFileSync('/userdata/settings.json', 'utf8'), '{"theme.current":"t","x":2}')
  assert.equal(again.existsSync('/userdata/themes/t/big.jpg'), false)
})

test('a failing settings save is not reported as a theme problem', () => {
  const fs = freshFs(memoryStorage({}, 5))
  let reported = 0

  fs.__onPersistError(() => reported++)
  fs.writeFileSync('/userdata/settings.json', '{"a":"too long for this storage"}')

  assert.equal(reported, 0)
})

test('what comes back from the storage is only trusted for /userdata', () => {
  const storage = memoryStorage({
    'sabaki-web:userdata': JSON.stringify({
      '/userdata/settings.json': Buffer.from('{}').toString('base64'),
      '/uploads/evil.sgf': Buffer.from('(;)').toString('base64'),
    }),
    'sabaki-web:userdata-bulk': JSON.stringify({
      '/etc/passwd': Buffer.from('x').toString('base64'),
      '/userdata/themes/t/styles.css': Buffer.from('a{}').toString('base64'),
    }),
  })
  const fs = freshFs(storage)

  assert.equal(fs.existsSync('/userdata/settings.json'), true)
  assert.equal(fs.existsSync('/userdata/themes/t/styles.css'), true)
  assert.equal(fs.existsSync('/uploads/evil.sgf'), false)
  assert.equal(fs.existsSync('/etc/passwd'), false)
})

test('removing a theme removes it from the storage too', () => {
  const storage = memoryStorage()
  const fs = freshFs(storage)

  fs.mkdirSync('/userdata/themes/t', {recursive: true})
  fs.writeFileSync('/userdata/themes/t/styles.css', 'a{}')
  assert.ok('sabaki-web:userdata-bulk' in storage.data)

  fs.rmSync('/userdata/themes/t', {recursive: true, force: true})

  assert.equal('sabaki-web:userdata-bulk' in storage.data, false)
  assert.equal(freshFs(storage).existsSync('/userdata/themes/t'), false)
})
