'use strict'

// Character set conversion through the browser's built-in TextDecoder.
// Covers the encodings Go game records use (UTF-8, GBK/GB2312, Big5, EUC-KR, Shift_JIS, ...).

const {Buffer} = require('buffer')

const aliases = {
  utf8: 'utf-8',
  ascii: 'windows-1252',
  latin1: 'windows-1252',
  binary: 'windows-1252',
  ucs2: 'utf-16le',
  utf16le: 'utf-16le',
  cp936: 'gbk',
  gb2312: 'gbk',
  cp949: 'euc-kr',
  cp950: 'big5',
  cp932: 'shift_jis',
  sjis: 'shift_jis',
  shiftjis: 'shift_jis',
  euckr: 'euc-kr',
  eucjp: 'euc-jp',
}

function label(encoding) {
  const key = String(encoding).trim().toLowerCase().replace(/_/g, '-')
  return aliases[key] || aliases[key.replace(/-/g, '')] || key
}

function encodingExists(encoding) {
  try {
    new TextDecoder(label(encoding))
    return true
  } catch (err) {
    return false
  }
}

function decode(buffer, encoding = 'utf-8') {
  const bytes =
    buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer || [])

  return new TextDecoder(label(encoding)).decode(bytes)
}

function encode(string, encoding = 'utf-8') {
  // Only UTF-8 can be written by the browser; that is also what Sabaki saves.
  return Buffer.from(new TextEncoder().encode(String(string)))
}

module.exports = {encodingExists, decode, encode}
