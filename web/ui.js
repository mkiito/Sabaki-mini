'use strict'

// What a phone needs around Sabaki's own screen: a menu button, buttons to step through
// the game (there is no keyboard), touch dragging, and a way to open files handed to the page.

const fs = require('./shims/fs.js')
const dialogs = require('./dialogs.js')

const {el, L} = dialogs

function sabaki() {
  return require('../src/modules/sabaki.js').default
}

const ICONS = {
  menu: 'M3 6h18v2H3zM3 11h18v2H3zM3 16h18v2H3z',
  first: 'M6 6h2v12H6zM9.5 12l8.5 6V6z',
  prev: 'M15.4 7.4L14 6l-6 6 6 6 1.4-1.4L10.8 12z',
  next: 'M8.6 16.6L10 18l6-6-6-6-1.4 1.4 4.6 4.6z',
  last: 'M16 6h2v12h-2zM6 18l8.5-6L6 6z',
  up: 'M7.4 15.4L12 10.8l4.6 4.6L18 14l-6-6-6 6z',
  down: 'M7.4 8.6L12 13.2l4.6-4.6L18 10l-6 6-6-6z',
}

function icon(name) {
  const wrapper = document.createElement('span')

  wrapper.className = 'sw-ico'
  wrapper.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="${ICONS[name]}"/></svg>`

  return wrapper
}

function buildTopBar() {
  const title = el('span', {class: 'sw-title', text: document.title})
  const bar = el(
    'div',
    {class: 'sw-topbar'},
    el(
      'button',
      {type: 'button', class: 'sw-menu-btn', 'aria-label': L('menu'), onClick: dialogs.openMainMenu},
      icon('menu'),
    ),
    title,
  )

  const titleElement = document.querySelector('title')

  if (titleElement) {
    new MutationObserver(() => (title.textContent = document.title)).observe(titleElement, {
      childList: true,
      characterData: true,
      subtree: true,
    })
  }

  return bar
}

function stepButton(name, label, action, {repeat = false} = {}) {
  const button = el('button', {type: 'button', 'aria-label': label, title: label}, icon(name))
  let delay = 0
  let timer = 0

  const stop = () => {
    clearTimeout(delay)
    clearInterval(timer)
  }

  if (repeat) {
    // Holding the button keeps stepping, like holding an arrow key.
    button.addEventListener('pointerdown', (evt) => {
      if (evt.button !== 0) return

      stop()
      action()
      delay = setTimeout(() => (timer = setInterval(action, 90)), 450)
    })

    for (const type of ['pointerup', 'pointerleave', 'pointercancel']) {
      button.addEventListener(type, stop)
    }

    // Keyboard and screen readers click without a pointer.
    button.addEventListener('click', (evt) => {
      if (evt.detail === 0) action()
    })
  } else {
    button.addEventListener('click', action)
  }

  return button
}

function buildBottomBar() {
  return el(
    'div',
    {class: 'sw-bottombar'},
    stepButton('first', '⏮', () => sabaki().goToBeginning()),
    stepButton('prev', '◀', () => sabaki().goStep(-1), {repeat: true}),
    stepButton('up', '▲', () => sabaki().goToSiblingVariation(-1)),
    stepButton('down', '▼', () => sabaki().goToSiblingVariation(1)),
    stepButton('next', '▶', () => sabaki().goStep(1), {repeat: true}),
    stepButton('last', '⏭', () => sabaki().goToEnd()),
  )
}

// Sabaki's sliders, graph and splitters are dragged with the mouse. A finger sends touch
// events instead, so pass them on as the mouse events those parts expect.
function installTouchDrag(selector) {
  let active = null

  const send = (type, target, touch) =>
    target.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        button: 0,
        buttons: type === 'mouseup' ? 0 : 1,
        clientX: touch.clientX,
        clientY: touch.clientY,
        screenX: touch.screenX,
        screenY: touch.screenY,
      }),
    )

  document.addEventListener(
    'touchstart',
    (evt) => {
      if (evt.touches.length !== 1 || !(evt.target instanceof Element)) return
      if (!evt.target.closest(selector)) return

      active = evt.target
      send('mousedown', active, evt.touches[0])
      evt.preventDefault()
    },
    {passive: false},
  )

  document.addEventListener(
    'touchmove',
    (evt) => {
      if (!active) return

      send('mousemove', document, evt.touches[0])
      evt.preventDefault()
    },
    {passive: false},
  )

  const end = (evt) => {
    if (!active) return

    const touch = evt.changedTouches[0]
    const target = active

    active = null
    if (touch) send('mouseup', target, touch)
  }

  document.addEventListener('touchend', end)
  document.addEventListener('touchcancel', end)
}

// Files can arrive from outside: dropped on the page, or handed over by the Android app.
let appReady = false

window.addEventListener('load', () => setTimeout(() => (appReady = true), 400))

async function whenReady() {
  while (!appReady) await new Promise((resolve) => setTimeout(resolve, 100))
}

window.sabakiOpen = async function sabakiOpen(name, data) {
  const bytes =
    typeof data === 'string'
      ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      : new Uint8Array(data)
  const filename = `/uploads/${String(name || 'game.sgf').replace(/[\\/]+/g, '_')}`

  fs.__register(filename, bytes)

  await whenReady()
  sabaki().loadFile(filename)
}

window.addEventListener(
  'drop',
  async (evt) => {
    const file = evt.dataTransfer && evt.dataTransfer.files[0]
    if (!file) return

    evt.preventDefault()
    evt.stopImmediatePropagation()

    const filename = await dialogs.registerUpload(file)
    sabaki().loadFile(filename)
  },
  true,
)

// Sabaki redraws itself when the screen turns between upright and sideways.
const portrait = window.matchMedia('(orientation: portrait) and (max-width: 900px)')

portrait.addEventListener('change', async () => {
  await whenReady()
  sabaki().setState({})
})

// "Back" (the phone's button or the browser's) should close whatever is open (a menu, a window,
// a sheet, a mode) and leave the app only when nothing is. Each open thing gets one history entry,
// and going back to it is answered like the Escape key.
function layerCount() {
  const {state} = sabaki()
  let count = document.querySelectorAll('.sw-popup-layer, .sw-overlay, .sw-drawer-layer').length

  if (state.openDrawer != null) count++
  if (state.mode !== 'play') count++

  return count
}

function installBackStack() {
  let pushed = 0
  let waitingForPop = false

  const sync = () => {
    if (waitingForPop) return

    const wanted = layerCount()

    while (pushed < wanted) history.pushState({sabakiLayer: ++pushed}, '')

    if (pushed > wanted) {
      // Something was closed with its own button: drop the extra entries again.
      const extra = pushed - wanted

      pushed = wanted
      waitingForPop = true
      setTimeout(() => (waitingForPop = false), 600)
      history.go(-extra)
    }
  }

  // Sabaki makes buttons out of links with href="#" (the tabs in Preferences, for one).
  // Following such a link fires popstate, which would look like the Back button and close
  // whatever is open, so a link like that is not followed.
  document.addEventListener(
    'click',
    (evt) => {
      const link = evt.target instanceof Element ? evt.target.closest('a[href^="#"]') : null
      if (link) evt.preventDefault()
    },
    true,
  )

  window.addEventListener('popstate', () => {
    if (waitingForPop) {
      waitingForPop = false
      return
    }

    pushed = Math.max(0, pushed - 1)

    document.body.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}),
    )
  })

  setInterval(sync, 150)
}

function init() {
  document.body.append(buildTopBar(), buildBottomBar())
  installTouchDrag('.resizer, #graph, #winrategraph, .slider')
  installBackStack()
}

// Sabaki draws itself straight into <body> and would throw away anything added before that,
// so wait until it has done so.
function start() {
  setTimeout(init, 0)
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
else start()
