'use strict'

// Just enough of Node's `process` for code that was written for Electron.

const noop = () => {}

const process = {
  browser: true,
  title: 'browser',
  env: {},
  argv: ['sabaki'],
  platform: 'linux',
  arch: 'x64',
  version: 'v0.0.0',
  versions: {},
  pid: 1,
  cwd: () => '/',
  chdir: noop,
  umask: () => 0,
  exit: noop,
  emitWarning: noop,
  uptime: () => performance.now() / 1000,
  hrtime: () => {
    const t = performance.now()
    return [Math.floor(t / 1000), Math.floor((t % 1000) * 1e6)]
  },
  nextTick: (fn, ...args) => queueMicrotask(() => fn(...args)),
  on: () => process,
  once: () => process,
  off: () => process,
  addListener: () => process,
  removeListener: () => process,
  removeAllListeners: () => process,
  emit: () => false,
  listeners: () => [],
}

module.exports = process
