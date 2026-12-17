#!/usr/bin/env bash
# Publica um branch local em produção (correcoes-base). Uso: scripts/publish.sh <branch>   (sem branch: só lint + build)
# Para no primeiro erro. Lint aceita só os 2 avisos conhecidos (aria-controls em cards-manager; 'now' em top-expenses).
set -euo pipefail
cd "$(dirname "$0")/.."
pkill -f "next dev" 2>/dev/null || true
warnings=$(npx next lint 2>&1 | grep -c Warning || true)
[ "$warnings" -le 2 ] || { npx next lint; echo "Lint com avisos novos"; exit 1; }
npx tsc --noEmit -p . >/dev/null || { npx tsc --noEmit -p . | head -20; exit 1; }
npx next build > /tmp/moneo-build.log 2>&1 || { tail -30 /tmp/moneo-build.log; exit 1; }
rm -rf .next
echo "lint e build ok"
[ $# -ge 1 ] || exit 0
branch="$1"
git diff --quiet && git diff --cached --quiet || { echo "Há mudanças sem commit"; exit 1; }
git checkout -q correcoes-base
git fetch -q origin correcoes-base && git merge -q --ff-only FETCH_HEAD
git merge -q --ff-only "$branch"
for i in 1 2 3 4; do git push -q origin correcoes-base && break || sleep $((2**i)); done
git branch -d "$branch"
echo "publicado: $(git log --oneline -1)"
