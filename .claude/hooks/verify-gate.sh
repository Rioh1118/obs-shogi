#!/usr/bin/env bash
# PreToolUse(Bash) ゲート: 検証を通していない `git commit` を止める。
#
# 変更ファイルの種類だけを見て、必要な verify を選んで走らせる。
# どの種類がどれを呼ぶかは `gate_kinds_for_path` が唯一の出典（ここに写さない。
# 2箇所に書くと必ず片方が腐る）。追跡ファイルの変更が1つも見えなければ素通しする
# （畳む操作の免除を含む判定の全体は `docs/state-transitions/verify-gate-decision.md`）。
#
# 落ちたら permissionDecision: deny を返してコミット自体を止める。
# 逃げ道は用意しない。逃げ道を用意した時点でゲートではなくなる。
#
# 判定に関わる関数は `verify-gate.test.sh` が表で固定している。どの関数に表が
# あるかは、そちらの `expect_*` の定義を見ること。ここを触ったら走らせること
# （`.claude/hooks/*.sh` を変更したコミットでは、このゲート自身が走らせる）。

set -uo pipefail

# コマンド文字列を1行に畳む。
#
# 判定は grep（行単位）なので、`git \` + 改行 + `commit` のように行を跨ぐ綴りは
# 畳まないとパターンが成立せず、最後の catch-allに落ちて deny になる。素通しはしないが、
# 複数行で打っただけのコミットが止まる。
gate_flatten() {
  printf '%s' "$1" | sed -E 's/\\$//' | tr '\n' ' '
}

# 引用の中身を空にする。
#
# コミットメッセージにゲートの説明を書いただけで「呼び出しが2つある」と数えると、
# ゲートの話を書いたコミットほど止まる。
#
# **正規表現で引用を対にしない。** 正規表現は「いま引用の中か」を持てないので、
# 別種の引用の中にある引用符を開始と読む。`-m 'a "b' > X -m 'c" d'` では
# `"b' > X -m 'c"` が二重引用の中身と読まれ、**間のリダイレクトごと消える** ——
# そのあと手前も後ろも内側も見ている検査のどれにも当たらない。
# 錨づけ（トークンの先頭に限る）でも閉じない。空白の直後に来る引用符は、
# それが別種の引用の内側にあっても錨に当たる。
#
# だから状態を持って1文字ずつ歩く。
#
# 潰す条件:
#   - 単一引用符の中では**何も走らない**ので、常に潰してよい
#   - 二重引用符の中は変数展開もコマンド置換も走るので、`$` と backtick を
#     含むものは潰さない（下流に落とさせる）
#   - `all` が空なら、中に空白を含むものだけ潰す。`'git' commit` のように
#     語ひとつを引用しただけの綴りは呼び出しの一部なので残す
#   - 閉じていない引用はそのまま残す。下流の検査が拒否する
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

gate_strip_quotes() {
  gate_flatten "$1" | awk -v all="" "$GATE_STRIP_AWK"
}

# コミットを作る git 呼び出しに当たる部分を切り出す。無ければ空を返す。
#
# 複合コマンドの中の呼び出しも拾う。オプションの値は引用符とエスケープを含めて
# 飲む。`git -c 'user.name=A B' commit` のように値に空白が入る綴りを切り出せないと、
# 最後の catch-all（gate_mentions_commit）に落ちて deny になる。素通しはしないが、
# 打てないコマンドが増えるので飲めるようにしておく。
#
# `git` の直前には、パス修飾や引用（`/usr/bin/git` / `'git'` / `\git`）が付きうる。
# **リダイレクトの記号は飲まない。** 飲むと `git -c a.b=c>path commit` の
# `>path` が呼び出しの内側に入り、手前も後ろも見ている検査の**どれにも当たらない**。
GATE_OPT_VALUE="('[^']*'|\"[^\"]*\"|(\\\\.|[^[:space:]<>])+)"
GATE_GIT_OPT="(--?(C|c|git-dir|work-tree|namespace|super-prefix)([[:space:]]+|=)$GATE_OPT_VALUE|-[^[:space:]<>]+)"
GATE_GIT_WORD="['\"\\\\]*[^[:space:];&|()]*git['\"]?"

# ツリーを変えない git の動詞。**手前に置いてよいのはこれだけ。**
#
# 増やすときは「その呼び出しの後で `git status` の結果が変わらないか」で決める。
# **眺めて決めない** —— `verify-gate.test.sh` の `expect_readonly` が、
# 使い捨ての repo で1つずつ実際に当ててテストする。
# `config` はここに入らない: `git config -f <追跡ファイル>` は
# `rust-toolchain.toml` のように git config として解釈できるファイルを書き換える。
GATE_READ_ONLY_VERBS_BASE='status|diff|log|show|rev-parse|branch|fetch|remote|describe'

# alias を引くリポジトリ。**hook 自身の cwd ではない。**
#
# `git config` は local を混ぜて列挙するので、どこで引くかで答えが変わる。
# hook が走る場所とコマンドが走る場所は一致しないことがあり、
# 引く場所を間違えると repo-local の commit alias（`git ci`）が見えない ——
# S1 で切り出せず、`gate_mentions_commit` は基本の動詞しか知らないので、
# **deny も検証もされないまま通る。**
#
# 入口が payload の `cwd` を入れる。テストからも差し込める。
gate_config_at() {
  git -C "${GATE_BASE:-.}" config "$@"
}

# 上に加えて、**それらへ展開する alias**。
#
# `st = status` のような短縮は普通に置かれるので、名前だけで見ると
# 読むだけの呼び出しが止まる。**止めても利用者にできることは
# 「2回に分ける」だけ**で、ツリーは1バイトも変わらないのに手数だけ増える。
# `GATE_EXTRA_READ_ONLY` で差し込めるようにしてある（テストから固定するため）。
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

  # 展開先の先頭の語が読むだけの動詞で、**かつ展開先に書き込む綴りが無い**なら、
  # その alias 名も手前に置ける。
  #
  # **展開先まで見る。** 先頭の語だけで許すと、`d = diff --output=x` のような
  # alias が `git d && ...` の形で丸ごと抜ける —— 打った文字列に `--output` が
  # 1文字も出ないので、下の `case` の弾きにも当たらない。
  names=$(printf '%s\n' "$config" \
    | sed -n "s/^alias\.\([^ ]*\) *\([^ !].*\)$/\1 \2/p" \
    | awk -v ro="$GATE_READ_ONLY_VERBS_BASE" '
        BEGIN { n = split(ro, a, "|"); for (i = 1; i <= n; i++) ok[a[i]] = 1 }
        !ok[$2] { next }
        /--output|(^| )-f( |$)|--file|--edit|--unset|--add|--replace-all/ { next }
        { printf "|%s", $1 }')

  printf '%s%s' "$GATE_READ_ONLY_VERBS_BASE" "$names"
}

# コミットを作りうる git サブコマンド。
#
# `commit` は、手元の index と作業ツリーがそのままコミットされるので、下の
# 検証（`npm run verify` / `verify:rust`）が掛かる。それ以外
# （`revert` / `cherry-pick` / `merge` / `rebase` / `am` / `pull`）が作るツリーは
# コマンドの前には存在しないので検証できない。**宛先の判定（`-C` 付き /
# 呼び出しが複数）へ載せて deny の対象にするために語彙へ入れている。**
GATE_COMMIT_VERB_BASE='commit|revert|cherry-pick|merge|rebase|am|pull'

# alias で付けられた別名。`git ci` のように、綴りは利用者の設定で無限に増える。
#
# 語彙を人が書き足す形では次の alias に必ず置いていかれるので、git 自身に
# 引かせる。展開先にコミット動詞を「含む」もので拾うのは、`!f() { git commit … }`
# のような shell alias も取るため（過検出の側に倒す）。
#
# 展開先が別の alias（`acp = !… git ci …`）のこともあるので、増えなくなるまで
# 繰り返す。1周で止めると、合成した alias がそのまま素通しになる。
# テストから固定できるように `GATE_EXTRA_VERBS` で差し込めるようにしてある
# （設定されていれば空でもそれを使う。空は「alias 無し」の意味）。
gate_alias_verbs() {
  if [ -n "${GATE_EXTRA_VERBS+set}" ]; then
    printf '%s' "$GATE_EXTRA_VERBS"
    return 0
  fi

  local config known="$GATE_COMMIT_VERB_BASE" found="" added=1

  # -z で読む。`git config --get-regexp` は値に含まれる改行をそのまま出すので、
  # 素で読むと2行目以降が `alias.` で始まらず、名前を切り出せない。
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

# 判定に使う語彙。呼び出しは全てコマンド置換の中なので、ここで変数へ覚えても
# サブシェルの終わりで消える。素直に毎回組み立てる（`git config` 1回ぶん）。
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

gate_matches_commit() {
  [ -n "$(gate_commit_call "$1")" ]
}

gate_commit_count() {
  gate_strip_quotes "$1" \
    | grep -Eo "(^|[;&|(]|[[:space:]])$GATE_GIT_WORD([[:space:]]+$GATE_GIT_OPT)*[[:space:]]+$(gate_commit_verb)([[:space:]]|$)" \
    | grep -c .
}

# `git` とコミットを作るサブコマンドの両方を含むのに、呼び出しとして切り出せなかったもの。
#
# 綴りを言い当てられなかったという理由で止めるための最後の catch-all。ここを素通しに
# すると、判別できない綴りが「検証もされず deny もされない」形で通る。
#
# **alias 由来の名前はここでは見ない**（`GATE_COMMIT_VERB_BASE` だけを使う）。
# alias 名は利用者が短く付けるので、`ci` を持つ環境では `.github/workflows/ci.yml` を
# 触るだけの読み取りコマンドが軒並み止まる —— **コミットを1つも作らないのに、
# 案内はコミットの打ち方を指示する**ので、従える操作が1つも無い。
# `git ci -m x` は `gate_commit_call` が構造として切り出すので、
# alias がこの catch-all に載っている必要は無い。
# 抜けるのは「切り出せない綴り＋alias」が同時に成り立つ場合だけ。
#
# 引用符とバックスラッシュは落としてから見る。シェルは `gi''t` も `g\it` も `git` として走らせる。
#
# パスの段（`repos/o/r/git/trees`、`…/pull/12`）とドットで繋いだ名前（jq の `.commit.committer`、
# 設定キーの `merge.conflictStyle`）は語に数えない。どちらも呼び出しの語にはなりえないのに、
# 数えると調べものの `gh api` / `curl` と設定を読むだけの `git config` が止まる。
gate_mentions_commit() {
  local flat
  flat=$(gate_flatten "$1" | tr -d "\"'\\\\")
  printf '%s' "$flat" | grep -Eq '(^|[^[:alnum:]_.-])git([^[:alnum:]_/-]|$)' \
    && printf '%s' "$flat" | grep -Eq "(^|[^[:alnum:]_./-])($GATE_COMMIT_VERB_BASE)([^[:alnum:]_./-]|\$)"
}

# コミットされるツリーの位置を決める。決められなければ空を返す。
#
# **コマンド文字列からディレクトリを読み取ることはしない。**
# コミット先を変える綴りは `git -C` / `cd X &&` / `(cd X && …)` / `pushd` /
# `env -C` / `env --chdir=` / `GIT_DIR=` と際限が無く、シェルの文字列から
# 言い当てるのは原理的に閉じない。だから言い当てない。
#
# 通すのは、宛先が自明な形だけ。すなわち「起点の作業ディレクトリで、ディレクトリ
# 指定の無い `git commit` が1つだけ走り、その手前には別の git 呼び出ししか無い」。
# 手前を許可リストで見るのは、拒否リストが必ず次の綴りに置いていかれるため。
# 起点は呼び出し元から渡す（Bash の作業ディレクトリは呼び出しを跨いで持続するので、
# hook 自身の CWD はコマンドが実際に走る場所と一致しないことがある）。
gate_target_dir() {
  local command=$1 base=${2:-$PWD} call flat prefix suffix
  # 手前の許可リストも alias を引く。起点が渡っているならそこで引く
  local GATE_BASE=$base

  call=$(gate_commit_call "$command")
  [ -n "$call" ] || return 0

  # コミットを作る呼び出しが2つ以上あるなら、別々のツリーへ入りうる。
  [ "$(gate_commit_count "$command")" -eq 1 ] || return 0

  # git 自身のディレクトリ指定。
  case "$call" in
    *-C*|*--git-dir*|*--work-tree*|*--namespace*) return 0 ;;
  esac

  # 手前に置いてよいのは、**コミットされる中身を変えない git 呼び出しだけ**。
  #
  # PreToolUse はコマンドが走る前に判定するので、手前の呼び出しがツリーを変えると
  # **その前の状態を見る**。`git rm X && git commit` は、判定した時点では X がまだ
  # 在るので変更が1つも見えず、種類が空のまま素通しする ——
  # コンパイルが通らないコミットが検証も deny もされずに積まれる。
  # `git add` / `git mv` / `git stash pop` / `git checkout --` も同じ。
  # 走査の仕方を変えても閉じない（消される側・これから現れる側は原理的に見えない）ので、
  # **手前に置ける動詞を列挙する側で塞ぐ。**
  #
  # 2回の呼び出しに分ければ従来どおり打てる。
  flat=$(gate_strip_quotes "$command")
  prefix=${flat%"$call"*}
  # 空の prefix も1行として渡す。printf '%s' だと行が無く、grep が必ず外れる。
  printf '%s\n' "$prefix" \
    | grep -Eq "^[[:space:]]*(git[[:space:]]+($(gate_read_only_verbs))([[:space:]][^;&|()<>]*)?(&&|;)[[:space:]]*)*$" \
    || return 0

  # **呼び出しの後ろも、手前と同じ厳しさで見る。**
  #
  # シェルは `git commit` を起動する**前に**、置換もリダイレクトも済ませる。
  # だから後ろに置いても `git rm X && git commit` と結果は同じで、
  # 走査した時点のツリーはまだ変わっていない。ツリーが他に何も持っていなければ
  # 種類が空になり、**検証も deny もされないまま**コミットされる。
  #
  # **綴りを並べて塞がない。** `` ` `` `$(` `<(` `>(` を列挙した版は、
  # `>` のリダイレクトと zsh の `=( )` を素通しした。拒否リストは必ず
  # 次の綴りに置いていかれる（この関数の頭に書いてあるのと同じ理由）。
  # 手前と同じく**許す文字だけ**を見る。
  #
  # 引用の中では何も走らないので先に潰す。`gate_strip_quotes` は空白を含む
  # 引用しか潰さないので、ここでは空白の無い引用（`-m 'fix(#375)'`）も潰す ——
  # 潰さないと括弧1つで止まる。**バッククォートと `$` を含む引用は残す。**
  # 二重引用符の中では置換が走るので、そこは落とす側でなければならない。
  #
  # 2回の呼び出しに分ければ従来どおり打てる（メッセージはファイルへ書いて
  # `--file=` で渡す）。
  # **トークン境界に錨づける。** 錨が無いと、左から順に対にするので
  # 二重引用符の中のアポストロフィ2つが「引用」として対になり、
  # その間にある本物のリダイレクトごと消える
  # （`-m "don't" > X "won't"` が素通しした）。
  suffix=$(printf '%s\n' "${flat#*"$call"}" | awk -v all=1 "$GATE_STRIP_AWK")
  printf '%s\n' "$suffix" | grep -Eq '^[^;&|()<>`$]*$' || return 0

  # 呼び出しの**内側**（`git -c user.name=$(…) commit`）は上の切り出しに
  # 入らないので、畳んだ全体でも見る。
  case "$flat" in
    *'`'*|*'$('*|*'<('*|*'>('*|*'=('*) return 0 ;;
  esac

  case "$prefix" in
    # `>` は上の正規表現が弾くが、`--output=` は同じことを記号なしで行う。
    # 読むだけの動詞でも追跡ファイルを潰せるので、宛先不明として落とす。
    *--output*) return 0 ;;
    *-C*|*--git-dir*|*--work-tree*) return 0 ;;
  esac

  git -C "$base" rev-parse --show-toplevel 2>/dev/null
}

# パスから、必要な検証の種類を空白区切りで返す。
#
# `.scss` を ts 側に入れるのは、`npm run test` が `src/` の全 `.scss` を走査して
# 直値の件数を厳密一致で見ているため（`src/__tests__/scssScaleCounts.test.ts`）。`.scss` だけの
# コミットはここが唯一の検査になる。
#
# `tauri.conf.json` と `capabilities/` を rust 側に入れるのは、`build.rs` と
# `generate_context!` がコンパイル時に読むため。壊すと clippy が落ちるので、
# そのファイルだけのコミットでも検証が要る。
# **capability は拡張子で絞らない。** ACL は JSON5 でも TOML でも書けて、
# `tauri_build::build()` はどれも読む。`.json` に絞ると、他の書式で足した1枚が
# ゲートを素通りして、赤くなるのは次に `.rs` を触った人になる。
# `rust-toolchain.toml` は、替えると clippy の lint 集合ごと変わって既存のコードが
# 落ちうるので同じ扱いにする。
gate_kinds_for_path() {
  local path=$1 kinds=""

  # `.rs` がここにも入るのは、`src/__tests__/` の規約の検査のうち
  # **Rust のソースを走査するもの**（コメントに経緯を書かない、など）が
  # vitest でしか走らないため。rust だけに分類すると、Rust しか触らない
  # コミットでその検査が一度も走らない。
  case "$path" in
    *.ts|*.tsx|*.scss|*.rs|tsconfig*.json|vite.config.ts|package.json|package-lock.json) kinds="ts" ;;
  esac
  # capability も ts。`src/__tests__/openerCapability.test.ts` がここを歩いて、フロントが呼ぶ口と
  # 許可の識別子を突き合わせる。rust だけに分類すると、許可を1行足しただけの
  # コミットでその突き合わせが一度も走らない ——
  # 許されていない口は**型もビルドも通り、実機でだけ落ちる**。
  case "$path" in
    src-tauri/capabilities/*) kinds="$kinds ts" ;;
  esac
  # 起動の1枚目を作る2ファイルも ts。`index.html` は React が着く前に出る画面を
  # 自分で持ち、`tauri.conf.json` はウィンドウの初期色と CSP を持つ。どちらも
  # vitest 側の走査が写しの一致を見ている。
  case "$path" in
    index.html|src-tauri/tauri.conf.json) kinds="$kinds ts" ;;
  esac
  case "$path" in
    *.rs|*Cargo.toml|*Cargo.lock|src-tauri/tauri.conf.json|src-tauri/capabilities/*|rust-toolchain.toml)
      kinds="$kinds rust" ;;
  esac
  # ts 側にはリンクの検査があり、`docs/` 全体に掛かっている。
  # `case` の `*` は `/` にも当たるので、この1つで深さを問わず拾う。
  #
  # **doc だけのコミットは、その検査を破れる唯一の形。** 分類から外すと、
  # 落ちるのは PR を上げた後の CI になる。
  #
  # **どの検査が掛かるかを数えて書かない。** ts 側の検査は増える。件数や名前を
  # ここに書くと、1本畳んだ人が「もう ts は要らない」と読んで分類ごと戻す。
  # `research/` も公開の文書として vitest が読む（所感の見出しと事業の前提の語。
  # `src/__tests__/noPrivateNotesInDocs.test.ts`）。
  case "$path" in
    docs/*.md|research/*.md|CONTRIBUTING.md) kinds="$kinds ts" ;;
  esac
  # 状態遷移表は rust 側も見る。表の登録漏れ（足した表がどちらの一覧にも載っていない）と、
  # 表のセルが名乗る定数の実在を、Rust 側の integration test が見ている。
  # 表だけを直したコミットで飛ばすと、そこが一度も走らない。
  case "$path" in
    docs/state-transitions/*.md) kinds="$kinds rust" ;;
  esac
  case "$path" in
    .claude/hooks/*.sh) kinds="$kinds ts hooks" ;;
  esac
  case "$path" in
    .claude/skills/*|.claude/rules/*|.github/workflows/*|CLAUDE.md|REVIEW.md|CONTEXT.md|THIRD-PARTY-NOTICES.md)
      kinds="$kinds ts" ;;
  esac
  # 件数の上限を見る検査の本体は `scripts/` に居る。`check-unused-exports.sh` は `verify` が、
  # `check-rustdoc-warnings.sh` は `verify:rust` が呼ぶので、**両方の種類を返す。**
  #
  # 分類しないと、**上限を緩めるコミットで、その検査が走らない**
  # ——基準を書き換える変更こそ、その基準で守っているものを走らせる必要がある。
  # どちらが呼ぶかを綴りで振り分けない。次の検査が増えたとき、
  # 振り分けの表だけが取り残される。
  case "$path" in
    scripts/*.sh) kinds="$kinds ts rust" ;;
  esac
  # デザインシステムは自前の検査（`ds:check`）を持つ。トークン・コントラスト・
  # 生成物の更新漏れ・文書の制約を見る。**拡張子では拾えない**——正本の大半は
  # `.tokens.json` と `.md` で、上のどの綴りにも当たらないので、分類しないと
  # 値を変えたコミットで `ds:check` が走らない。
  case "$path" in
    design-system/*) kinds="$kinds ds" ;;
  esac
  # デザインシステムの正本の文書は製品の vitest も読むので ts にも当たる。用語集は
  # `screenVocabulary.test.ts` が、文書の語は `designSystemWording.test.ts` が読む。
  # ds だけにすると、語を1つ足しただけのコミットでその検査が走らない。
  # （製品が読む値の生成物 `dist/scss/_tokens.scss` は、拡張子で既に ts に当たる。
  # トークンを変えれば生成物も同じコミットで変わり、`ds:check` が更新漏れを止める）
  case "$path" in
    design-system/design_system/*|design-system/SKILL.md) kinds="$kinds ts" ;;
  esac
  # **どの追跡ファイルにも ts を付ける。** `src/__tests__/noPersonalPaths.test.ts` は
  # `git ls-files` の全部を読むので、vitest の入力でない追跡ファイルは無い。
  # 上の ts の行は vitest がそこを読む理由を残すためのもので、漏れてもここで拾う。
  case " $kinds " in
    *" ts "*) ;;
    *) kinds="$kinds ts" ;;
  esac

  printf '%s' "${kinds# }"
}

# 積んだ操作を畳む呼び出し。検証の対象にしない。
#
# 拾うのは `rebase` / `merge` / `cherry-pick` / `am` / `revert` の
# `--abort` / `--quit` / `--skip` / `--edit-todo`。
#
# **根拠は「コミットを作らないから」でも「途中のツリーでしか打てないから」でもない。**
# 前者が言えるのは `--abort` / `--quit` / `--edit-todo` の3つだけで、`--skip` は
# 中断ではなく続行、残りの patch を当ててコミットを作る。後者も
# `merge` / `cherry-pick` / `revert` の `--quit` で破れる —— 操作が走っていない
# ツリーでも rc=0 で通る（何もしないだけ）。
#
# 根拠は2つ。**作るとしても、中身が手元のツリーではない** —— `--skip` が当てるのは
# 積んである patch なので、いま見えている変更を検証しても当たらない。
# そして**deny すると出口が消えることがある** —— 手元のツリーで検証が落ちるなら、
# 畳む手段そのものが取り上げられる。案内文も「再度コミットすること」になり、
# コミットしようとしていない利用者に従える操作が1つも無い。
# **どのファイルが競合したら落ちるかは書かない。** 種類と検査の対応は増減するし、
# 種類に当たっても落ちない組み合わせが実在する。
#
# 1つ目だけでは切り出せない。`git merge topic` も作るコミットの中身は手元のツリーでは
# ないが、こちらは免除しない —— deny されても普通にやり直せるので、2つ目が当たらない。
#
# `--continue` は入れない。**あれが作るコミットの中身は手元のツリーそのもの**なので
# 1つ目が当たらない。免除は2つの連言なので、これだけで外れる。
#
# 1つの git 呼び出しだけに限るので、免除は広がらない。
# `git rebase --abort && git commit -m x` はここに当たらず、下の宛先の判定で
# 呼び出しが2つと数えられて deny になる。
gate_is_teardown() {
  gate_flatten "$1" \
    | grep -Eq '^[[:space:]]*git[[:space:]]+(rebase|merge|cherry-pick|am|revert)[[:space:]]+--(abort|quit|skip|edit-todo)[[:space:]]*$'
}

# コミット先が、このゲートを持っているプロジェクトのツリーかどうか。
#
# `gate_target_dir` は「宛先が自明か」しか見ていない。別のリポジトリで作業して
# いても宛先は自明に決まるので、そこへ `cd` して `npm run verify` を走らせて
# しまう。そのツリーに `package.json` は無いから必ず失敗し、**利用者は触っても
# いないファイルについて deny される。直す対象が存在せず、逃げ道も無い。**
#
# 比べるのは `--git-common-dir`。同じプロジェクトの別ワークツリーは共通の .git を
# 指すので一致し、ゲートの対象に残る。外れるのは別リポジトリだけ。
#
# 基準に `$CLAUDE_PROJECT_DIR` ではなく hook 自身の位置を使うのは、
# ワークツリーごとに値が変わらないため。
gate_in_project() {
  local target=$1 home=$2 target_dir home_dir
  [ -n "$target" ] || return 1
  target_dir=$(git -C "$target" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  home_dir=$(git -C "$home" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  [ -n "$target_dir" ] && [ "$target_dir" = "$home_dir" ]
}

# `git -C <ディレクトリ> <動詞>` 単体で、宛先がこのプロジェクトの外のリポジトリか。
#
# 別のリポジトリへのコミットは、このプロジェクトの検証の対象ではない。
# 読み取るのは `-C` の値1つだけの形に限る。それ以外の綴りは `gate_target_dir` が
# 宛先不明として止める。値が引用・展開・glob を含むなら読まない。
# 引用の中では何も走らないので、後ろの検査の前に潰す。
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

# `main` へ取り込むだけの呼び出し。早送りに限る形だけを通す。
#
# `--ff-only` の無い `merge` / `pull` はマージコミットを作り、`rebase` は
# `-i` や `--exec` で main の履歴を書き換えられる。
#
# **`--ff-only` を含むかでは見ない。** git は後に書いたオプションが勝ち
# （`--ff-only --no-ff`）、`-m` は次の語を値として取る（`-m --ff-only`）。
# 後ろに置ける語を許す側で列挙し、`--ff-only` がちょうど1つあることを求める。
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

# 手前の呼び出しで、いまのブランチの名前を変えうるもの（`git branch -M main`）。
# 判定はコマンドが走る前なので、HEAD を読んでもその前の名前しか見えない。
# 短いオプションは束ねられる（`-fm`）ので、`m` か `c` を含む束を全部拾う。
GATE_RENAMES_BRANCH='(^|[;&|(])[[:space:]]*git[[:space:]]+branch[[:space:]]+([^;&|]*[[:space:]])?(-[A-Za-z]*[mMcC][A-Za-z]*|--mo[a-z-]*|--co[a-z-]*)([[:space:]=]|$)'

# `main` の上で、新しいコミットを作る呼び出しか。
gate_commits_on_main() {
  local command=$1 dir=$2 flat
  flat=$(gate_strip_quotes "$command")
  [ "$(git -C "$dir" symbolic-ref --quiet --short HEAD 2>/dev/null)" = main ] \
    || printf '%s\n' "$flat" | grep -Eq "$GATE_RENAMES_BRANCH" \
    || return 1
  ! gate_is_fast_forward "$(gate_flatten "$command")"
}

# ゲート自身が置かれているツリー。`.claude/hooks/` の2つ上。
GATE_HOME=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)

# 読み込まれただけのときは判定関数を定義して終わる（テストから使う）。
[ "${GATE_LIB_ONLY:-0}" = "1" ] && return 0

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

# **読めなかったときは deny 側へ倒す。**
#
# jq は macOS に標準で入っていない。握り潰すと、新しいマシンで clone した人は
# **ゲートが1度も走らないまま**「コミットが通ったから検証も通った」と読む。
# payload の形が将来変わったときも症状は同じ（静かに全部通る）。
if ! command -v jq >/dev/null 2>&1; then
  # deny 自体が jq を使うので、ここだけは固定の JSON を出す
  printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"検証ゲート: jq が無いので判定できない。jq を入れること。"}}'
  exit 0
fi

payload=$(cat)

# 空も deny 側。**握り潰すと、渡し方が壊れた日に静かに全部通る。**
if [ -z "$payload" ]; then
  deny "検証ゲート: payload が空で、何を実行しようとしているのか読めなかった。
hook の渡し方が変わっていないか確認すること。"
fi

# **`// ""` で既定値へ倒さない。** フィールドが無くても jq は成功するので、
# 空のコマンドとして扱うと**形が変わった日に全 Bash 呼び出しが無言で通る。**
# `-e` は null / 欠落で非0を返すので、そこを deny 側へ落とす。
# matcher は `Bash` 固定なのでこの欄は実運用では必ず在り、正常系は止まらない。
command=$(printf '%s' "$payload" | jq -er '.tool_input.command') || {
  deny "検証ゲート: payload に実行しようとしているコマンドが入っていない。
hook の渡し方が変わっていないか確認すること。"
}
cwd=$(printf '%s' "$payload" | jq -r '.cwd // ""')

# **alias はコマンドが走る場所で引く。** hook 自身の cwd で引くと、
# その repo にしか無い commit alias が見えないまま素通しする。
GATE_BASE=${cwd:-$PWD}

if ! gate_matches_commit "$command"; then
  # 呼び出しとして切り出せないのに git と commit が並んでいるなら、綴りを
  # 言い当てられなかったということ。素通しさせない。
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

# このプロジェクト以外のツリーには、このプロジェクトの検証を当てる筋合いが無い。
if ! gate_in_project "$project_dir" "$GATE_HOME"; then
  exit 0
fi

cd "$project_dir" || deny "検証ゲート: 対象のツリーへ移動できなかった: $project_dir"

if ! gate_is_teardown "$command" && gate_commits_on_main "$command" "$project_dir"; then
  deny "検証ゲート: main の上ではコミットしない。

\`git switch -c <ブランチ名>\` でブランチを切ってから、もう一度コミットすること。
main へ取り込むのは \`git pull --ff-only\` か \`git merge --ff-only <先>\` だけ止めない。"
fi

# ステージ済みと作業ツリーの両方を見る（`git commit -a` を取りこぼさないため）。
#
# `-z` で読むのは、空白や非 ASCII を含むパスが `--porcelain` では引用符付きで
# 出るため。引用符が付いたままだと拡張子の判定が全て外れる。
# `-z` ではリネームが "XY new\0old\0" の2レコードで来るので、古い方も読む。
# 新しい方だけだと、`.rs` を別の拡張子へ改名するコミットが Rust の変更として
# 数えられない。
needs_ts=0
needs_rust=0
needs_hooks=0
needs_ds=0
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

# 畳む操作は作業ツリーに何が載っていても検証が要らない。理由は `gate_is_teardown`。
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
# 門番自身の検査。**`npm run verify` から外してある。**
# 判定を1件ずつ当てるうえ、動詞ごとに使い捨ての repo を複製するので
# git を数千プロセス起動し、実測4分52秒——`verify` の8割を1人で占めていた。
# 守っている不変条件（判定表と許可リストの正しさ）は**門番を触ったときしか動かない**。
# だからここでだけ走らせる。CI にも控えを置いてある。
[ "$needs_hooks" -eq 1 ] && run_gate "npm run test:hooks" npm run test:hooks
[ "$needs_ds" -eq 1 ] && run_gate "npm run verify:ds" npm run verify:ds

exit 0
