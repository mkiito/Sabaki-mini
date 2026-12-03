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
