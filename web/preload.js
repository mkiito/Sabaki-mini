'use strict'

// Runs before Sabaki starts. In the desktop app, Electron's preload script gives the page
// `window.sabaki`; this file builds the same thing out of browser features.

const fs = require('./shims/fs.js')
const {clipboard, app, shell} = require('./shims/electron.js')
const dialogs = require('./dialogs.js')
const native = require('./native.js')
const themes = require('./themes.js')

// Sabaki asks for `require` to find out where it is running; there are no Node modules here.
window.require = function (name) {
  throw new Error(`"${name}" is not available in the browser.`)
}

function guessLanguage(available) {
  const tag = String(navigator.language || 'en').toLowerCase()
  const candidates = [tag, tag.split('-')[0]]

  if (tag.startsWith('zh')) {
    candidates.unshift(/tw|hk|mo|hant/.test(tag) ? 'zh-hant' : 'zh-hans')
  }

  for (const candidate of candidates) {
    const hit = available.find((x) => x.toLowerCase() === candidate)
    if (hit) return hit
  }

  return 'en'
}

const firstVisit = !fs.existsSync('/userdata/settings.json')
const setting = require('../src/setting.js')

if (firstVisit) {
  // On the first visit, speak the phone's language and show the panels that matter on a phone.
  setting
    .set('app.lang', guessLanguage(Object.keys(require('@sabaki/i18n'))))
    .set('view.show_graph', true)
    .set('view.show_comments', true)
}

function stylesUrl() {
  let css = ''

  try {
    css = fs.readFileSync(setting.stylesPath, 'utf8')
  } catch (err) {}

  return 'data:text/css;charset=utf-8,' + encodeURIComponent(css)
}

// Turn on sound only through play(): Sabaki mutes the page by asking Electron to.
let audioMuted = false
const play = HTMLMediaElement.prototype.play

HTMLMediaElement.prototype.play = function (...args) {
  this.muted = audioMuted
  return play.apply(this, args)
}

// Saving a file on the phone means downloading it.
fs.__onDownload((name, bytes) => {
  // In the Android app the phone itself asks where to save the file.
  if (native.isAndroid()) return native.saveFile(name, bytes)

  const url = URL.createObjectURL(new Blob([bytes], {type: 'application/octet-stream'}))
  const link = document.createElement('a')

  link.href = url
  link.download = name
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()

  setTimeout(() => URL.revokeObjectURL(url), 30000)
  dialogs.toast(`${name} ↓`)
})

// A theme or picture that does not fit in the browser's storage still works until the app is
// closed; say so once in a while instead of letting it vanish without a word.
let lastStorageWarning = 0

fs.__onPersistError(() => {
  if (Date.now() - lastStorageWarning < 20000) return

  lastStorageWarning = Date.now()
  dialogs.toast(dialogs.L('storageFull'), 7000)
})

// Themes and pictures live in the in-memory file system, which a style sheet cannot read from;
// ThemeManager (patched in patch-loader.js) asks for blob: addresses instead.
window.__swThemeHref = themes.cssHref
window.__swUrl = themes.urlFor

const noop = async () => {}

window.sabaki = {
  setting: {
    get: (key) => setting.get(key),
    set: async (key, value) => {
      setting.set(key, value)
      return window.sabaki.setting
    },
    getThemes: () => setting.getThemes(),
    loadThemes: async () => {
      setting.loadThemes()
      return setting.getThemes()
    },
    themesDirectory: setting.themesDirectory,
    get stylesPath() {
      return stylesUrl()
    },
    userDataDirectory: setting.userDataDirectory,
    onDidChange: (callback) => {
      setting.events.on('1', 'change', callback)
      return () => {}
    },
  },

  window: {
    setFullScreen: async (fullScreen) => {
      try {
        if (fullScreen) await document.documentElement.requestFullscreen()
        else if (document.fullscreenElement) await document.exitFullscreen()
      } catch (err) {}
    },
    isFullScreen: async () => !!document.fullscreenElement,
    isMaximized: async () => false,
    isMinimized: async () => false,
    setMenuBarVisibility: noop,
    setAutoHideMenuBar: noop,
    getContentSize: async () => [window.innerWidth, window.innerHeight],
    setContentSize: noop,
    setProgressBar: noop,
    close: noop,
    getId: async () => 1,
    on: (event, callback) => {
      if (!['focus', 'blur', 'resize'].includes(event)) return () => {}

      const handler = () => callback()

      window.addEventListener(event, handler)
      return () => window.removeEventListener(event, handler)
    },
    removeListener: () => {},
  },

  webContents: {
    setZoomFactor: noop,
    getZoomFactor: async () => 1,
    setAudioMuted: async (muted) => {
      audioMuted = !!muted
    },
    undo: async () => document.execCommand('undo'),
    redo: async () => document.execCommand('redo'),
    toggleDevTools: noop,
    getOSProcessId: async () => 0,
  },

  dialog: {
    showMessageBox: (options) => dialogs.showMessageBox(options),
    showOpenDialog: (options) => dialogs.showOpenDialog(options),
    showSaveDialog: (options) => dialogs.showSaveDialog(options),
  },

  menu: {
    popup: async (template, x, y) => dialogs.popupMenu(template, x, y),
  },

  app: {
    getName: async () => app.getName(),
    getVersion: async () => app.getVersion(),
    quit: noop,
    cancelQuit: noop,
  },

  shell: {
    openExternal: async (url) => shell.openExternal(url),
    showItemInFolder: noop,
  },

  clipboard: {
    readText: () => clipboard.readText(),
    writeText: (text) => clipboard.writeText(text),
  },

  getPathForFile: (file) => `/uploads/${file.name}`,
}

// Tells App.js whether to stack the board above the sidebar (portrait) or put them side by side.
const portrait = window.matchMedia('(orientation: portrait) and (max-width: 900px)')

window.__swVertical = () => portrait.matches
