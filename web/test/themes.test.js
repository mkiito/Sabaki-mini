const test = require('node:test')
const assert = require('node:assert/strict')
const {resolveObjectURL} = require('node:buffer')

function memoryStorage() {
  const data = {}
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => void (data[k] = String(v)),
    removeItem: (k) => void delete data[k],
    data,
  }
}

function fresh() {
  globalThis.localStorage = memoryStorage()

  for (const name of ['shims/fs.js', 'themes.js']) {
    delete require.cache[require.resolve('../' + name)]
  }

  return {fs: require('../shims/fs.js'), themes: require('../themes.js')}
}

const lookup = (pictures, sheets = {}) => ({
  urlFor: (file) => (file in pictures ? `blob:${pictures[file]}` : null),
  readCss: (file) => (file in sheets ? sheets[file] : null),
})

test('finds the file a style sheet means', () => {
  const {themes} = fresh()

  assert.equal(themes.localFile('./board.jpg', '/userdata/themes/t'), '/userdata/themes/t/board.jpg')
  assert.equal(themes.localFile('img/a b.png', '/t'), '/t/img/a b.png')
  assert.equal(themes.localFile('img/a%20b.png?v=2#x', '/t'), '/t/img/a b.png')
  assert.equal(themes.localFile('../up.png', '/t/sub'), '/t/up.png')

  for (const other of ['', ' ', 'https://x.org/a.png', 'data:image/png;base64,AAA', 'blob:x', '//x.org/a.png', '#frag']) {
    assert.equal(themes.localFile(other, '/t'), null, other)
  }
})

test('points the pictures of a style sheet to addresses the page can load', () => {
  const {themes} = fresh()
  const pictures = {'/t/board.jpg': 'B', '/t/a.svg': 'A', '/t/c d.png': 'C', '/t/e.png': 'E'}

  const css = themes.rewriteCss(
    `.a { background: url('./board.jpg') }
     .b { background: url("a.svg") no-repeat }
     .c { background: url( c%20d.png ) }
     .d { background: url(e.png?x=1) }`,
    '/t',
    lookup(pictures),
  )

  assert.equal(
    css,
    `.a { background: url("blob:B") }
     .b { background: url("blob:A") no-repeat }
     .c { background: url("blob:C") }
     .d { background: url("blob:E") }`,
  )
})

test('leaves alone what is not a file here', () => {
  const {themes} = fresh()
  const css = `.a { background: url(https://x.org/a.png) }
.b { background: url("data:image/png;base64,AAAA") }
.c { filter: url(#blur) }
.d { background: url(missing.png) }`

  assert.equal(themes.rewriteCss(css, '/t', lookup({})), css)
})

test('drops comments, so pictures that are only mentioned there are not looked up', () => {
  const {themes} = fresh()
  const asked = []

  const css = themes.rewriteCss('/* url(old.png) */ a { color: red } /* b {} */', '/t', {
    urlFor: (file) => (asked.push(file), null),
    readCss: () => null,
  })

  assert.equal(css.trim(), 'a { color: red }')
  assert.deepEqual(asked, [])
})

test('puts @import-ed style sheets in place, finding their pictures next to them', () => {
  const {themes} = fresh()
  const sheets = {
    '/t/parts/stones.css': '.s { background: url(black.svg) }',
    '/t/more.css': '.m { color: blue }',
  }
  const pictures = {'/t/parts/black.svg': 'K'}

  const css = themes.rewriteCss(
    `@import "parts/stones.css";
@import url('more.css') screen and (min-width: 600px);
@import url(https://fonts.example/x.css);
@import 'gone.css';
.x { color: red }`,
    '/t',
    lookup(pictures, sheets),
  )

  assert.match(css, /\.s \{ background: url\("blob:K"\) \}/)
  assert.match(css, /@media screen and \(min-width: 600px\) \{\n\.m \{ color: blue \}\n\}/)
  assert.match(css, /@import url\(https:\/\/fonts\.example\/x\.css\);/)
  assert.doesNotMatch(css, /gone\.css/)
  assert.match(css, /\.x \{ color: red \}/)
})

test('does not follow @import chains forever', () => {
  const {themes} = fresh()
  const sheets = {'/t/a.css': '@import "a.css"; .loop { color: red }'}

  const css = themes.rewriteCss('@import "a.css";', '/t', lookup({}, sheets))

  assert.ok(css.length < 1000)
  assert.match(css, /\.loop/)
})

test('turns an installed theme into a style sheet whose pictures can be loaded', async () => {
  const {fs, themes} = fresh()
  const folder = '/userdata/themes/t1'

  fs.mkdirSync(folder, {recursive: true})
  fs.writeFileSync(`${folder}/styles.css`, ".a { background: url('./board.jpg') }\n.b { background: url(white.svg) }")
  fs.writeFileSync(`${folder}/board.jpg`, Buffer.from([1, 2, 3]))
  fs.writeFileSync(`${folder}/white.svg`, '<svg xmlns="http://www.w3.org/2000/svg"/>')

  const href = themes.cssHref(`${folder}/styles.css`)
  assert.match(href, /^blob:/)

  const css = await resolveObjectURL(href).text()
  const [board, stone] = [...css.matchAll(/url\("(blob:[^"]+)"\)/g)].map((x) => resolveObjectURL(x[1]))

  assert.deepEqual([...new Uint8Array(await board.arrayBuffer())], [1, 2, 3])
  assert.equal(stone.type, 'image/svg+xml')

  // the same theme gives the same address; a changed picture gives a new one
  assert.equal(themes.cssHref(`${folder}/styles.css`), href)
  fs.writeFileSync(`${folder}/board.jpg`, Buffer.from([9, 9]))
  assert.notEqual(themes.cssHref(`${folder}/styles.css`), href)
})

test('a style sheet that is not there is left as it was', () => {
  const {themes} = fresh()

  assert.equal(themes.cssHref('/userdata/themes/none/styles.css'), '/userdata/themes/none/styles.css')
})

test('single pictures: files get an address, everything else stays as it is', async () => {
  const {fs, themes} = fresh()

  fs.mkdirSync('/userdata/images', {recursive: true})
  fs.writeFileSync('/userdata/images/stone.png', Buffer.from([7, 7, 7]))

  const address = themes.urlFor('/userdata/images/stone.png')

  assert.match(address, /^blob:/)
  assert.equal(resolveObjectURL(address).type, 'image/png')
  assert.equal(themes.urlFor('/userdata/images/stone.png'), address)

  assert.equal(themes.urlFor(null), null)
  assert.equal(themes.urlFor(''), '')
  assert.equal(themes.urlFor(undefined), undefined)
  assert.equal(themes.urlFor('https://x.org/a.png'), 'https://x.org/a.png')
  assert.equal(themes.urlFor('data:image/png;base64,AA'), 'data:image/png;base64,AA')
  assert.equal(themes.urlFor('/userdata/images/missing.png'), '/userdata/images/missing.png')
})
