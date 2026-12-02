'use strict'

function unsupported() {
  throw new Error('Go engines can only be started on a computer.')
}

module.exports = unsupported
module.exports.spawn = unsupported
module.exports.sync = unsupported
