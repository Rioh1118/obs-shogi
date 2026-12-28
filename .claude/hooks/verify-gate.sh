#!/usr/bin/env bash

set -uo pipefail

gate_flatten() {
  printf '%s' "$1" | sed -E 's/\\$//' | tr '\n' ' '
}

GATE_STRIP_AWK='
{
  out = ""; n = length($0); i = 1
  while (i <= n) {
    c = substr($0, i, 1)
    if (c != "\047" && c != "\042") { out = out c; i++; continue }
    q = c; body = ""; j = i + 1; closed = 0
    while (j <= n) {
      d = substr($0, j, 1)
      if (q == "\042" && d == "\134" && j < n) {
        body = body d substr($0, j + 1, 1); j += 2; continue
      }
      if (d == q) { closed = 1; break }
      body = body d; j++
    }
    if (!closed) { out = out substr($0, i); i = n + 1; break }
    runs = (q == "\042" && (index(body, "$") || index(body, "\140")))
    if (runs) out = out q body q
    else if (all != "" || body ~ /[ \t]/) out = out q q
    else out = out q body q
    i = j + 1
  }
  print out
}'

# コマンドの文字列から、空白を含む引用符の中の文字を削除して、1行で返す。空白がない引用と、展開を含む二重引用符の中は残す。
gate_strip_quotes() {
  gate_flatten "$1" | awk -v all="" "$GATE_STRIP_AWK"
}

GATE_OPT_VALUE="('[^']*'|\"[^\"]*\"|(\\\\.|[^[:space:]<>])+)"
GATE_GIT_OPT="(--?(C|c|git-dir|work-tree|namespace|super-prefix)([[:space:]]+|=)$GATE_OPT_VALUE|-[^[:space:]<>]+)"
GATE_GIT_WORD="['\"\\\\]*[^[:space:];&|()]*git['\"]?"

GATE_READ_ONLY_VERBS_BASE='status|diff|log|show|rev-parse|branch|fetch|remote|describe'

# `GATE_BASE` のリポジトリで `git config` を実行する。git は、実行したフォルダのリポジトリの設定を含めて列挙する。
gate_config_at() {
  git -C "${GATE_BASE:-.}" config "$@"
}

# 作業ツリーを変更しない git のサブコマンドと、そのサブコマンドに展開される alias を、`|` で区切って返す。
# シェルのコマンドを実行する alias と、ファイルまたは設定を変更するオプションがある alias は含まない。
# `GATE_EXTRA_READ_ONLY` が設定されている場合は、alias の代わりに、その値を使用する。
gate_read_only_verbs() {
  if [ -n "${GATE_EXTRA_READ_ONLY+set}" ]; then
    printf '%s' "$GATE_READ_ONLY_VERBS_BASE${GATE_EXTRA_READ_ONLY:+|$GATE_EXTRA_READ_ONLY}"
    return 0
  fi

  local config names
  config=$(gate_config_at -z --get-regexp '^alias\.[^.]+$' 2>/dev/null \
    | tr '\n' ' ' | tr '\0' '\n') || {
    printf '%s' "$GATE_READ_ONLY_VERBS_BASE"
    return 0
  }

  names=$(printf '%s\n' "$config" \
    | sed -n "s/^alias\.\([^ ]*\) *\([^ !].*\)$/\1 \2/p" \
    | awk -v ro="$GATE_READ_ONLY_VERBS_BASE" '
        BEGIN { n = split(ro, a, "|"); for (i = 1; i <= n; i++) ok[a[i]] = 1 }
        !ok[$2] { next }
        /--output|(^| )-f( |$)|--file|--edit|--unset|--add|--replace-all/ { next }
        { printf "|%s", $1 }')

  printf '%s%s' "$GATE_READ_ONLY_VERBS_BASE" "$names"
}

GATE_COMMIT_VERB_BASE='commit|revert|cherry-pick|merge|rebase|am|pull'

# コミットを作成するサブコマンドに展開される alias を、`|` で区切って返す。
# `GATE_EXTRA_VERBS` が設定されている場合は、その値を返す。空の文字列は、alias がないことを示す。
gate_alias_verbs() {
  if [ -n "${GATE_EXTRA_VERBS+set}" ]; then
    printf '%s' "$GATE_EXTRA_VERBS"
    return 0
  fi

  local config known="$GATE_COMMIT_VERB_BASE" found="" added=1

  config=$(gate_config_at -z --get-regexp '^alias\.[^.]+$' 2>/dev/null \
    | tr '\n' ' ' | tr '\0' '\n') || return 0

  while [ "$added" -eq 1 ]; do
    added=0
    local names
    names=$(printf '%s\n' "$config" \
      | grep -E "(^|[^[:alnum:]_-])($known)([^[:alnum:]_-]|$)" \
      | sed -E 's/^alias\.([A-Za-z0-9_-]+).*/\1/' \
      | grep -E '^[A-Za-z0-9_-]+$')

    local name
    for name in $names; do
      case "|$found|" in
        *"|$name|"*) ;;
        *)
          found="${found:+$found|}$name"
          known="$known|$name"
          added=1
          ;;
      esac
    done
  done

  printf '%s' "$found"
}

gate_commit_verb() {
  local aliases
  aliases=$(gate_alias_verbs)
  printf '%s' "($GATE_COMMIT_VERB_BASE${aliases:+|$aliases})"
}

gate_commit_call() {
  gate_strip_quotes "$1" \
    | grep -Eo "(^|[;&|(]|[[:space:]])$GATE_GIT_WORD([[:space:]]+$GATE_GIT_OPT)*[[:space:]]+$(gate_commit_verb)([[:space:]]|$)" \
    | tail -1
}

# コミットを作成する git の呼び出しを含む場合に、0を返す。
gate_matches_commit() {
  [ -n "$(gate_commit_call "$1")" ]
}

gate_commit_count() {
  gate_strip_quotes "$1" \
    | grep -Eo "(^|[;&|(]|[[:space:]])$GATE_GIT_WORD([[:space:]]+$GATE_GIT_OPT)*[[:space:]]+$(gate_commit_verb)([[:space:]]|$)" \
    | grep -c .
}

# `git` と、コミットを作成するサブコマンドの、両方の語を含む場合に、0を返す。
gate_mentions_commit() {
  local flat
  flat=$(gate_flatten "$1" | tr -d "\"'\\\\")
  printf '%s' "$flat" | grep -Eq '(^|[^[:alnum:]_.-])git([^[:alnum:]_/-]|$)' \
    && printf '%s' "$flat" | grep -Eq "(^|[^[:alnum:]_./-])($GATE_COMMIT_VERB_BASE)([^[:alnum:]_./-]|\$)"
}

# コミットを作成する作業ツリーのルートのパスを返す。1つに決定できないコマンドでは、何も出力しない。
# Claude Code は、PreToolUse のフックを、コマンドを実行する前に実行する。シェルは、`git commit` を開始する前に、
# リダイレクトと置換を処理する。前の呼び出し、リダイレクト、置換が作業ツリーを変更しても、フックが読み取るのは、
# 変更の前の作業ツリーである。
gate_target_dir() {
  local command=$1 base=${2:-$PWD} call flat prefix suffix
  local GATE_BASE=$base

  call=$(gate_commit_call "$command")
  [ -n "$call" ] || return 0

  [ "$(gate_commit_count "$command")" -eq 1 ] || return 0

  case "$call" in
    *-C*|*--git-dir*|*--work-tree*|*--namespace*) return 0 ;;
  esac

  flat=$(gate_strip_quotes "$command")
  prefix=${flat%"$call"*}
  printf '%s\n' "$prefix" \
    | grep -Eq "^[[:space:]]*(git[[:space:]]+($(gate_read_only_verbs))([[:space:]][^;&|()<>]*)?(&&|;)[[:space:]]*)*$" \
    || return 0

  suffix=$(printf '%s\n' "${flat#*"$call"}" | awk -v all=1 "$GATE_STRIP_AWK")
  printf '%s\n' "$suffix" | grep -Eq '^[^;&|()<>`$]*$' || return 0

  case "$flat" in
    *'`'*|*'$('*|*'<('*|*'>('*|*'=('*) return 0 ;;
  esac

  case "$prefix" in
    *--output*) return 0 ;;
    *-C*|*--git-dir*|*--work-tree*) return 0 ;;
  esac

  git -C "$base" rev-parse --show-toplevel 2>/dev/null
}

# パスに対応する検証の種類（`ts`、`rust`、`hooks`、`ds`）を、空白で区切って返す。
gate_kinds_for_path() {
  local path=$1 kinds=""

  case "$path" in
    *.ts|*.tsx|*.scss|*.rs|tsconfig*.json|vite.config.ts|package.json|package-lock.json) kinds="ts" ;;
  esac
  case "$path" in
    src-tauri/capabilities/*) kinds="$kinds ts" ;;
  esac
  case "$path" in
    index.html|src-tauri/tauri.conf.json) kinds="$kinds ts" ;;
  esac
  case "$path" in
    *.rs|*Cargo.toml|*Cargo.lock|src-tauri/tauri.conf.json|src-tauri/capabilities/*|rust-toolchain.toml)
      kinds="$kinds rust" ;;
  esac
  case "$path" in
    docs/*.md|research/*.md|CONTRIBUTING.md) kinds="$kinds ts" ;;
  esac
  case "$path" in
    .claude/hooks/*.sh) kinds="$kinds ts hooks" ;;
  esac
  case "$path" in
    .claude/skills/*|.claude/rules/*|.github/workflows/*|CLAUDE.md|REVIEW.md|CONTEXT.md|THIRD-PARTY-NOTICES.md)
      kinds="$kinds ts" ;;
  esac
  case "$path" in
    scripts/*.sh) kinds="$kinds ts rust" ;;
  esac
  case "$path" in
    design-system/*) kinds="$kinds ds" ;;
  esac
  case "$path" in
    design-system/design_system/*|design-system/SKILL.md) kinds="$kinds ts" ;;
  esac
  case " $kinds " in
    *" ts "*) ;;
    *) kinds="$kinds ts" ;;
  esac

  printf '%s' "${kinds# }"
}

# `--abort`、`--quit`、`--skip`、`--edit-todo` のどれか1つだけを指定した、`rebase`、`merge`、`cherry-pick`、`am`、`revert` の、1つの呼び出しの場合に、0を返す。
gate_is_teardown() {
  gate_flatten "$1" \
    | grep -Eq '^[[:space:]]*git[[:space:]]+(rebase|merge|cherry-pick|am|revert)[[:space:]]+--(abort|quit|skip|edit-todo)[[:space:]]*$'
}

# `target` が `home` と同じリポジトリの作業ツリーの場合に、0を返す。別の worktree も、同じリポジトリである。
gate_in_project() {
  local target=$1 home=$2 target_dir home_dir
  [ -n "$target" ] || return 1
  target_dir=$(git -C "$target" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  home_dir=$(git -C "$home" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  [ -n "$target_dir" ] && [ "$target_dir" = "$home_dir" ]
}

# `git -C <フォルダ>` の1つの呼び出しで、フォルダが `home` と異なるリポジトリの場合に、0を返す。
gate_outside_target() {
  local command=$1 base=${2:-$PWD} home=${3:-$GATE_HOME} flat dir
  [ "$(gate_commit_count "$command")" -eq 1 ] || return 1
  flat=$(gate_flatten "$command" | awk -v all=1 "$GATE_STRIP_AWK")
  dir=$(printf '%s\n' "$flat" \
    | sed -nE "s/^[[:space:]]*git[[:space:]]+-C[[:space:]]*([A-Za-z0-9._/~+-]+)[[:space:]]+$(gate_commit_verb)([[:space:]][^;&|()<>\`\$]*)?$/\\1/p")
  [ -n "$dir" ] || return 1
  case "$dir" in
    '~') dir=$HOME ;;
    '~/'*) dir="$HOME/${dir#\~/}" ;;
    '~'*) return 1 ;;
    /*) ;;
    *) dir="$base/$dir" ;;
  esac
  [ -d "$dir" ] || return 1
  local target_common home_common
  target_common=$(git -C "$dir" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  home_common=$(git -C "$home" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  [ -n "$target_common" ] && [ "$target_common" != "$home_common" ]
}

# `--ff-only` が1個だけあり、他の語が、`-q` または `-v` と、ブランチまたはリモートの名前だけの、`git pull` または `git merge` の
# 場合に、0を返す。
# git は、矛盾するオプションが2つ以上ある場合に、後のオプションを使用する。`-m` は、次の語を値として読み取る。
gate_is_fast_forward() {
  printf '%s\n' "$1" | awk '
    $1 != "git" || ($2 != "pull" && $2 != "merge") { exit 1 }
    {
      ff = 0
      for (i = 3; i <= NF; i++) {
        if ($i == "--ff-only") { ff++; continue }
        if ($i ~ /^(-q|--quiet|-v|--verbose)$/) continue
        if ($i ~ /^[A-Za-z0-9_.\/@^~+-]+$/ && $i !~ /^-/) continue
        exit 1
      }
      exit (ff == 1 ? 0 : 1)
    }'
}

GATE_RENAMES_BRANCH='(^|[;&|(])[[:space:]]*git[[:space:]]+branch[[:space:]]+([^;&|]*[[:space:]])?(-[A-Za-z]*[mMcC][A-Za-z]*|--mo[a-z-]*|--co[a-z-]*)([[:space:]=]|$)'

# 現在のブランチが `main` の場合、またはブランチの名前を変更する呼び出しがある場合に、fast-forward だけの取り込みではない
# 呼び出しに、0を返す。
gate_commits_on_main() {
  local command=$1 dir=$2 flat
  flat=$(gate_strip_quotes "$command")
  [ "$(git -C "$dir" symbolic-ref --quiet --short HEAD 2>/dev/null)" = main ] \
    || printf '%s\n' "$flat" | grep -Eq "$GATE_RENAMES_BRANCH" \
    || return 1
  ! gate_is_fast_forward "$(gate_flatten "$command")"
}

GATE_HOME=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)

[ "${GATE_LIB_ONLY:-0}" = "1" ] && return 0

# Claude Code の PreToolUse のフックは、終了コード0で、`permissionDecision` が `deny` の JSON を出力すると、
# コマンドを拒否する。
deny() {
  jq -n --arg reason "$1" '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: $reason
    }
  }'
  exit 0
}

if ! command -v jq >/dev/null 2>&1; then
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"検証ゲート: jq が無いので判定できない。jq を入れること。"}}'
  exit 0
fi

payload=$(cat)

if [ -z "$payload" ]; then
  deny "検証ゲート: payload が空で、何を実行しようとしているのか読めなかった。
hook の渡し方が変わっていないか確認すること。"
fi

command=$(printf '%s' "$payload" | jq -er '.tool_input.command') || {
  deny "検証ゲート: payload に実行しようとしているコマンドが入っていない。
hook の渡し方が変わっていないか確認すること。"
}
cwd=$(printf '%s' "$payload" | jq -r '.cwd // ""')

GATE_BASE=${cwd:-$PWD}

if ! gate_matches_commit "$command"; then
  gate_mentions_commit "$command" || exit 0
  gate_unknown_spelling=1
fi

if [ "${gate_unknown_spelling:-0}" = "1" ]; then
  deny "検証ゲート: git commit の呼び出しを判別できなかった。

ディレクトリ指定の無い \`git commit\` 単体として、1行で実行すること。"
fi

if gate_outside_target "$command" "${cwd:-$PWD}"; then
  exit 0
fi

project_dir=$(gate_target_dir "$command" "${cwd:-$PWD}")
if [ -z "$project_dir" ]; then
  deny "検証ゲート: どのツリーへコミットするのか決められなかった。

別の呼び出しで対象のワークツリーへ移動してから、
ディレクトリ指定の無い \`git commit\` 単体として実行すること。
同じコマンドの中で cd / pushd / env / サブシェルを使わないこと。
1つのコマンドに commit を2つ以上並べないこと。
**手前に置けるのは読むだけの git だけ**（$(gate_read_only_verbs | tr '|' ' ')
と、それらへ展開する alias）。**\`--output=\` は付けないこと** ——
読むだけの動詞でも追跡ファイルを潰せる。
**リダイレクト（\`>\` / \`>>\` / \`2>\`）を同じコマンドに書かないこと** ——
コミットより先にファイルが切り詰められるので、検証したツリーと
コミットされるツリーが別物になる。出力が要るなら別の呼び出しにすること。
**置換（バッククォート / \`\$( )\` / \`<( )\` / \`>( )\` / \`=( )\`）も同じ** ——
メッセージに \`\$\` やバッククォートを入れたいなら、
ファイルへ書いて \`--file=\` で渡すこと。
判定はコマンドが走る前なので、手前で変えるとその前の状態を見ることになる。
それ以外は別の呼び出しに分けること。"
fi

if ! gate_in_project "$project_dir" "$GATE_HOME"; then
  exit 0
fi

cd "$project_dir" || deny "検証ゲート: 対象のツリーへ移動できなかった: $project_dir"

if ! gate_is_teardown "$command" && gate_commits_on_main "$command" "$project_dir"; then
  deny "検証ゲート: main の上ではコミットしない。

\`git switch -c <ブランチ名>\` でブランチを切ってから、もう一度コミットすること。
main へ取り込むのは \`git pull --ff-only\` か \`git merge --ff-only <先>\` だけ止めない。"
fi

needs_ts=0
needs_rust=0
needs_hooks=0
needs_ds=0
# `git status --porcelain` は、`-z` を指定しない場合に、空白と、ASCII ではない文字を含むパスを、引用符で囲む。
# `-z` では、名前の変更が、新しいパスと古いパスの2つのレコードになる。
while IFS= read -r -d '' record; do
  status=${record:0:2}
  paths=${record:3}

  case "$status" in
    R*|C*)
      IFS= read -r -d '' original || original=""
      [ -n "$original" ] && paths="$paths
$original"
      ;;
  esac

  while IFS= read -r path; do
    [ -n "$path" ] || continue
    for kind in $(gate_kinds_for_path "$path"); do
      case "$kind" in
        ts) needs_ts=1 ;;
        rust) needs_rust=1 ;;
        hooks) needs_hooks=1 ;;
        ds) needs_ds=1 ;;
      esac
    done
  done <<EOF
$paths
EOF
done < <(git status --porcelain -z --untracked-files=no)

if gate_is_teardown "$command"; then
  needs_ts=0
  needs_rust=0
  needs_hooks=0
  needs_ds=0
fi

if [ "$needs_ts" -eq 0 ] && [ "$needs_rust" -eq 0 ] && [ "$needs_hooks" -eq 0 ] && [ "$needs_ds" -eq 0 ]; then
  exit 0
fi

run_gate() {
  local label=$1 out
  if ! out=$("${@:2}" 2>&1); then
    deny "検証ゲート失敗: ${label}（${project_dir}）

$(printf '%s' "$out" | tail -40)

コミットは実行していない。上を直してから再度コミットすること。
検証を飛ばして「完了」と報告しないこと。"
  fi
}

[ "$needs_ts" -eq 1 ] && run_gate "npm run verify" npm run verify
[ "$needs_rust" -eq 1 ] && run_gate "npm run verify:rust" npm run verify:rust
[ "$needs_hooks" -eq 1 ] && run_gate "npm run test:hooks" npm run test:hooks
[ "$needs_ds" -eq 1 ] && run_gate "npm run verify:ds" npm run verify:ds

exit 0
