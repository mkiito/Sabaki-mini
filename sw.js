'use strict'

// Keeps a copy of the app on the phone so it starts without internet.
// build-static.js fills in the version and the file list.

const VERSION = 'e518870c4c19'
const FILES = ["./","LICENSE.md","bundle.js","bundle.js.LICENSE.txt","data/0.mp3","data/1.mp3","data/2.mp3","data/3.mp3","data/4.mp3","data/capture0.mp3","data/capture1.mp3","data/capture2.mp3","data/capture3.mp3","data/capture4.mp3","data/newgame.mp3","data/pass.mp3","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","img/edit/arrow.svg","img/edit/circle.svg","img/edit/cross.svg","img/edit/label.svg","img/edit/line.svg","img/edit/number.svg","img/edit/square.svg","img/edit/stone_-1.svg","img/edit/stone_1.svg","img/edit/triangle.svg","img/ui/badmove.svg","img/ui/balance.svg","img/ui/black.svg","img/ui/doubtfulmove.svg","img/ui/goodmove.svg","img/ui/interestingmove.svg","img/ui/player_-1.svg","img/ui/player_1.svg","img/ui/tatami.png","img/ui/unclear.svg","img/ui/white.svg","index.html","manifest.webmanifest","mobile.css","node_modules/@primer/octicons/build/svg/alert-16.svg","node_modules/@primer/octicons/build/svg/check-16.svg","node_modules/@primer/octicons/build/svg/chevron-down-16.svg","node_modules/@primer/octicons/build/svg/chevron-left-16.svg","node_modules/@primer/octicons/build/svg/chevron-right-16.svg","node_modules/@primer/octicons/build/svg/chevron-up-16.svg","node_modules/@primer/octicons/build/svg/file-directory-16.svg","node_modules/@primer/octicons/build/svg/pencil-16.svg","node_modules/@primer/octicons/build/svg/play-16.svg","node_modules/@primer/octicons/build/svg/pulse-16.svg","node_modules/@primer/octicons/build/svg/question-16.svg","node_modules/@primer/octicons/build/svg/square-fill-16.svg","node_modules/@primer/octicons/build/svg/three-bars-16.svg","node_modules/@primer/octicons/build/svg/triangle-down-16.svg","node_modules/@primer/octicons/build/svg/triangle-right-16.svg","node_modules/@primer/octicons/build/svg/x-16.svg","node_modules/@primer/octicons/build/svg/zap-16.svg","node_modules/@sabaki/deadstones/wasm/deadstones_bg.wasm","node_modules/@sabaki/shudan/css/board.png","node_modules/@sabaki/shudan/css/goban.css","node_modules/@sabaki/shudan/css/stone_-1.svg","node_modules/@sabaki/shudan/css/stone_1.svg","node_modules/pikaday/css/pikaday.css","node_modules/pikaday/css/site.css","node_modules/pikaday/css/theme.css","node_modules/pikaday/css/triangle.css","style/app.css","style/comments.css","style/index.css"]
const CACHE = `sabaki-${VERSION}`

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith('sabaki-') && key !== CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request

  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return

  event.respondWith(
    caches.match(request, {ignoreSearch: true}).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(request, copy))
          }

          return response
        }),
    ),
  )
})
