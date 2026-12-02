// The page's entry point. Order matters: the preload must define `window.sabaki`
// before any of Sabaki's own modules look for it.

import './preload.js'
import './ui.js'
import '../src/components/App.js'
