'use strict'

const fs = require('./fs.js')

exports.rimraf = async (p) => {
  fs.rmSync(p, {recursive: true, force: true})
  return true
}

exports.rimrafSync = (p) => {
  fs.rmSync(p, {recursive: true, force: true})
  return true
}
