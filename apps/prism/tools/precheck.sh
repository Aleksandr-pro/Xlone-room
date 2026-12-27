#!/usr/bin/env bash
# Предпроверка перед push: синтаксис (tree-sitter) + формат (rustfmt на WASM).
# Нужна, потому что Rust-тулчейна в этой песочнице нет, а одна ошибка компиляции
# стоит цикла CI (~5 минут). Скрипт сам поднимает окружение после сброса песочницы:
# /tmp живёт до перезапуска контейнера, а репозиторий — всегда.
#
#   ./tools/precheck.sh            # проверить src/*.rs и ui/*.js
#   ./tools/precheck.sh --write    # отформатировать Rust-файлы на месте
set -u
RF=/tmp/rf
cd "$(dirname "$0")/.." || exit 1
WRITE=""
[ "${1:-}" = "--write" ] && WRITE="--write"

if [ ! -x "$RF/venv/bin/python" ] || [ ! -d "$RF/node_modules/@scalar/rust-fmt" ]; then
  echo "[precheck] поднимаю окружение в $RF"
  mkdir -p "$RF" && cd "$RF" || exit 1
  python3 -m venv venv >/dev/null 2>&1
  ./venv/bin/pip install -q tree-sitter tree-sitter-rust 2>&1 | tail -1
  npm init -y >/dev/null 2>&1
  npm install --no-audit --no-fund @scalar/rust-fmt 2>&1 | tail -1
  cd - >/dev/null || exit 1
fi

[ -f "$RF/check.py" ] || { echo "[precheck] нет $RF/check.py — пересоздай его"; exit 1; }
[ -f "$RF/fmt.mjs" ] || { echo "[precheck] нет $RF/fmt.mjs — пересоздай его"; exit 1; }

echo "== синтаксис Rust =="
"$RF/venv/bin/python" "$RF/check.py" src/*.rs || exit 1
echo "== формат Rust =="
node "$RF/fmt.mjs" $WRITE src/*.rs || exit 1
echo "== синтаксис JS =="
for f in ui/*.js; do node --check "$f" || exit 1; done
echo "js ok"

# Правила режима «только чаты» исполняются в DOM страницы; без jsdom их не
# проверить, а без проверки они молча падают (сборка 1.0.0).
echo "== правила «только чаты» =="
out=$(NODE_PATH="${NODE_PATH:-/tmp/jstest/node_modules}" node tools/test-chats-only.js 2>&1)
code=$?
if [ "$code" -eq 2 ]; then
  echo "jsdom недоступен — пропускаю (npm i --no-save jsdom)"
else
  echo "$out" | grep -E "^FAIL|прошли|провалов" || echo "$out" | tail -3
  [ "$code" -eq 0 ] || exit 1
fi
