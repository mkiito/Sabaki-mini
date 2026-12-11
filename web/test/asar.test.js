const test = require('node:test')
const assert = require('node:assert/strict')
const {parseAsar} = require('../shims/asar.js')
const {buildAsar} = require('./make-archives.js')

const theme = {
  'package.json': '{"name":"x","main":"styles.css"}',
  'styles.css': 'a { color: red }',
  img: {'board.jpg': Buffer.from([1, 2, 3, 4, 5]), 'empty.txt': ''},
}

test('lists folders and files with their place in the archive', () => {
  const bytes = buildAsar(theme)
  const {entries} = parseAsar(bytes)

  assert.deepEqual(
    [...entries.keys()].sort(),
    ['', 'img', 'img/board.jpg', 'img/empty.txt', 'package.json', 'styles.css'],
  )
  assert.equal(entries.get('').dir, true)
  assert.equal(entries.get('img').dir, true)

  const css = entries.get('styles.css')
  assert.equal(css.dir, false)
  assert.equal(Buffer.from(bytes.subarray(css.start, css.start + css.size)).toString(), 'a { color: red }')

  const board = entries.get('img/board.jpg')
  assert.deepEqual([...bytes.subarray(board.start, board.start + board.size)], [1, 2, 3, 4, 5])
  assert.equal(entries.get('img/empty.txt').size, 0)
})

test('works on a view into a bigger buffer', () => {
  const bytes = buildAsar(theme)
  const padded = new Uint8Array(bytes.length + 20)
  padded.set(bytes, 10)

  const {entries} = parseAsar(padded.subarray(10, 10 + bytes.length))
  const css = entries.get('styles.css')

  assert.equal(
    Buffer.from(padded.subarray(10 + css.start, 10 + css.start + css.size)).toString(),
    'a { color: red }',
  )
})

test('refuses anything that is not a well-formed archive', () => {
  const good = buildAsar(theme)

  assert.equal(parseAsar(new Uint8Array(0)), null)
  assert.equal(parseAsar(new Uint8Array(100)), null)
  assert.equal(parseAsar(Buffer.from('PK\x03\x04 this is a zip, not an asar...')), null)
  assert.equal(parseAsar('text'), null)

  // cut off in the middle of the contents
  assert.equal(parseAsar(good.subarray(0, good.length - 3)), null)

  // header that is not JSON
  const broken = new Uint8Array(good)
  broken[20] = 0x7b
  broken[21] = 0x7b
  assert.equal(parseAsar(broken), null)
})

test('refuses names that could point outside their folder', () => {
  for (const name of ['..', '.', 'a/b', 'a\\b', '']) {
    const bytes = buildAsar({ok: 'x'}, {
      mangle: (header) => {
        header.files[name] = header.files.ok
      },
    })

    assert.equal(parseAsar(bytes), null, JSON.stringify(name))
  }
})

test('refuses files that overlap or reach past the end', () => {
  const past = buildAsar({a: 'abc'}, {mangle: (h) => (h.files.a.size = 4000)})
  assert.equal(parseAsar(past), null)

  const negative = buildAsar({a: 'abc'}, {mangle: (h) => (h.files.a.offset = '-1')})
  assert.equal(parseAsar(negative), null)

  // many entries sharing the same bytes would add up to far more than the archive holds
  const overlapping = buildAsar({a: 'abcdef'}, {
    mangle: (h) => {
      for (const n of ['b', 'c', 'd']) h.files[n] = {...h.files.a}
    },
  })
  assert.equal(parseAsar(overlapping), null)
})

test('skips links and files that are stored outside the archive', () => {
  const bytes = buildAsar({a: 'abc', b: 'x'}, {
    mangle: (h) => {
      h.files.b = {size: 1, offset: '3', unpacked: true}
      h.files.c = {link: 'a'}
    },
  })

  assert.deepEqual([...parseAsar(bytes).entries.keys()].sort(), ['', 'a'])
})
