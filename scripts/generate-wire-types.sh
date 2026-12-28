#!/usr/bin/env bash
set -euo pipefail

# Rust の宣言から `src/shared/api/wire.gen.ts` を生成する。`--check` の場合は、書き込まないで、一致しない場合に失敗する。

cd "$(dirname "$0")/.."
TARGET=src/shared/api/wire.gen.ts

work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
fresh="$work/wire.gen.ts"

if ! WIRE_TYPES_OUT="$fresh" cargo test --quiet --manifest-path src-tauri/Cargo.toml --locked -p app --lib \
  wire_types::the_declarations_are_written_for_the_frontend >"$work/log" 2>&1; then
  cat "$work/log" >&2
  exit 1
fi
if [ ! -s "$fresh" ]; then
  echo "宣言を生成するテストが実行されていない（src-tauri/src/wire_types.rs）" >&2
  exit 1
fi
npx prettier --stdin-filepath "$TARGET" <"$fresh" >"$work/formatted.ts"

if [ "${1:-}" != "--check" ]; then
  cp "$work/formatted.ts" "$TARGET"
  echo "$TARGET を書き出した"
  exit 0
fi

if ! diff -u "$TARGET" "$work/formatted.ts" >&2; then
  echo "$TARGET が Rust の宣言と一致しない。npm run wire:types を実行すること" >&2
  exit 1
fi
echo "$TARGET は Rust の宣言と一致している"
