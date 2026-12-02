const test = require('node:test')
const assert = require('node:assert/strict')
const nodePath = require('node:path').posix
const path = require('../shims/path.js')

test('matches node:path on the functions Sabaki uses', () => {
  const samples = [
    '/', '/a', '/a/', '/a/b.sgf', 'a/b/c.txt', 'a', '.', '..', '', './a/../b', '/a/./b//c/..',
    '/uploads/game.SGF', '/userdata/themes/x/package.json', 'no.ext', '.hidden', 'a.', '/a/b.tar.gz',
  ]

  for (const p of samples) {
    assert.equal(path.normalize(p), nodePath.normalize(p), `normalize(${p})`)
    assert.equal(path.dirname(p), nodePath.dirname(p), `dirname(${p})`)
    assert.equal(path.basename(p), nodePath.basename(p), `basename(${p})`)
    assert.equal(path.extname(p), nodePath.extname(p), `extname(${p})`)
    assert.equal(path.isAbsolute(p), nodePath.isAbsolute(p), `isAbsolute(${p})`)
  }

  assert.equal(path.basename('/a/b.sgf', '.sgf'), 'b')
  assert.equal(path.join('/userdata', 'themes', 'x', '..', 'y'), nodePath.join('/userdata', 'themes', 'x', '..', 'y'))
  assert.equal(path.join('a', '', 'b'), 'a/b')
  assert.equal(path.join(), '.')
  assert.equal(path.resolve('/', 'a', '../b'), '/b')
  assert.equal(path.resolve('/x', '/y', 'z'), '/y/z')
  assert.equal(path.resolve('rel'), '/rel')
  assert.equal(path.relative('/a/b', '/a/c/d'), nodePath.relative('/a/b', '/a/c/d'))
})
