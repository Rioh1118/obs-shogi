#!/usr/bin/env bash

set -uo pipefail

cd "$(dirname "$0")/../.." || exit 1
GATE_LIB_ONLY=1 . .claude/hooks/verify-gate.sh

GATE_TEST_FAILLOG=$(mktemp)
export GATE_TEST_FAILLOG
gate_cleanup() {
  rm -f "$GATE_TEST_FAILLOG" "$GATE_TEST_RUNLOG"
  rm -rf "${gate_probe_template:-}"
}
trap gate_cleanup EXIT

count_failure() {
  printf 'x\n' >> "$GATE_TEST_FAILLOG"
}

GATE_TEST_MIN_RUNS=298
GATE_TEST_RUNLOG=$(mktemp)
export GATE_TEST_RUNLOG

count_run() {
  printf 'x\n' >> "$GATE_TEST_RUNLOG"
}

expect_match() {
  count_run
  local want=$1 command=$2
  local got=SKIP
  gate_matches_commit "$command" && got=CATCH
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s\n' "$want" "$got" "$command"
    count_failure
  fi
}

expect_match CATCH 'git commit -m x'
expect_match CATCH 'git commit'
expect_match CATCH 'cd /x && git commit -m x'
expect_match CATCH 'git -C /tmp/wt commit -m x'
expect_match CATCH 'git -C/tmp/wt commit -m x'
expect_match CATCH 'git --git-dir=/tmp/x/.git commit -m x'
expect_match CATCH 'git --git-dir /tmp/x/.git commit -m x'
expect_match CATCH 'git --work-tree /tmp/x --git-dir /tmp/x/.git commit -m x'
expect_match CATCH 'git --namespace foo commit'
expect_match CATCH 'git -c user.name=a commit'
expect_match CATCH 'git -c foo.bar commit -m x'

expect_match CATCH "git -c 'user.name=A B' commit -m x"
expect_match CATCH 'git -c "user.name=A B" commit -m x'
expect_match CATCH "git -C '/tmp/My Books/repo' commit -m x"
expect_match CATCH 'git -C "/tmp/My Books/repo" commit -m x'
expect_match CATCH "git --work-tree '/tmp/My Books/r' --git-dir '/tmp/My Books/r/.git' commit -m x"

expect_match CATCH "$(printf 'git \\\n  commit -m x')"
expect_match CATCH "$(printf 'git -C /tmp/other \\\n  commit -m x')"

expect_match CATCH '/usr/bin/git commit -m x'
expect_match CATCH "'git' commit -m x"
expect_match CATCH '\git commit -m x'

expect_match SKIP 'git -c user.name a commit'

expect_match CATCH 'git revert --no-edit HEAD'
expect_match CATCH 'git cherry-pick abc123'
expect_match CATCH 'git merge --no-ff feature'
expect_match CATCH 'git rebase --continue'
expect_match CATCH 'git rebase main'
expect_match CATCH 'git am /tmp/x.patch'
expect_match CATCH 'git pull'
expect_match CATCH 'git pull --rebase origin main'

expect_match CATCH 'git merge --abort'

expect_match SKIP 'git add -A'
expect_match SKIP 'git log --oneline'
expect_match SKIP 'npm run commit-helper'
expect_match SKIP 'echo commit'

expect_alias() {
  count_run
  local want=$1 command=$2 verbs=$3
  local got=SKIP
  ( GATE_EXTRA_VERBS=$verbs gate_matches_commit "$command" ) && got=CATCH
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s（alias=%s）\n' "$want" "$got" "$command" "$verbs"
    count_failure
  fi
}

expect_alias CATCH 'git ci -m x' 'ci'
expect_alias CATCH 'git cm -m x' 'ci|cm'
expect_alias SKIP 'git st' 'ci'
expect_alias SKIP 'git ci -m x' ''

expect_alias_resolution() {
  count_run
  local want=$1 config=$2
  local fixture got
  fixture=$(mktemp)
  printf '%s\n' "$config" > "$fixture"

  got=$(
    unset GATE_EXTRA_VERBS
    GATE_BASE=$(mktemp -d) \
    GIT_CONFIG_GLOBAL=$fixture GIT_CONFIG_SYSTEM=/dev/null GIT_CONFIG_NOSYSTEM=1 \
      bash -c 'GATE_LIB_ONLY=1 . .claude/hooks/verify-gate.sh; gate_alias_verbs'
  )
  rm -f "$fixture"

  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s\n' "${want:-（無し）}" "${got:-（無し）}" "$config"
    count_failure
  fi
}

expect_alias_resolution "ci" "[alias]
	ci = commit
	st = status"
expect_alias_resolution "ci|acp" "[alias]
	ci = commit
	acp = !f() { git ci -m \"\$1\"; }; f
	st = status"
expect_alias_resolution "" "[alias]
	st = status
	co = checkout"

expect_alias_resolution "acp" "[alias]
	acp = \"!f() { \\n git commit -m x \\n }; f\"
	st = status"

expect_base_alias() {
  count_run
  local want=$1 repo got
  repo=$(mktemp -d)
  (
    cd "$repo" || exit 1
    git init -q .
    git config --local alias.gatetestci commit
  ) >/dev/null 2>&1

  got=$(
    cd "$(mktemp -d)" || exit 1
    unset GATE_EXTRA_VERBS
    GIT_CONFIG_SYSTEM=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
    GATE_BASE=$repo \
      bash -c "GATE_LIB_ONLY=1 . '$gate_root/.claude/hooks/verify-gate.sh'
               gate_matches_commit 'git gatetestci -m x' && echo CATCH || echo SKIP"
  )
  rm -rf "$repo"

  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : 起点の repo にしか無い commit alias\n' "$want" "$got"
    count_failure
  fi
}

gate_root=$(git rev-parse --show-toplevel)
export GATE_BASE
expect_base_alias CATCH

expect_mentions() {
  count_run
  local want=$1 command=$2
  local got=SKIP
  gate_mentions_commit "$command" && got=CATCH
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s\n' "$want" "$got" "$command"
    count_failure
  fi
}

expect_mentions CATCH '$(which git) commit -m x'
expect_mentions CATCH 'x=git; $x commit -m y'
expect_mentions SKIP 'npm run commit-helper'
expect_mentions CATCH "gi''t commit -m y"
expect_mentions CATCH 'g\it commit -m y'
expect_mentions CATCH '"git" commit -m y'
expect_mentions SKIP 'git log --oneline'
expect_mentions SKIP 'echo commit'

expect_mentions SKIP "gh api 'repos/o/r/git/trees/abc?recursive=1' --jq '.tree[].path'; gh api repos/o/r/commits/HEAD --jq '.commit.committer.date'"
expect_mentions SKIP 'c=$(gh api repos/o/r/git/tags/abc --jq .object.sha); echo "commit: $c"'
expect_mentions SKIP 'git log -1; curl -sL https://github.com/o/r/pull/12'
expect_mentions SKIP 'git config merge.conflictStyle'
expect_mentions SKIP "git config --get-regexp '^(gpg|commit\\.gpgsign)'"
expect_mentions CATCH 'git commit;echo x'
expect_mentions CATCH 'git commit|cat'
expect_mentions CATCH '/opt/git/bin/git commit;echo x'
expect_mentions SKIP 'v=xcommit; git ${v#x} -m y'
expect_mentions SKIP 'v=.commit; git ${v#.} -m y'
expect_mentions SKIP 'IFS=/; x=git/commit; $x -m y'

expect_mentions CATCH 'gh pr create --title "fix: git commit を直す"'
expect_mentions CATCH 'grep -rn "git commit" docs/'
expect_match SKIP 'gh pr create --title "fix: git commit を直す"' 

expect_dir() {
  count_run
  local want=$1 command=$2 base=$3
  local got
  got=$(gate_target_dir "$command" "$base")
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s\n' "${want:-（空）}" "${got:-（空）}" "$command"
    count_failure
  fi
}

here=$(git rev-parse --show-toplevel)
other=$(git worktree list --porcelain | awk '/^worktree /{print $2}' | grep -v "^$here$" | head -1)

expect_dir "$here" 'git commit -m x' "$here"
expect_dir "$here" 'git commit -m "fix: 直した"' "$here"
expect_dir "$here" '/usr/bin/git commit -m x' "$here"
expect_dir "$here" "'git' commit -m x" "$here"
expect_dir "$here" 'git commit -m "fix: git commit の検出を直す"' "$here"
expect_dir "$here" "git commit -m 'docs: git rebase の話'" "$here"
expect_dir "$here" "git commit -m 'fix: 値段は \$5 だが git commit の話'" "$here"
expect_dir "${other:-$here}" 'git commit -m x' "${other:-$here}"

target=${other:-/tmp}
expect_dir "" "git -C $target commit -m x" "$here"
expect_dir "" "git --work-tree $target --git-dir $target/.git commit -m x" "$here"
expect_dir "" 'git --git-dir=/tmp/x/.git commit -m x' "$here"
expect_dir "" "cd $target && git commit -m x" "$here"
expect_dir "" "cd '$target' && git commit -m x" "$here"
expect_dir "" "cd $target; git commit -m x" "$here"

expect_dir "" "git rm src/app/App.tsx && git commit -m x" "$here"
expect_dir "" "git add -A && git commit -m x" "$here"
expect_dir "" "git mv a.rs b.rs && git commit -m x" "$here"
expect_dir "" "git stash pop && git commit -am x" "$here"
expect_dir "" "git checkout main -- src && git commit -am x" "$here"
expect_dir "" "git restore --source=main -- src/foo.ts && git commit -am x" "$here"
expect_dir "" "git reset --hard && git commit -m x" "$here"

expect_dir "" 'git status `git rm -f src/app/App.tsx` && git commit -m x' "$here"
expect_dir "" 'git log -1 `git checkout main -- src` && git commit -am x' "$here"

expect_dir "" 'git commit -m x `git rm -f src/app/App.tsx`' "$here"
expect_dir "" 'git commit -am x $(git rm -f src/app/App.tsx)' "$here"
expect_dir "" 'git commit -am "$(git rm -f src/app/App.tsx)x"' "$here"
expect_dir "" 'git commit -m x --author="$(git stash)a"' "$here"
expect_dir "" 'git commit -am x `git stash pop`' "$here"
expect_dir "" 'git commit -am x $(git diff --output=src/app/App.tsx)' "$here"

expect_dir "" 'git commit -am x > src/app/App.tsx' "$here"
expect_dir "" 'git commit -am x >src/app/App.tsx' "$here"
expect_dir "" 'git commit -am x 2>src/app/App.tsx' "$here"
expect_dir "" 'git commit -F =(git rm -f src/app/App.tsx)' "$here"

expect_dir "" 'git commit -m "don'"'"'t" > src/app/App.tsx "won'"'"'t"' "$here"
expect_dir "" 'git commit -am "don'"'"'t" >src/app/App.tsx --author="won'"'"'t"' "$here"

expect_dir "" 'git -c user.name=x>src/app/App.tsx commit -m y' "$here"
expect_dir "" 'git -q>src/app/App.tsx commit -m y' "$here"

expect_dir "" 'git commit -m '"'"'a "b'"'"' > src/app/App.tsx -m '"'"'c" d'"'"'' "$here"
expect_dir "" 'git commit -m"a '"'"'b" > src/app/App.tsx -m"c'"'"' d"' "$here"
expect_dir "" 'git commit -m"a '"'"'b" && cd /tmp && git commit -m"c'"'"' d"' "$here"
expect_dir "" 'git commit -m"a '"'"'b" `git rm -f src/app/App.tsx` -m"c'"'"' d"' "$here"

expect_dir "$here" 'git commit -m "a b" "src/dir (x)/f.ts"' "$here"
expect_dir "$here" "git commit -m 'fix:\$5'" "$here"

expect_dir "$here" 'git commit --file=/tmp/msg.txt' "$here"
expect_dir "$here" 'git commit --amend --no-edit' "$here"
expect_dir "$here" "git commit -m 'fix(#375):括弧を含む'" "$here"
expect_dir "$here" "git commit -m 'fix: \`x\` を直す'" "$here"

expect_dir "$here" "git status && git commit -m x" "$here"
expect_dir "$here" "git diff --cached && git commit -m x" "$here"
expect_dir "$here" "git log --oneline -1 && git commit -m x" "$here"

expect_dir "" "git diff --output=src/app/App.tsx && git commit -am x" "$here"
expect_dir "" "git log --output=x.ts -1 && git commit -am x" "$here"

(
  cd "$(mktemp -d)" || exit 1
  cfg=$(mktemp)
  printf '[alias]\n\tgatetestd = diff --output=src/app/App.tsx\n\tgatetestcfg = config -f rust-toolchain.toml\n\tgatetestst = status\n' > "$cfg"
  export GIT_CONFIG_GLOBAL=$cfg
  export GIT_CONFIG_SYSTEM=/dev/null
  export GIT_CONFIG_NOSYSTEM=1
  unset GATE_EXTRA_READ_ONLY
  expect_dir "" "git gatetestd && git commit -am x" "$here"
  expect_dir "" "git gatetestcfg a.b c && git commit -am x" "$here"
  expect_dir "$here" "git gatetestst && git commit -m x" "$here"
  rm -f "$cfg"
)

(
  export GATE_EXTRA_READ_ONLY='st|lg'
  expect_dir "$here" "git st && git commit -m x" "$here"
  expect_dir "$here" "git lg && git commit -m x" "$here"
  expect_dir "" "git unstage && git commit -m x" "$here"
)
expect_dir "" "cd $target&&git commit -m x" "$here"
expect_dir "" "(cd $target && git commit -m x)" "$here"
expect_dir "" "pushd $target && git commit -m x" "$here"
expect_dir "" "builtin cd $target && git commit -m x" "$here"
expect_dir "" "env -C $target git commit -m x" "$here"
expect_dir "" "env --chdir=$target git commit -m x" "$here"
expect_dir "" "sh -c 'cd $target && git commit -m x'" "$here"
expect_dir "" 'cd $TARGET && git commit -m x' "$here"
expect_dir "" 'cd ~/obs-shogi && git commit -m x' "$here"
expect_dir "" 'cd $(dirname /tmp/x) && git commit -m x' "$here"
expect_dir "" 'git commit -m a && git commit -m b' "$here"
expect_dir "" 'git commit -m "$(cd /tmp && git commit -m x)"' "$here"
expect_dir "" 'git commit -m "don'"'"'t" && cd /tmp && git commit -m "won'"'"'t"' "$here"
expect_dir "" "GIT_DIR=$target/.git GIT_WORK_TREE=$target git commit -m x" "$here"
expect_dir "" "GIT_INDEX_FILE=/tmp/i git commit -m x" "$here"
expect_dir "" 'nohup git commit -m x' "$here"
expect_dir "" 'ssh host git commit -m x' "$here"
expect_dir "" 'npm run build && git commit -m x' "$here"
expect_dir "" 'git commit -m x' /nonexistent/not-a-repo

expect_kinds() {
  count_run
  local want=$1 path=$2
  local got
  got=$(gate_kinds_for_path "$path")
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s\n' "${want:-（無し）}" "${got:-（無し）}" "$path"
    count_failure
  fi
}

expect_kinds "ts" "src/app/App.tsx"
expect_kinds "ts" "src/shared/ui/Button.ts"
expect_kinds "ts" "src/index.scss"
expect_kinds "ts" "package.json"
expect_kinds "ts rust" "src-tauri/src/book/commands.rs"
expect_kinds "ts rust" "src-tauri/tests/source_checks/root_guard.rs"
expect_kinds "rust ts" "src-tauri/Cargo.toml"
expect_kinds "ts" "index.html"
expect_kinds "ts rust" "src-tauri/tauri.conf.json"
expect_kinds "ts rust" "src-tauri/capabilities/default.json"
expect_kinds "ts rust" "src-tauri/capabilities/desktop.toml"
expect_kinds "rust ts" "rust-toolchain.toml"
expect_kinds "ts hooks" ".claude/hooks/verify-gate.sh"
expect_kinds "ts rust" "scripts/check-deadcode.sh"
expect_kinds "ts rust" "scripts/check-rustdoc-warnings.sh"
expect_kinds "ts" "README.md"
expect_kinds "ts" "CLAUDE.md"
expect_kinds "ts" "REVIEW.md"
expect_kinds "ts" "CONTEXT.md"
expect_kinds "ts" ".claude/skills/tidy-code/SKILL.md"
expect_kinds "ts" ".claude/skills/obs-shogi-design-system"
expect_kinds "ts" ".claude/rules/agents.md"
expect_kinds "ts" ".claude/knowledge/correction-log.md"
expect_kinds "ts" "CONTRIBUTING.md"
expect_kinds "ts" "docs/rules/commits.md"
expect_kinds "ts" "docs/spec/screens/board.md"
expect_kinds "ts" "docs/IDEAS.md"
expect_kinds "ts" "research/shogihome/01-app-state.md"
expect_kinds "ts" "docs/state-transitions/yaneuraou-db-parse.md"
expect_kinds "ts" ".claude/reviews/2026-08-30-book-foundation-r1.md"
expect_kinds "ts" "knip.json"
expect_kinds "ts" "scripts/license-texts/MIT.txt"
expect_kinds "ds ts" "design-system/design_system/tokens/semantic.tokens.json"
expect_kinds "ds ts" "design-system/design_system/principles.md"
expect_kinds "ds ts" "design-system/package.json"
expect_kinds "ds ts" "design-system/design_system/content/glossary.md"
expect_kinds "ds ts" "design-system/SKILL.md"
expect_kinds "ds ts" "design-system/explorations/2026-11-08-a/README.md"
expect_kinds "ts ds" "design-system/dist/scss/_tokens.scss"
expect_kinds "ds ts" "design-system/dist/css/tokens.css"
expect_kinds "ts" "src/dir with space/a.ts"

expect_teardown() {
  count_run
  local want=$1 command=$2
  local got=NO
  gate_is_teardown "$command" && got=YES
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s\n' "$want" "$got" "$command"
    count_failure
  fi
}

expect_teardown YES 'git rebase --abort'
expect_teardown YES 'git rebase --quit'
expect_teardown YES 'git rebase --skip'
expect_teardown YES 'git rebase --edit-todo'
expect_teardown YES 'git merge --abort'
expect_teardown YES 'git cherry-pick --abort'
expect_teardown YES 'git am --abort'
expect_teardown YES 'git revert --quit'
expect_teardown YES '  git   merge   --abort  '

expect_teardown NO 'git rebase --continue'
expect_teardown NO 'git cherry-pick --continue'

expect_teardown NO 'git rebase --abort && git commit -m x'
expect_teardown NO 'git commit -m x && git rebase --abort'
expect_teardown NO 'git commit --amend'

expect_teardown NO 'git -C /tmp/other rebase --abort'

expect_project() {
  count_run
  local want=$1 target=$2
  local got=OUT
  gate_in_project "$target" "$GATE_HOME" && got=IN
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s\n' "$want" "$got" "$target"
    count_failure
  fi
}

expect_project IN "$GATE_HOME"
expect_project IN "$(git -C "$GATE_HOME" rev-parse --path-format=absolute --git-common-dir | sed 's|/\.git$||')"

gate_other_repo=$(mktemp -d)
git -C "$gate_other_repo" init -q
expect_project OUT "$gate_other_repo"
rm -rf "$gate_other_repo"

expect_project OUT "$(mktemp -d)"
expect_project OUT ""

expect_read_by_vitest() {
  count_run
  local root=$1 path
  while IFS= read -r path; do
    case " $(gate_kinds_for_path "$path") " in
      *" ts "*) ;;
      *)
        printf 'FAIL  vitest が読むのに ts に当たらない: %s\n' "$path"
        count_failure
        ;;
    esac
  done < <(git ls-files -- "$root" | grep -E '\.(md|sh|yml|json|toml|mjs|html)$|^[^.]*$' | grep -vE '^docs/proposals/')
}

gate_vitest_roots=$(grep -rhoE '(join\(REPO_ROOT, |(walk|markdownUnder|repoFile)\()("[^"]+"(, )?)+' src/__tests__ \
  | sed -E 's/^(join\(REPO_ROOT, |[a-zA-Z]+\()//; s/", "/\//g; s/"//g; s/, $//' \
  | grep -vE '^(src|src-tauri|design-system)(/|$)' | sort -u)
gate_vitest_root_count=0
for gate_vitest_root in $gate_vitest_roots; do
  expect_read_by_vitest "$gate_vitest_root"
  gate_vitest_root_count=$((gate_vitest_root_count + 1))
done
count_run
if [ "$gate_vitest_root_count" -lt 6 ]; then
  printf 'FAIL  vitest が読む場所を %d 件しか拾えていない（下限 6）\n' "$gate_vitest_root_count"
  count_failure
fi

expect_outside() {
  count_run
  local want=$1 command=$2
  local got=STOP
  gate_outside_target "$command" "$here" && got=PASS
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s\n' "$want" "$got" "$command"
    count_failure
  fi
}

gate_outside_repo=$(mktemp -d)
git -C "$gate_outside_repo" init -q -b main
expect_outside PASS "git -C $gate_outside_repo commit -m x"
expect_outside PASS "git -C $gate_outside_repo commit -m \"fix: 空白を含む\""
expect_outside STOP "git -C $here commit -m x"
expect_outside STOP "git -C $here/src commit -m x"
expect_outside STOP "git -C ${other:-$here} commit -m x"
expect_outside STOP "git -C /nonexistent/not-a-repo commit -m x"
expect_outside STOP "git -C $gate_outside_repo -C $here commit -m x"
expect_outside STOP "git -C $gate_outside_repo commit -m x; git commit -m y"
expect_outside STOP "git -C $gate_outside_repo commit -m x && rm -f a"
expect_outside STOP "git -C $gate_outside_repo commit -m x > a"
expect_outside STOP "git -C $gate_outside_repo commit -m \"\$(id)\""
expect_outside STOP "cd $here && git -C $gate_outside_repo commit -m x"
expect_outside STOP "GIT_DIR=$here/.git git -C $gate_outside_repo commit -m x"
expect_outside STOP "git -C '$gate_outside_repo' commit -m x"

expect_on_main() {
  count_run
  local want=$1 command=$2 dir=$3
  local got=PASS
  gate_commits_on_main "$command" "$dir" && got=STOP
  if [ "$got" != "$want" ]; then
    printf 'FAIL  期待 %s / 実際 %s : %s（%s）\n' "$want" "$got" "$command" "$(git -C "$dir" branch --show-current)"
    count_failure
  fi
}

git -C "$gate_outside_repo" commit -q --allow-empty -m init
expect_on_main STOP 'git commit -m x' "$gate_outside_repo"
expect_on_main STOP 'git revert HEAD' "$gate_outside_repo"
expect_on_main STOP 'git cherry-pick abc' "$gate_outside_repo"
expect_on_main PASS 'git pull --ff-only' "$gate_outside_repo"
expect_on_main PASS 'git merge --ff-only origin/main' "$gate_outside_repo"
expect_on_main PASS 'git merge -q --ff-only origin/main' "$gate_outside_repo"
expect_on_main STOP 'git rebase origin/main' "$gate_outside_repo"
expect_on_main STOP 'git rebase -i HEAD~1' "$gate_outside_repo"
expect_on_main STOP 'git rebase --exec "git commit --amend --allow-empty -m y" HEAD~1' "$gate_outside_repo"
expect_on_main STOP 'git merge --no-ff -m x topic' "$gate_outside_repo"
expect_on_main STOP 'git merge -m "--ff-only" topic' "$gate_outside_repo"
expect_on_main STOP 'git pull --no-rebase origin topic' "$gate_outside_repo"
expect_on_main STOP 'git pull --rebase --ff-only' "$gate_outside_repo"
expect_on_main STOP 'git pull --ff-only && git commit -m x' "$gate_outside_repo"
expect_on_main STOP 'git merge --ff-only --no-ff -m x topic' "$gate_outside_repo"
expect_on_main STOP 'git merge -m --ff-only topic' "$gate_outside_repo"
expect_on_main STOP 'git merge --ff-only --ff topic' "$gate_outside_repo"
expect_on_main STOP 'git pull --ff-only --no-ff . topic' "$gate_outside_repo"
expect_on_main STOP 'git pull --ff-only --ff-only' "$gate_outside_repo"
expect_on_main PASS 'git pull -q --ff-only origin main' "$gate_outside_repo"
git -C "$gate_outside_repo" switch -q -c topic
expect_on_main PASS 'git commit -m x' "$gate_outside_repo"
expect_on_main STOP 'git branch -M main && git commit -m x' "$gate_outside_repo"
expect_on_main STOP 'git branch -q -m main; git commit -m x' "$gate_outside_repo"
expect_on_main STOP 'git branch -fm main && git commit -m x' "$gate_outside_repo"
expect_on_main STOP 'git branch -mf main && git commit -m x' "$gate_outside_repo"
expect_on_main STOP 'git branch --move main && git commit -m x' "$gate_outside_repo"
expect_on_main PASS 'git branch --list && git commit -m x' "$gate_outside_repo"
git -C "$gate_outside_repo" switch -q --detach
expect_on_main PASS 'git commit -m x' "$gate_outside_repo"
rm -rf "$gate_outside_repo"

gate_write_spellings=(
  ""
  "-f rust-toolchain.toml a.b c"
  "rust-toolchain.toml"
  "-f rust-toolchain.toml"
  "-- rust-toolchain.toml"
  "-- tracked.txt"
  "--hard"
  "-A"
  "-m x"
  "-fd ."
  "push"
  "pop"
  "HEAD"
  "main"
  "-f gatetestother"
  "tracked.txt moved.txt"
  "gatetest.patch"
)

gate_probe_template=$(mktemp -d)
(
  cd "$gate_probe_template" || exit 1
  git init -q .
  git config user.email a@b
  git config user.name c
  printf '[toolchain]\nchannel = "stable"\n' > rust-toolchain.toml
  printf 'tracked\n' > tracked.txt
  printf 'clean\n' > clean.txt
  git add -A
  git commit -qm init

  git checkout -q -b gatetestother
  printf 'other\n' > clean.txt
  git commit -qam other
  git checkout -q -

  printf 'patched\n' > clean.txt
  git diff -- clean.txt > gatetest.patch
  git checkout -q -- clean.txt

  printf 'unstaged\n' >> tracked.txt
  printf 'staged\n' > staged.txt
  git add staged.txt
  printf 'untracked\n' > untracked.txt
) >/dev/null 2>&1

probe_is_readonly() {
  local verb=$1 spelling
  local repo before after head_before rc=0
  repo=$(mktemp -d)
  rm -rf "$repo"
  cp -R "$gate_probe_template" "$repo"
  head_before=$(git -C "$repo" rev-parse HEAD)

  for spelling in "${gate_write_spellings[@]}"; do
    before=$(git -C "$repo" status --porcelain)

    # `git apply` は、引数がない場合に、標準入力を読み取る。
    # `spelling` の1つの要素は、空白で区切った複数の引数を含む。
    # shellcheck disable=SC2086
    git -C "$repo" "$verb" $spelling >/dev/null 2>&1 </dev/null

    after=$(git -C "$repo" status --porcelain)

    if [ "$before" != "$after" ]; then
      rc=1
      break
    fi
  done

  [ "$(git -C "$repo" rev-parse HEAD)" = "$head_before" ] || rc=1

  rm -rf "$repo"
  return "$rc"
}

expect_readonly() {
  count_run
  local verb=$1
  probe_is_readonly "$verb" && return 0
  printf 'FAIL  読むだけではない動詞が許可リストに入っている: %s\n' "$verb"
  count_failure
}

gate_writers=(add rm mv checkout switch restore reset commit config stash clean apply)
for gate_writer in "${gate_writers[@]}"; do
  count_run
  if probe_is_readonly "$gate_writer"; then
    printf 'FAIL  書き込む動詞を「読むだけ」と判定している: %s\n' "$gate_writer"
    count_failure
  fi
done

# `for` に、サブコマンドの一覧を、1語ずつに分割して渡す。
# shellcheck disable=SC2086
for gate_verb in ${GATE_READ_ONLY_VERBS_BASE//|/ }; do
  expect_readonly "$gate_verb"
done

gate_entry() {
  local env_spec=$1 payload=$2
  printf '%s' "$payload" \
    | env "$env_spec" /bin/bash "$(dirname "$0")/verify-gate.sh" 2>/dev/null \
    | tr -d ' \n' | grep -o '"permissionDecision":"[a-z]*"' | head -1
}

expect_entry() {
  count_run
  local want=$1 label=$2 got=$3
  if [ "$want" = "$got" ]; then
    return 0
  fi
  printf 'FAIL  期待 %s / 実際 %s : %s\n' "${want:-（空）}" "${got:-（空）}" "$label"
  count_failure
}

expect_entry '"permissionDecision":"deny"' 'payload が空' \
  "$(gate_entry 'GATE_UNUSED=1' '')"

gate_entry_repo=$(mktemp -d)
git -C "$gate_entry_repo" init -q
gate_payload() {
  jq -nc --arg command "$1" --arg cwd "$here" '{tool_input: {command: $command}, cwd: $cwd}'
}
expect_entry '' '外のリポジトリへの -C' \
  "$(gate_entry 'GATE_UNUSED=1' "$(gate_payload "git -C $gate_entry_repo commit -m x")")"
expect_entry '"permissionDecision":"deny"' 'このプロジェクトへの -C' \
  "$(gate_entry 'GATE_UNUSED=1' "$(gate_payload "git -C $here commit -m x")")"
rm -rf "$gate_entry_repo"

gate_main_repo=$(mktemp -d)
mkdir -p "$gate_main_repo/.claude/hooks"
cp "$(dirname "$0")/verify-gate.sh" "$gate_main_repo/.claude/hooks/"
git -C "$gate_main_repo" init -q -b main
git -C "$gate_main_repo" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m init
gate_main_entry() {
  jq -nc --arg command "$1" --arg cwd "$gate_main_repo" '{tool_input: {command: $command}, cwd: $cwd}' \
    | env GATE_UNUSED=1 /bin/bash "$gate_main_repo/.claude/hooks/verify-gate.sh" 2>/dev/null \
    | tr -d ' \n' | grep -o '"permissionDecision":"[a-z]*"' | head -1
}
expect_entry '"permissionDecision":"deny"' 'main の上の commit' "$(gate_main_entry 'git commit -m x')"
expect_entry '' 'main の上の pull' "$(gate_main_entry 'git pull --ff-only')"
expect_entry '"permissionDecision":"deny"' 'main の上の merge' "$(gate_main_entry 'git merge --no-ff -m x topic')"
expect_entry '' 'main の上の cherry-pick --abort' "$(gate_main_entry 'git cherry-pick --abort')"
git -C "$gate_main_repo" switch -q -c topic
expect_entry '' 'ブランチの上の commit' "$(gate_main_entry 'git commit -m x')"
rm -rf "$gate_main_repo"

expect_entry '"permissionDecision":"deny"' 'jq が無い' \
  "$(gate_entry 'PATH=' '{"tool_input":{"command":"x"}}')"

expect_entry '"permissionDecision":"deny"' 'command 欄が無い' \
  "$(gate_entry 'GATE_UNUSED=1' '{"tool_input":{"cmd":"x"}}')"

for gate_fn in $(compgen -A function 'expect_'); do
  count_run
  declare -f "$gate_fn" | grep -q 'count_run' && continue
  printf 'FAIL  count_run を呼ばない assertion がある: %s\n' "$gate_fn"
  count_failure
done

before=$(wc -l < "$GATE_TEST_FAILLOG" | tr -d ' ')
( count_failure )
after=$(wc -l < "$GATE_TEST_FAILLOG" | tr -d ' ')
if [ "$after" -eq "$((before + 1))" ]; then
  : > "$GATE_TEST_FAILLOG"
  [ "$before" -gt 0 ] && for _ in $(seq "$before"); do count_failure; done
else
  printf 'FAIL  失敗の数え方が壊れている（サブシェルからの1件が集計に届かない）\n'
  exit 1
fi

runs=$(wc -l < "$GATE_TEST_RUNLOG" | tr -d ' ')
if [ "$runs" -lt "$GATE_TEST_MIN_RUNS" ]; then
  printf 'verify-gate: assertion が %d 本しか走っていない（下限 %d）\n' \
    "$runs" "$GATE_TEST_MIN_RUNS"
  printf '本数が減ったなら GATE_TEST_MIN_RUNS を実測へ下げること。\n'
  printf '**減らした覚えが無いなら、fixture のサブシェルが早く抜けている。**\n'
  exit 1
fi

failures=$(wc -l < "$GATE_TEST_FAILLOG" | tr -d ' ')
if [ "$failures" -eq 0 ]; then
  printf 'verify-gate: 全て期待どおり（assertion %d 本）\n' "$runs"
  exit 0
fi

printf 'verify-gate: %d件が期待と違う\n' "$failures"
exit 1
