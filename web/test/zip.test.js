const test = require('node:test')
const assert = require('node:assert/strict')
const {readZip} = require('../zip.js')
const {buildZip} = require('./make-archives.js')

const theme = Buffer.from('the pretend theme '.repeat(200))

test('takes a compressed file out of a zip, wherever it sits', async () => {
  const zip = buildZip([
    {name: 'README.txt', data: Buffer.from('hello')},
    {name: 'themes/sabaki-x.asar', data: theme},
    {name: 'themes/', data: Buffer.alloc(0), store: true},
  ])

  const found = await readZip(zip, /\.asar$/i)

  assert.equal(found.length, 1)
  assert.equal(found[0].name, 'themes/sabaki-x.asar')
  assert.deepEqual(Buffer.from(found[0].bytes), theme)
})

test('takes a stored (not compressed) file', async () => {
  const [file] = await readZip(buildZip([{name: 'a.asar', data: theme, store: true}]), /\.asar$/)
  assert.deepEqual(Buffer.from(file.bytes), theme)
})

test('finds nothing when no name matches, or when it is not a zip', async () => {
  assert.deepEqual(await readZip(buildZip([{name: 'a.txt', data: theme}]), /\.asar$/), [])
  assert.deepEqual(await readZip(new Uint8Array(100), /./), [])
  assert.deepEqual(await readZip(new Uint8Array(0), /./), [])
  assert.deepEqual(await readZip(Buffer.from('not a zip at all, but long enough to be looked at'), /./), [])
  assert.deepEqual(await readZip('text', /./), [])
})

test('does not trust a size that disagrees with the contents', async () => {
  // says it is smaller than it really is: unpacking would run past what was promised
  const small = buildZip([{name: 'a.asar', data: theme, declaredSize: 10}])
  assert.deepEqual(await readZip(small, /\.asar$/), [])

  // says it is bigger than it really is
  const big = buildZip([{name: 'a.asar', data: theme, declaredSize: theme.length + 5}])
  assert.deepEqual(await readZip(big, /\.asar$/), [])

  // says it is far too big to be a theme
  const huge = buildZip([{name: 'a.asar', data: theme, store: true, declaredSize: 2 ** 31}])
  assert.deepEqual(await readZip(huge, /\.asar$/), [])
})

test('survives a damaged directory', async () => {
  const zip = buildZip([{name: 'a.asar', data: theme}])

  // the pointer to the directory leads nowhere
  const lost = new Uint8Array(zip)
  new DataView(lost.buffer).setUint32(lost.length - 22 + 16, 0xfffffff0, true)
  assert.deepEqual(await readZip(lost, /\.asar$/), [])

  // cut short
  assert.deepEqual(await readZip(zip.subarray(0, zip.length - 30), /\.asar$/), [])
})
