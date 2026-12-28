#!/usr/bin/env bash
# Запускает команду, печатает вывод и при ошибке публикует его в ветку ci-log.
# Использование: tools/ci-run.sh имя -- команда аргументы...
set -uo pipefail
name="$1"
shift
log="/tmp/ci-${name}.log"
"$@" >"$log" 2>&1
code=$?
cat "$log"
if [ $code -ne 0 ] && [ -n "${GH_TOKEN:-}" ] && [ -n "${GITHUB_REPOSITORY:-}" ]; then
  tmp=$(mktemp -d)
  (
    cd "$tmp" || exit 0
    git init -q
    cp "$log" log.txt
    git add log.txt
    git -c user.email=ci@local -c user.name=ci commit -qm "${name}: ошибка"
    git push -f -q "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" HEAD:ci-log
  ) || true
fi
exit $code
