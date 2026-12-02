'use strict'

// Phones cannot start other programs, so Go engines (GTP) are not available.

function unsupported() {
  throw new Error('Go engines can only be started on a computer.')
}

module.exports = {
  spawn: unsupported,
  spawnSync: unsupported,
  exec: unsupported,
  execSync: unsupported,
  execFile: unsupported,
  execFileSync: unsupported,
  fork: unsupported,
}
