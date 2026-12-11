'use strict'

// Webpack loader that makes the few source changes Sabaki needs to run in a browser.
// Sabaki's own files stay untouched on disk; every change is listed here. If a line
// can no longer be found (after updating Sabaki, say), the build stops and says so.

const patches = [
  {
    file: /src[\\/]menu\.js$/,
    reason: 'A browser can only read the clipboard asynchronously.',
    from: "click: () => sabaki.loadContent(clipboard.readText(), 'sgf'),",
    to: "click: async () => sabaki.loadContent(await clipboard.readText(), 'sgf'),",
  },
  {
    file: /src[\\/]components[\\/]App\.js$/,
    reason: 'On a phone held upright, the sidebar goes below the board instead of beside it.',
    from: "id: 'mainlayout',",
    to: "id: 'mainlayout',\n        vertical: window.__swVertical ? window.__swVertical() : false,",
  },
  {
    file: /src[\\/]components[\\/]App\.js$/,
    reason: 'Only ask "leave this page?" when there are changes that would be lost.',
    from: "evt.returnValue = ' '",
    to: "if (sabaki.generateTreeHash() === sabaki.treeHash) return\n\n      evt.returnValue = ' '",
  },
  {
    file: /src[\\/]setting\.js$/,
    reason: 'Node can load a .json file with require; a browser has to read and parse it.',
    from: 'Object.assign({}, require(packagePath(x)), {',
    to: "Object.assign({}, JSON.parse(fs.readFileSync(packagePath(x), 'utf8').replace(/^\\uFEFF/, '')), {",
  },
  {
    file: /src[\\/]components[\\/]ThemeManager\.js$/,
    reason: 'A theme is a folder in the in-memory file system, so its style sheet is handed to the page as a blob: address.',
    from: "href: join(currentTheme.path, currentTheme.main || 'styles.css'),",
    to: "href: window.__swThemeHref(join(currentTheme.path, currentTheme.main || 'styles.css')),",
  },
  {
    file: /src[\\/]components[\\/]ThemeManager\.js$/,
    reason: 'The same for the pictures picked in Preferences (stones, board, background).',
    from: 'this.setState({[data[key]]: setting.get(key)})',
    to: "this.setState({\n        [data[key]]:\n          key === 'theme.current' ? setting.get(key) : window.__swUrl(setting.get(key)),\n      })",
  },
]

module.exports = function patchLoader(source) {
  for (const patch of patches) {
    if (!patch.file.test(this.resourcePath)) continue

    if (!source.includes(patch.from)) {
      throw new Error(
        `web/patch-loader.js: cannot find the text to change in ${this.resourcePath}:\n${patch.from}`,
      )
    }

    source = source.replace(patch.from, () => patch.to)
  }

  return source
}
