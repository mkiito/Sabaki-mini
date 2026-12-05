'use strict'

// Stands in for the parts of Electron that Sabaki's page code imports.
// The window-level features live in web/preload.js (window.sabaki).

const EventEmitter = require('events')
const native = require('../native.js')

class IpcRenderer extends EventEmitter {
  constructor() {
    super()

    this.setMaxListeners(0)
    this.handlers = {}
  }

  // The web layer answers "messages to the main process" through these:
  handle(channel, handler) {
    this.handlers[channel] = handler
  }

  send(channel, ...args) {
    const handler = this.handlers[channel]
    if (handler) handler(...args)
  }

  sendSync(channel, ...args) {
    const handler = this.handlers[channel]
    return handler ? handler(...args) : undefined
  }

  invoke(channel, ...args) {
    const handler = this.handlers[channel]
    return Promise.resolve(handler ? handler(...args) : undefined)
  }
}

function copyWithTextarea(text) {
  const area = document.createElement('textarea')

  area.value = text
  area.setAttribute('readonly', '')
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
  document.body.append(area)
  area.select()

  try {
    document.execCommand('copy')
  } catch (err) {}

  area.remove()
}

const clipboard = {
  writeText(text) {
    text = String(text)

    if (native.isAndroid()) {
      native.writeClipboard(text)
      return Promise.resolve()
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => copyWithTextarea(text))
    }

    copyWithTextarea(text)
    return Promise.resolve()
  },

  // Reading is asynchronous in a browser (Electron's was not).
  async readText() {
    if (native.isAndroid()) return native.readClipboard()

    try {
      return await navigator.clipboard.readText()
    } catch (err) {
      return window.prompt('Paste here / Вставьте сюда:') || ''
    }
  },
}

const shell = {
  openExternal(url) {
    if (native.isAndroid()) native.openExternal(url)
    else window.open(url, '_blank', 'noopener')

    return Promise.resolve()
  },

  showItemInFolder() {},
}

const version = typeof __SABAKI_VERSION__ === 'undefined' ? '' : __SABAKI_VERSION__

const app = {
  name: 'Sabaki',
  getName: () => 'Sabaki',
  getVersion: () => version,
  getPath: () => '/userdata',
  isPackaged: true,
  quit() {},
}

const BrowserWindow = {
  getAllWindows: () => [{id: 1}],
  getFocusedWindow: () => ({id: 1}),
}

module.exports = {
  ipcRenderer: new IpcRenderer(),
  clipboard,
  shell,
  app,
  BrowserWindow,
}
