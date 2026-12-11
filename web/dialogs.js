'use strict'

// Replacements for the things the desktop version asks the operating system to do:
// message boxes, "open file", "save file" and menus.

const fs = require('./shims/fs.js')
const path = require('./shims/path.js')
const {ipcRenderer} = require('./shims/electron.js')
const native = require('./native.js')
const zip = require('./zip.js')

const strings = {
  en: {
    menu: 'Menu',
    close: 'Close',
    saveTitle: 'Save game',
    fileName: 'File name',
    save: 'Save',
    cancel: 'Cancel',
    storageFull:
      'Not enough storage space in the app: this works for now, but will be gone after the app is closed.',
  },
  ru: {
    menu: 'Меню',
    close: 'Закрыть',
    saveTitle: 'Сохранить партию',
    fileName: 'Имя файла',
    save: 'Сохранить',
    cancel: 'Отмена',
    storageFull:
      'В памяти приложения не хватило места: сейчас это работает, но после закрытия приложения пропадёт.',
  },
}

function L(key) {
  const lang = String(window.sabaki.setting.get('app.lang') || 'en')
  const table = strings[lang.slice(0, 2)] || strings.en

  return table[key] || strings.en[key]
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)

  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue

    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value)
    else node.setAttribute(key, value === true ? '' : value)
  }

  for (const child of children.flat()) {
    if (child != null && child !== false) node.append(child)
  }

  return node
}

function clean(label) {
  // Sabaki marks keyboard shortcuts in labels with "&"; a phone has no use for them.
  return String(label == null ? '' : label).replace(/&(?=\w)/g, '')
}

// Dialogs

let dialogCount = 0

function openOverlay(content, {onEscape} = {}) {
  const overlay = el('div', {class: 'sw-overlay'}, content)

  const onKeyDown = (evt) => {
    if (evt.key !== 'Escape' || !onEscape) return

    evt.preventDefault()
    evt.stopPropagation()
    onEscape()
  }

  document.addEventListener('keydown', onKeyDown, true)
  document.body.append(overlay)
  dialogCount++

  return () => {
    document.removeEventListener('keydown', onKeyDown, true)
    overlay.remove()
    dialogCount--
  }
}

function showMessageBox({message = '', type = 'info', buttons = ['OK'], cancelId = 0} = {}) {
  return new Promise((resolve) => {
    let close = null
    const finish = (response) => {
      close()
      resolve({response, checkboxChecked: false})
    }

    const first = el('button', {
      type: 'button',
      class: 'sw-primary',
      text: clean(buttons[0]),
      onClick: () => finish(0),
    })

    const others = buttons.slice(1).map((label, i) =>
      el('button', {type: 'button', text: clean(label), onClick: () => finish(i + 1)}),
    )

    close = openOverlay(
      el(
        'div',
        {class: `sw-dialog sw-${type}`, role: 'alertdialog'},
        el('p', {class: 'sw-message', text: String(message)}),
        el('div', {class: 'sw-buttons'}, [...others.reverse(), first]),
      ),
      {onEscape: () => finish(cancelId)},
    )

    first.focus()
  })
}

function promptText({title, label, value, okLabel, cancelLabel}) {
  return new Promise((resolve) => {
    let close = null
    const finish = (result) => {
      close()
      resolve(result)
    }

    const input = el('input', {type: 'text', value, autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false'})
    const form = el(
      'form',
      {
        class: 'sw-dialog',
        onSubmit: (evt) => {
          evt.preventDefault()
          finish(input.value)
        },
      },
      el('h2', {text: title}),
      el('label', {}, el('span', {text: label}), input),
      el('div', {class: 'sw-buttons'}, [
        el('button', {type: 'button', text: cancelLabel, onClick: () => finish(null)}),
        el('button', {type: 'submit', class: 'sw-primary', text: okLabel}),
      ]),
    )

    close = openOverlay(form, {onEscape: () => finish(null)})
    input.focus()

    const dot = input.value.lastIndexOf('.')
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length)
  })
}

async function registerUpload(file) {
  const name = file.name.replace(/[\\/]+/g, '_') || 'game.sgf'
  const filename = `/uploads/${name}`

  fs.__register(filename, new Uint8Array(await file.arrayBuffer()))
  return filename
}

// A file chosen in an "open file" window. Games stay in memory, but a theme or a picture is
// something Sabaki is going to use later, so it gets special treatment.
async function registerChoice(file) {
  const name = file.name.replace(/[\\/]+/g, '_') || 'game.sgf'

  // A theme is usually downloaded as a .zip with the .asar inside, and the .asar is what
  // Sabaki installs. Take it out, so the .zip can be chosen as it is.
  if (/\.zip$/i.test(name)) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const [theme] = await zip.readZip(bytes, /\.asar$/i)

    if (theme) {
      const filename = `/uploads/${theme.name.split(/[\\/]/).pop()}`

      fs.__register(filename, theme.bytes)
      return filename
    }
  }

  // A picture picked in Preferences (stones, board, background) must still be there next time.
  if (/\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/i.test(name)) {
    const filename = `/userdata/images/${name}`

    fs.mkdirSync('/userdata/images', {recursive: true})
    fs.writeFileSync(filename, new Uint8Array(await file.arrayBuffer()))
    return filename
  }

  return registerUpload(file)
}

function showOpenDialog(options = {}) {
  return new Promise((resolve) => {
    const properties = options.properties || []

    // Folders cannot be chosen in a browser.
    if (properties.includes('openDirectory')) {
      return resolve({canceled: true, filePaths: []})
    }

    const input = el('input', {type: 'file', class: 'sw-hidden', tabindex: '-1'})
    if (properties.includes('multiSelections')) input.multiple = true

    let settled = false
    let leftPage = false

    const finish = (result) => {
      if (settled) return

      settled = true
      input.remove()
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      resolve(result)
    }

    const cancel = () => finish({canceled: true, filePaths: []})

    // Not every browser says when the file picker is dismissed, so also notice
    // that the person came back to the page without choosing anything.
    const onBlur = () => (leftPage = true)
    const onFocus = () => {
      if (!leftPage) return

      setTimeout(() => {
        if (!settled && input.files.length === 0) cancel()
      }, 1500)
    }

    input.addEventListener('cancel', cancel)
    input.addEventListener('change', async () => {
      if (input.files.length === 0) return cancel()

      try {
        const filePaths = []
        for (const file of input.files) filePaths.push(await registerChoice(file))

        finish({canceled: false, filePaths})
      } catch (err) {
        cancel()
      }
    })

    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)

    document.body.append(input)
    input.click()
  })
}

async function showSaveDialog(options = {}) {
  const filters = options.filters || []
  const extensions = filters.length > 0 ? filters[0].extensions || [] : []
  const extension = extensions.find((x) => x !== '*') || 'sgf'
  const suggested = options.defaultPath ? path.basename(options.defaultPath) : `game.${extension}`

  // The Android app shows its own "Save as" window afterwards, with this name filled in.
  if (native.isAndroid()) {
    return {canceled: false, filePath: `/downloads/${suggested}`}
  }

  const answer = await promptText({
    title: L('saveTitle'),
    label: L('fileName'),
    value: suggested,
    okLabel: L('save'),
    cancelLabel: L('cancel'),
  })

  if (answer == null) return {canceled: true}

  let name = answer.trim().replace(/[\\/:*?"<>|]+/g, '_') || suggested
  if (path.extname(name) === '') name += `.${extension}`

  return {canceled: false, filePath: `/downloads/${name}`}
}

// Menus

let popupClose = null

function closePopup() {
  if (popupClose) popupClose()
  popupClose = null
}

function menuList(items, onSelect) {
  const list = el('ul', {class: 'sw-menu-list'})

  for (const item of items) {
    if (!item || item.visible === false) continue

    if (item.type === 'separator') {
      list.append(el('li', {class: 'sw-separator', role: 'separator'}))
      continue
    }

    // Items for the desktop's own menus (quit, new window, updates) make no sense here.
    if ('clickMain' in item || 'role' in item) continue

    const label = clean(item.label)

    if (item.submenu) {
      const nested = menuList(item.submenu, onSelect)

      if (nested.children.length > 0) {
        list.append(
          el('li', {}, el('details', {}, el('summary', {text: label}), nested)),
        )
      }

      continue
    }

    const checkable = item.type === 'checkbox' || item.type === 'radio'
    const button = el(
      'button',
      {
        type: 'button',
        role: checkable ? 'menuitemcheckbox' : 'menuitem',
        'aria-checked': checkable ? String(!!item.checked) : null,
        disabled: item.enabled === false,
        onClick: () => onSelect(item),
      },
      el('span', {class: 'sw-check', text: checkable && item.checked ? '✓' : ''}),
      el('span', {text: label}),
    )

    list.append(el('li', {}, button))
  }

  return list
}

function popupMenu(template, x = 0, y = 0) {
  closePopup()

  const select = (item) => {
    closePopup()

    // helper.js hands out ids and waits for this message, like Electron's native menu does.
    if (item.id != null) ipcRenderer.emit('menu-click', {}, item.id)
  }

  const box = el('div', {class: 'sw-popup'}, menuList(template, select))
  const layer = el('div', {
    class: 'sw-popup-layer',
    onPointerdown: (evt) => {
      if (evt.target === layer) {
        evt.preventDefault()
        closePopup()
      }
    },
  }, box)

  const onKeyDown = (evt) => {
    if (evt.key === 'Escape') closePopup()
  }

  document.addEventListener('keydown', onKeyDown, true)
  document.body.append(layer)

  const margin = 8
  const left = Math.max(margin, Math.min(x, window.innerWidth - box.offsetWidth - margin))
  const top = Math.max(margin, Math.min(y, window.innerHeight - box.offsetHeight - margin))

  box.style.left = `${left}px`
  box.style.top = `${top}px`
  box.style.maxHeight = `${window.innerHeight - 2 * margin}px`

  popupClose = () => {
    document.removeEventListener('keydown', onKeyDown, true)
    layer.remove()
  }
}

let menuProps = {}
let drawerClose = null

ipcRenderer.handle('build-menu', (props) => {
  menuProps = props || {}
})

function closeMainMenu() {
  if (drawerClose) drawerClose()
  drawerClose = null
}

function openMainMenu() {
  closeMainMenu()

  const menu = require('../src/menu.js')

  // Sabaki's engine support needs programs that only run on a computer,
  // and this menu is always shown, so there is nothing to toggle.
  const i18n = require('../src/i18n.js')
  const menuBarLabel = i18n.t('menu.view', 'Toggle Menu &Bar')
  const template = menu.get(menuProps).filter((item) => item.id !== 'engines')

  for (const item of template) {
    if (item.id === 'view') {
      item.submenu = item.submenu.filter((x) => x.label !== menuBarLabel)
    }
  }

  const select = (item) => {
    closeMainMenu()
    ipcRenderer.emit(`menu-click-${item.id}`)
  }

  const sections = template
    .filter((item) => item.submenu)
    .map((item) => {
      const list = menuList(item.submenu, select)

      return el('details', {class: 'sw-section'}, el('summary', {text: clean(item.label)}), list)
    })

  const panel = el(
    'nav',
    {class: 'sw-drawer', 'aria-label': L('menu')},
    el(
      'div',
      {class: 'sw-drawer-head'},
      el('strong', {text: 'Sabaki'}),
      el('button', {type: 'button', class: 'sw-close', 'aria-label': L('close'), text: '✕', onClick: closeMainMenu}),
    ),
    el('div', {class: 'sw-drawer-body'}, sections),
  )

  const layer = el('div', {
    class: 'sw-drawer-layer',
    onPointerdown: (evt) => {
      if (evt.target === layer) closeMainMenu()
    },
  }, panel)

  const onKeyDown = (evt) => {
    if (evt.key === 'Escape') {
      evt.stopPropagation()
      closeMainMenu()
    }
  }

  document.addEventListener('keydown', onKeyDown, true)
  document.body.append(layer)

  drawerClose = () => {
    document.removeEventListener('keydown', onKeyDown, true)
    layer.remove()
  }
}

let toastTimer = 0

function toast(text, milliseconds = 3200) {
  document.querySelectorAll('.sw-toast').forEach((x) => x.remove())

  const node = el('div', {class: 'sw-toast', role: 'status', text})

  document.body.append(node)
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => node.remove(), milliseconds)
}

module.exports = {
  el,
  L,
  toast,
  registerUpload,
  showMessageBox,
  showOpenDialog,
  showSaveDialog,
  popupMenu,
  openMainMenu,
  closeMainMenu,
  isDialogOpen: () => dialogCount > 0,
}
