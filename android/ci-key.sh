#!/usr/bin/env bash
# Helper for .github/workflows/apk.yml (the build runs it twice: once to check the key early,
# once to build with it).
#
# The key that signs the Android app is a secret and is not in this repository. It lives in the
# repository's Secrets (Settings > Secrets and variables > Actions) under the name SIGNING_KEY,
# as one line:
#
#     <password>:<keystore file as base64>
#
# This script turns that back into a keystore file, written to the path given as the first
# argument, and checks that the file opens and holds the certificate pinned in
# signing-certificate.sha256. On success it prints the password, and nothing else, on standard
# output: capture it with $( ) so that it never reaches the logs.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
out="${1:?usage: ci-key.sh <where to write the keystore>}"

fail() {
  rm -f "$out"
  echo "::error::$1" >&2
  exit 1
}

# A value pasted into a web form can pick up spaces or line breaks. They are not part of it.
key="$(printf '%s' "${SIGNING_KEY:-}" | tr -d ' \t\r\n')"

[ -n "$key" ] || fail "Нет секрета SIGNING_KEY. Без своего ключа APK не собирается: добавьте секрет в Settings → Secrets and variables → Actions."

case "$key" in
  *:*) ;;
  *) fail "Секрет SIGNING_KEY записан неправильно: в нём должно быть «пароль:ключ». Вставьте весь текст из файла с ключом." ;;
esac

password="${key%%:*}"
encoded="${key#*:}"

[ -n "$password" ] && [ -n "$encoded" ] || fail "Секрет SIGNING_KEY записан неправильно: нет пароля или самого ключа. Вставьте весь текст из файла с ключом."

umask 077
{ printf '%s' "$encoded" | base64 -d > "$out" 2>/dev/null && [ -s "$out" ]; } || fail "Не удалось прочитать ключ из секрета SIGNING_KEY: текст вставлен не целиком или с ошибкой."

expected="$(tr -d ': \t\r\n' < "$here/signing-certificate.sha256" | tr 'A-F' 'a-f')"

# SHA-256 of the certificate file is the same number that apksigner shows as "certificate SHA-256 digest".
if ! actual="$(KEYTOOL_PASSWORD="$password" keytool -exportcert -alias sabaki -keystore "$out" -storetype PKCS12 -storepass:env KEYTOOL_PASSWORD 2>/dev/null | sha256sum | cut -d' ' -f1)"; then
  fail "Ключ из секрета SIGNING_KEY не открылся: неверный пароль, повреждённый файл или в нём нет записи sabaki."
fi

[ "$actual" = "$expected" ] || fail "В секрете SIGNING_KEY лежит не тот ключ: отпечаток $actual, а должен быть $expected."

printf '%s' "$password"
