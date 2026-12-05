'use strict'

// The Android app shows this page in a WebView and hands it a few helpers as
// `window.SabakiAndroid`. In an ordinary browser there is no such thing.

function bridge() {
  return typeof window === 'undefined' ? undefined : window.SabakiAndroid
}

function toBase64(bytes) {
  let binary = ''
  const chunk = 0x8000

  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }

  return btoa(binary)
}

module.exports = {
  isAndroid: () => !!bridge(),

  // Asks the phone where to put the file ("Save as" window).
  saveFile(name, bytes) {
    bridge().saveFile(name, toBase64(bytes))
  },

  readClipboard: () => String(bridge().readClipboard() || ''),
  writeClipboard: (text) => bridge().writeClipboard(String(text)),
  openExternal: (url) => bridge().openExternal(String(url)),
}
