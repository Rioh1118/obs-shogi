#!/usr/bin/env bash
set -euo pipefail

BASELINE=1

cd "$(dirname "$0")/.."
# rustdoc は、警告の件数を、`(lib doc) generated N warnings` の行に出力する。0件の場合は、この行を出力しない。
# `(lib) generated` の行は、rustc の警告の件数である。cargo は、`CARGO_TERM_COLOR=always` の場合に、行の先頭に
# 色の制御文字を出力する。
out=$(cargo doc --manifest-path src-tauri/Cargo.toml --no-deps -p app \
  --document-private-items --color never 2>&1 || true)
count=$(printf '%s\n' "$out" |
  sed -n 's/^warning: .*(lib doc) generated \([0-9]*\) warning.*/\1/p' | tail -1)
count=${count:-0}

if [ "$count" -gt "$BASELINE" ]; then
  echo "rustdoc の警告が増えた: ${count}（基準 ${BASELINE}）" >&2
  echo "" >&2
  printf '%s\n' "$out" | grep -A 3 '^warning' >&2
  exit 1
fi

if [ "$count" -lt "$BASELINE" ]; then
  echo "rustdoc の警告が ${count} 件に減った。scripts/check-rustdoc-warnings.sh の BASELINE を下げること" >&2
  exit 1
fi

echo "rustdoc warnings: $count (baseline $BASELINE)"
