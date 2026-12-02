'use strict'

// The GTP console log is written to a file on desktop. Here it is simply dropped.

const noop = () => {}
const chain = () => format

const format = {
  combine: chain,
  timestamp: chain,
  printf: chain,
  simple: chain,
  json: chain,
  colorize: chain,
  label: chain,
}

function Transport() {}

const logger = {
  log: noop,
  info: noop,
  warn: noop,
  error: noop,
  debug: noop,
  add: noop,
  remove: noop,
  clear: noop,
  close: noop,
  end: noop,
  on: noop,
  transports: [],
}

module.exports = {
  format,
  transports: {File: Transport, Console: Transport},
  createLogger: () => logger,
}
