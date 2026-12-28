#!/usr/bin/env bash
set -uo pipefail

BASELINE=34

cd "$(dirname "$0")/.."

# `npx` は、`npm warn` の行を標準エラー出力に出力する。
knip_stderr=$(mktemp)
trap 'rm -f "$knip_stderr"' EXIT
output=$(npx knip --include exports,types,files --reporter json --no-progress 2>"$knip_stderr")
knip_status=$?

# knip の終了コードは、報告がない場合は0、報告がある場合は1、実行に失敗した場合はそれ以外である。
if [ "$knip_status" -ne 0 ] && [ "$knip_status" -ne 1 ]; then
  echo "knip が実行できなかった（終了コード ${knip_status}）" >&2
  cat "$knip_stderr" >&2
  printf '%s\n' "$output" >&2
  exit 1
fi

count=$(printf '%s' "$output" | node -e '
  let raw = "";
  process.stdin.on("data", (c) => (raw += c));
  process.stdin.on("end", () => {
    let r;
    try {
      r = JSON.parse(raw);
    } catch {
      process.exit(2);
    }
    // knip 6 の JSON は、使用されていないファイルも、`issues` の要素の `files` に記載する。
    if (!Array.isArray(r.issues)) process.exit(2);
    let n = 0;
    for (const i of r.issues) {
      n += (i.files ?? []).length + (i.exports ?? []).length + (i.types ?? []).length;
    }
    process.stdout.write(String(n));
  });
')

if [ -z "$count" ]; then
  echo "knip の出力を解析できなかった。数えていないので緑にしない" >&2
  echo "--- stderr ---" >&2
  cat "$knip_stderr" >&2
  echo "--- stdout（先頭2000字）---" >&2
  printf '%.2000s\n' "$output" >&2
  exit 1
fi

if [ "$count" -gt "$BASELINE" ]; then
  echo "到達しない export/型/ファイルが増えた: ${count}（基準 ${BASELINE}）" >&2
  echo "" >&2
  npx knip --include exports,types,files --no-progress >&2 2>&1 || true
  exit 1
fi

if [ "$count" -lt "$BASELINE" ]; then
  echo "到達しない export/型/ファイルが ${count} 件に減った。scripts/check-deadcode.sh の BASELINE を下げること" >&2
  exit 1
fi

echo "knip unused: $count (baseline $BASELINE)"
