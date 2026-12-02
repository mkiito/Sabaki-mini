'use strict'

// Builds Sabaki's own page code for a browser. Nothing in ../src is edited:
//  - Node and Electron modules are swapped for the small stand-ins in ./shims,
//  - the few source changes that cannot be avoided are applied by ./patch-loader.js.

const path = require('path')
const webpack = require('webpack')

const root = path.resolve(__dirname, '..')
const shim = (name) => path.resolve(__dirname, 'shims', name)

module.exports = {
  context: root,
  entry: './web/entry.js',
  target: 'web',
  devtool: false,

  output: {
    filename: 'bundle.js',
    path: path.resolve(root, 'dist'),
  },

  node: {
    __dirname: 'mock',
    __filename: 'mock',
  },

  performance: {hints: false},
  ignoreWarnings: [/Critical dependency/],

  resolve: {
    alias: {
      // The same preact swap that Sabaki's own webpack config does.
      react$: 'preact/compat',
      'react-dom/test-utils$': 'preact/test-utils',
      'react-dom$': 'preact/compat',
      'react/jsx-runtime$': 'preact/jsx-runtime',

      // Node and Electron.
      fs$: shim('fs.js'),
      path$: shim('path.js'),
      electron$: shim('electron.js'),
      child_process$: shim('child_process.js'),
      'cross-spawn$': shim('cross-spawn.js'),
      winston$: shim('winston.js'),
      'fix-path$': shim('fix-path.js'),
      rimraf$: shim('rimraf.js'),
      'iconv-lite$': shim('iconv-lite.js'),

      // Translations are packed into the bundle.
      '@sabaki/i18n$': shim('sabaki-i18n.js'),
    },
  },

  externals: {
    moment: 'null',
  },

  module: {
    rules: [
      {
        test: /\.js$/,
        include: path.resolve(root, 'src'),
        loader: path.resolve(__dirname, 'patch-loader.js'),
      },
      {
        test: /\.i18n\.js$/,
        include: /node_modules[\\/]@sabaki[\\/]i18n/,
        type: 'asset/source',
      },
    ],
  },

  plugins: [
    // `node:path` and friends mean the same as `path` here.
    new webpack.NormalModuleReplacementPlugin(/^node:/, (resource) => {
      resource.request = resource.request.replace(/^node:/, '')
    }),

    new webpack.ProvidePlugin({
      process: shim('process.js'),
      Buffer: ['buffer', 'Buffer'],
    }),

    new webpack.DefinePlugin({
      __SABAKI_VERSION__: JSON.stringify(require('../package.json').version),
    }),
  ],
}
