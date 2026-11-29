# Neovim のファインダとチェスの棋譜データベースの事実（取得日 2026-11-29）

等級の意味: [確定] は一次資料（ソース、README、ヘルプのページ）を開いて確認したもの。[推定] は状況証拠から推したもので、何から推したかを「出典」に書く。[判定不能] は探したが決着しないもの。

主張は ID ごとの箇条書きにした。各項目は「ID・等級・主張」の1行と、その下の「出典」の1行でできている。出典の `owner/repo@xxxxxxxx` は、下の「版」の表の SHA の先頭8文字。同じ節で同じリポジトリが続くときは、リポジトリ名を省いてパスだけを書く。行番号（L）はその版のファイルの行。

## 版

| 対象 | リポジトリかページ | SHA か版 | ライセンス |
| --- | --- | --- | --- |
| telescope.nvim | nvim-telescope/telescope.nvim | 1e1bab730218eaf97fce743be3f56e51075928ac | MIT |
| fzf-native | nvim-telescope/telescope-fzf-native.nvim | b25b749b9db64d375d782094e2b9dce53ad53a40 | MIT |
| telescope-frecency | nvim-telescope/telescope-frecency.nvim | 2f60a09c5f56fd5a6feaee5efcbf10548f61afde | MIT |
| snacks.nvim | folke/snacks.nvim | 882c996cf28183f4d63640de0b4c02ec886d01f2 | Apache-2.0 |
| fzf | junegunn/fzf | ed173e71e44b2a5fa6264ecf232a153dee6994d0 | MIT |
| Neovim | neovim/neovim | f931bb9bf9e4305eda75456d4ab8f47c906d4e78 | 判定は NOASSERTION |
| which-key.nvim | folke/which-key.nvim | 3aab2147e74890957785941f0c1ad87d0a44c15a | Apache-2.0 |
| En Croissant | franciscoBSalgueiro/en-croissant | 8c4a1e45893061cb50a5d3bd656818870dc3332b | GPL-3.0 |
| aix（DuckDB の拡張） | franciscoBSalgueiro/aix | 39513424983d69f1ada4895d38ff4396f88475c7 | GPL-3.0 |
| Scid vs. PC のヘルプ | https://scidvspc.sourceforge.net/doc/ | ページごとの表記（下の注） | 見ていない |
| Scid（本家） | benini/scid | 4a0d935680980ef135db089d7292bac18f76b1ca | GPL（README の記載） |
| lichess のサーバ | lichess-org/lila | 92da3a134970547e9664326c7e21bc873e40f9d7 | AGPL-3.0 |
| lichess の検索ページ | https://lichess.org/games/search | 取得できず | 見ていない |

版の注:

- En Croissant の SHA は依頼で指定された版（コミット日時 2026-10-30T10:37:55Z）。ほかのリポジトリは取得日の既定ブランチの HEAD。既定ブランチは telescope.nvim・telescope-frecency・fzf・Neovim・lila が master、fzf-native・snacks.nvim・which-key.nvim・aix が main、benini/scid が github。
- Neovim の HEAD のコミット日時は 2026-11-29T00:15:21Z。ライセンスは GitHub API の判定が NOASSERTION で、LICENSE のファイルは開いていない。
- aix は En Croissant が実行時に読み込む DuckDB の拡張。En Croissant 側は版を固定していない（B5-14）。
- Scid vs. PC のヘルプは、Searches.htm・Filter.htm・GameList.htm・Tree.htm・Switcher.htm・Graphs.htm・Menus.htm を読んだ。各ページ末尾の表記は、Searches.htm が "Updated: Scid vs. PC 4.22 Jan 2020"、Filter.htm が 4.6 October 2011、GameList.htm が 4.23 Dec 2021、Tree.htm が 4.22 December 2020、Switcher.htm が 4.16 January 2016、Graphs.htm が 4.20 June 2018、Menus.htm が 4.22 Feb 2021。トップページ（https://scidvspc.sourceforge.net/）の配布物は 4.27。
- benini/scid の HEAD のコミット日時は 2026-11-25T07:26:43Z。同梱ヘルプ help/Searches.html の表記は "Updated: Scid 3.0, November 2001"。ライセンスは README に "released under the GPL licence" とあり、GitHub API の判定は NOASSERTION。

## B1 telescope.nvim

- B1-1 [確定] 組み込みの picker に `find_files`・`live_grep`・`grep_string`・`oldfiles`・`buffers`・`resume`・`keymaps` がある（ほかに `git_files`・`current_buffer_fuzzy_find`・`command_history`・`search_history`・`pickers` など）。`builtin.fd` は `find_files` の別名。
  - 出典: nvim-telescope/telescope.nvim@1e1bab73 lua/telescope/builtin/init.lua L61, L78, L95, L98, L125, L180, L292, L303, L371, L382, L392, L448, L489; README.md の Pickers の節 L237-319
- B1-2 [確定] `find_files` は作業ディレクトリのファイルを一覧にし、.gitignore に従う。
  - 出典: README.md L245（File Pickers の表）; lua/telescope/builtin/init.lua L93-95
- B1-3 [確定] `find_files` がファイルを列挙するコマンドは、`find_command` を渡さなければ、実行できるものを次の順で選ぶ: `rg --files --color never` → `fd --type f --color never` → `fdfind --type f --color never` → `find . -type f`（Windows 以外）→ `where /r . *`。
  - 出典: lua/telescope/builtin/__files.lua L281-297
- B1-4 [確定] `find_files` はそのコマンドを1回だけ走らせ（`finders.new_oneshot_job`）、出た一覧を `conf.file_sorter` で絞って並べる。プロンプトに打った文字はコマンドに渡らない。
  - 出典: lua/telescope/builtin/__files.lua L405-407; lua/telescope/finders.lua L188-213（引数を固定したまま `fn_command` が返す）
- B1-5 [確定] `live_grep` は打つそばから結果が出る文字列検索で、.gitignore に従い、ripgrep が要る。picker の中の既定のキー `<C-space>` で、いまの結果をあいまい検索で絞り直す（`actions.to_fuzzy_refine`。doc は「あいまいでない検索からあいまい検索へ移る」アクションと書く）。
  - 出典: README.md L248; lua/telescope/builtin/init.lua L56-61; lua/telescope/builtin/__files.lua L192; lua/telescope/actions/init.lua L1477-1480
- B1-6 [確定] `live_grep` はプロンプトが変わるたびに rg を走らせ直す。プロンプトのバッファの `on_lines` で探索のループが回り、`finders.new_job` の finder が前のジョブを閉じてから、`vimgrep_arguments` と追加の引数、`--`、打った文字で新しいジョブを起こす。プロンプトが空のときはコマンドを走らせない。
  - 出典: lua/telescope/pickers.lua L609-665, L684-692; lua/telescope/finders.lua L176-182; lua/telescope/finders/async_job_finder.lua L11-12, L29-31, L50; lua/telescope/builtin/__files.lua L167-180
- B1-7 [確定] picker の `debounce` には既定値が無い。`opts.debounce` に数値を渡したときだけ、1回の探索がその時間に満たなければ残りを待つ。
  - 出典: lua/telescope/pickers.lua L268, L672-675; lua/telescope/config.lua と doc/telescope.txt を "debounce" で検索して0件
- B1-8 [確定] `live_grep` と `grep_string` が使うコマンドの既定（`vimgrep_arguments`）は `rg --color=never --no-heading --with-filename --line-number --column --smart-case`。
  - 出典: lua/telescope/config.lua L706-727
- B1-9 [確定] `live_grep` の sorter は `sorters.highlighter_only` で、どの行にも同じ点（1）を返し、一致箇所の強調だけを行う。
  - 出典: lua/telescope/builtin/__files.lua L190; lua/telescope/sorters.lua L482-495
- B1-10 [推定] `live_grep` の結果は rg が出した順のまま並ぶ。
  - 出典: B1-9 の「全行が同じ点」から推す。並びを決める entry_manager の処理は読んでいない
- B1-11 [確定] `grep_string` はカーソル下の語（ビジュアルモードでは選択範囲）を作業ディレクトリで探す。rg を1回だけ走らせ（`new_oneshot_job`）、結果を `conf.generic_sorter` で絞る。
  - 出典: README.md L247; lua/telescope/builtin/init.lua L76-78; lua/telescope/builtin/__files.lua L200-276
- B1-12 [確定] `oldfiles` は以前に開いたファイルの一覧。既定（`include_current_session = true`）では、今のセッションで開いているバッファのファイルを先に、続けて `vim.v.oldfiles` のうち実在するファイルを並べ、今のバッファのファイルは除く。`only_cwd`（別名 `cwd_only`）か `cwd` で作業ディレクトリの下に絞る。sorter は `conf.file_sorter`。
  - 出典: README.md L255; lua/telescope/builtin/init.lua L362-371; lua/telescope/builtin/__internal.lua L543-596
- B1-13 [確定] `buffers` は今の Neovim で開いているバッファの一覧で、picker の中の既定のキー `<M-d>` で選んだバッファを消す。`sort_lastused` と `sort_mru` の既定は `false`。
  - 出典: README.md L254; lua/telescope/builtin/init.lua L424-448
- B1-14 [確定] `resume` は直前の picker を同じ状態（複数選択を含む）で開き直す。`cache_index`（既定 1 ＝ 一番新しいもの）で何番目を開くかを選ぶ。キャッシュが空なら "No cached picker(s)." と通知して終わる。
  - 出典: lua/telescope/builtin/init.lua L285-292; lua/telescope/builtin/__internal.lua L135-180
- B1-15 [確定] picker のキャッシュ `cache_picker` は既定で有効（`num_pickers = 1`、`limit_entries = 1000`、`ignore_empty_prompt = false`）で、`false` で無効にする。`pickers` はキャッシュした picker を並べ、`<C-x>` で消す。
  - 出典: lua/telescope/config.lua L564-596; lua/telescope/builtin/init.lua L294-303
- B1-16 [確定] プロンプトの履歴 `history` は既定で有効（保存先 `stdpath("data")/telescope_history`、`limit = 100`）だが、履歴をたどるキー（`actions.cycle_history_next` / `cycle_history_prev`）は既定で割り当てが無く、設定で足すよう書いてある。
  - 出典: lua/telescope/config.lua L519-562
- B1-17 [確定] `keymaps` はキー割り当ての一覧を出し、`<cr>` で選んだ割り当てを実行する。README は "Lists normal mode keymappings" と書くが、実装の `modes` の既定は `{ "n", "i", "c", "x" }`。
  - 出典: README.md L272; lua/telescope/builtin/init.lua L479-489; lua/telescope/builtin/__internal.lua L1263-1266
- B1-18 [確定] picker は既定で挿入モードで始まる（`initial_mode = "insert"`）。
  - 出典: lua/telescope/config.lua L280-288
- B1-19 [確定] 既定のキー（行の移動）: 挿入モードは `<C-n>`/`<Down>` で次、`<C-p>`/`<Up>` で前。通常モードは `j`/`<Down>` で次、`k`/`<Up>` で前、`H`/`M`/`L` で上・中・下、`gg`/`G` で先頭・末尾。
  - 出典: lua/telescope/mappings.lua L132-181（`i` の表）, L183-229（`n` の表）; README.md L174-212（Default Mappings）
- B1-20 [確定] 既定のキー（開く）: 両モードとも `<CR>` で開く（`select_default`）、`<C-x>` で横分割、`<C-v>` で縦分割、`<C-t>` で新しいタブ。
  - 出典: lua/telescope/mappings.lua L152-155, L196-199
- B1-21 [確定] 既定のキー（スクロール）: 両モードとも `<C-u>`/`<C-d>` でプレビューを上・下、`<C-f>`/`<C-k>` でプレビューを左・右、`<PageUp>`/`<PageDown>` で結果を上・下、`<M-f>`/`<M-k>` で結果を左・右。
  - 出典: lua/telescope/mappings.lua L157-165, L218-226
- B1-22 [確定] 既定のキー（複数選択）: 両モードとも `<Tab>` が `toggle_selection + move_selection_worse`、`<S-Tab>` が `toggle_selection + move_selection_better`。README の説明は "Toggle selection and move to next selection" / "... prev selection"。
  - 出典: lua/telescope/mappings.lua L167-168, L201-202; README.md L200-201
- B1-23 [確定] 既定のキー（quickfix）: 両モードとも `<C-q>` で絞り込まれていない全件を quickfix へ送って開く（`send_to_qflist + open_qflist`）、`<M-q>` で選んだものだけを送って開く（`send_selected_to_qflist + open_qflist`）。
  - 出典: lua/telescope/mappings.lua L169-170, L203-204; README.md L202-203
- B1-24 [確定] 既定のキー（キー一覧）: 挿入モードは `<C-/>`（`<C-_>` も同じ）、通常モードは `?` で `actions.which_key` を呼び、その picker に割り当てたアクションを出す。
  - 出典: lua/telescope/mappings.lua L172-173, L228; README.md L196-197, L212
- B1-25 [確定] 既定のキー（閉じる）: 挿入モードは `<C-c>`、通常モードは `<esc>` で `actions.close`。挿入モードの既定の表に `<esc>` は無い。
  - 出典: lua/telescope/mappings.lua L147, L195; README.md L198-199
- B1-26 [確定] 挿入モードだけの既定のキー: `<C-r><C-w>`/`<C-r><C-a>`/`<C-r><C-f>`/`<C-r><C-l>` で元のウィンドウの cword / cWORD / cfile / cline をプロンプトに入れる。`<C-l>` は `complete_tag`。`<C-j>` は何もしない（コメントは「改行を入れさせないため」）。
  - 出典: lua/telescope/mappings.lua L171, L175-181; README.md L204-207
- B1-27 [確定] 並べ替えの既定は、ファイル向けの `file_sorter`、それ以外向けの `generic_sorter` とも `sorters.get_fzy_sorter`（fzy のアルゴリズムの Lua 実装 `telescope.algos.fzy` を使う）。
  - 出典: lua/telescope/config.lua L761-784; lua/telescope/sorters.lua L437-477
- B1-28 [確定] README の Sorters の表は `sorters.get_fuzzy_file` を "Telescope's default sorter for files"、`sorters.get_generic_fuzzy_sorter` を "Telescope's default sorter for everything else" と書いており、config.lua の既定値（B1-27）と食い違う。
  - 出典: README.md L370-378; lua/telescope/config.lua L761-784
- B1-29 [確定] 良い結果を寄せる向き `sorting_strategy` の既定は "descending"。
  - 出典: lua/telescope/config.lua L143-152
- B1-30 [確定] telescope-fzf-native.nvim は fzf の照合と点数のアルゴリズムを C に移したもので、fzf の検索構文（`'` 完全一致、`^` 前方一致、`$` 後方一致、`!` 否定、`|` OR）が使える。
  - 出典: nvim-telescope/telescope-fzf-native.nvim@b25b749b README.md L1-25
- B1-31 [確定] fzf-native の設定の既定は `fuzzy = true`、`override_generic_sorter = true`、`override_file_sorter = true`、`case_mode = "smart_case"`。`require('telescope').load_extension('fzf')` で読み込むと telescope の sorter を置き換える。バイナリは配っておらず、`make` か `cmake` でビルドする。
  - 出典: nvim-telescope/telescope-fzf-native.nvim@b25b749b README.md L27-31, L83-100; nvim-telescope/telescope.nvim@1e1bab73 lua/telescope/config.lua L761-784（"the native sorter will override it anyway"）
- B1-32 [確定] telescope の README の Recommended dependencies の節は、並べ替えの性能のために native sorter（telescope-fzf-native.nvim か telescope-fzy-native.nvim）を入れることを "strongly suggest" と書く。ripgrep は `live_grep` と `grep_string` に要り、`find_files` の第一候補。
  - 出典: nvim-telescope/telescope.nvim@1e1bab73 README.md L52-66

## B2 最近使ったものを上げる仕組み

- B2-1 [確定] telescope-frecency.nvim は Mozilla の Frecency algorithm（Firefox のアドレスバーで使うもの）の実装を使い、"frecently" に編集したファイルを一覧の上に出す、と README に書く。
  - 出典: nvim-telescope/telescope-frecency.nvim@2f60a09c README.md L1-16
- B2-2 [確定] 2.0.0 以降、実行時に使うデータベースは v2 の形式だけ（`database.lua` の `create` は `DatabaseV2.new()` を返す）。README は、点数の算法が v1（回数 × 固定の recency）から v2（exponential decay）に変わったと書く。
  - 出典: lua/frecency/database.lua L34-37; README.md L101-118
- B2-3 [確定] v2 の点数: ファイルごとに点数・最終アクセス時刻・アクセス回数を持つ。アクセスのたびに、その時点に換算した点数へ 1 を足す。読むときは、基準時刻からの経過を半減期で割った値を指数にして、2 のべき乗で割る（`score / 2^((now - reference_time) / half_life)`）。半減期の既定は 3 日（`60 * 60 * 24 * 3` 秒）。
  - 出典: lua/frecency/v2/entry.lua L59-80; lua/frecency/v2/table.lua L154-161
- B2-4 [確定] アクセスの記録は `BufWinEnter` と `BufWritePost` の autocmd で行う（浮動ウィンドウと、`ignore_register` が真を返すバッファは除く）。`unregister_hidden = false`（既定）では、一度記録したバッファは Neovim を再起動するまで、再び表示しても点数が上がらない。
  - 出典: lua/frecency/init.lua L83-96; doc/telescope-frecency.txt の `telescope-frecency-configuration-unregister_hidden` の節
- B2-5 [確定] 候補の並びは、既定の sorter で点数の降順（同点はパスの降順）。`preceding` を "opened" にすると開いているファイルを、"same_repo" にすると開いているファイルと同じリポジトリの下のものを先に出す（既定は `nil`）。
  - 出典: lua/frecency/sorter/default.lua L11-13; lua/frecency/sorter/init.lua L10-15; doc/telescope-frecency.txt の `telescope-frecency-configuration-preceding` の節
- B2-6 [確定] プロンプトとの照合は、既定（`matcher = "default"`）で "substr matcher"（文字を正しい順に打つ必要がある）。`matcher = "fuzzy"` にすると telescope の fzy の点と frecency の点を `scoring_function`（既定は `10 / recency - 1 / fzy_score`）で合わせる。doc はこの設定を "highly experimental" と書く。
  - 出典: lua/frecency/config.lua L129, L142-146; lua/frecency/picker.lua L100; lua/frecency/fuzzy_matcher.lua; doc/telescope-frecency.txt の `-configuration-matcher` と `-configuration-scoring_function` の節
- B2-7 [確定] Workspace Filters: プロンプトのどこかに `:タグ:` を書くと、そのタグに結びつけたディレクトリの下に絞る。既定で `CWD` タグがあり、起動前のバッファが LSP に付いていれば `LSP` タグも使える。登録の無いファイルは点数 0 で frecent なものの下に並び、開くと点数が付く。
  - 出典: README.md L22-52
- B2-8 [確定] 同梱の doc の導入の節は、まだ v1 の式（`score = frequency * recency_score / max_number_of_timestamps` と recency_values の表）を載せている。同じ doc の移行の節は、v2 は最終アクセス時刻だけを持ち、v1 のアクセス時刻の履歴は移行のときに捨てると書く。
  - 出典: doc/telescope-frecency.txt L40-70, L894-911
- B2-9 [確定] snacks.nvim の picker に `smart` ソースがある。`multi = { "buffers", "recent", "files" }` で、開いているバッファ・最近のファイル・ファイル一覧の3つのソースを合わせる。`matcher` は `cwd_bonus = true`・`frecency = true`・`sort_empty = true`（検索が空でも並べ替える）、`transform = "unique_file"`。
  - 出典: folke/snacks.nvim@882c996c docs/picker.md L2310-2327
- B2-10 [確定] `unique_file` は同じパスの2件目以降を捨てる。
  - 出典: lua/snacks/picker/transform.lua L5-12
- B2-11 [確定] `recent` ソースは、開いているバッファのファイル（最後に使った順）に `vim.v.oldfiles` を続け、重複・実在しないファイル・今のファイルを除く。既定で `stdpath("data")`・`stdpath("cache")`・`stdpath("state")` の下を除く。
  - 出典: docs/picker.md L2191-2209; lua/snacks/picker/source/recent.lua L7-55
- B2-12 [確定] snacks の frecency は指数減衰（半減期 30 日）で、`BufWinEnter` のたびに（浮動ウィンドウは除く）そのファイルに 1 点を足す。記録の無い項目は、最近のファイルかバッファ情報を持つものに限り、最終使用時刻（無ければファイルの更新時刻）からの減衰で初期値を与える。ディレクトリの点は配下のファイルの点の合計。保存先は `stdpath("data")/snacks/picker-frecency.sqlite3`（使えなければ `.dat` のファイル）で、上限 10000 件。
  - 出典: lua/snacks/picker/core/frecency.lua L1-16, L28-66, L97-157
- B2-13 [確定] 照合の点への足し方: 一致した項目がファイルなら `(1 - 1 / (1 + frecency)) * 8` を足し、`cwd_bonus` が真で作業ディレクトリの下なら 10 を足す。picker 全体の既定は `frecency = false`・`cwd_bonus = false` で、並びの既定は `{ "score:desc", "#text", "idx" }`。
  - 出典: lua/snacks/picker/core/matcher.lua L32-33, L64, L371-381; docs/picker.md L131-147
- B2-14 [確定] snacks の picker の照合は fzf の検索構文に対応し、さらに `file:lua$ 'function` のように欄を指定した検索ができる、と docs に書く。
  - 出典: docs/picker.md L14-16

## B3 fzf の拡張検索の構文

- B3-1 [確定] fzf は特に指定しなければ "extended-search mode" で始まり、空白で区切って複数の語を書ける（例 `^music .mp3$ sbtrkt !fire`）。空白そのものに一致させるには、空白の前にバックスラッシュを置く。
  - 出典: junegunn/fzf@ed173e71 README.md L397-401; man/man1/fzf.1 L1567-1574
- B3-2 [確定] 空白で区切った語は AND で、全部を満たす行だけが残る。README と man は "AND" という語を使わないが、OR の例の説明が「`core` で始まり（and）、`go`・`rb`・`py` のどれかで終わる」と書く。実装では `MatchItem` が、語の組（`termSets`）のすべてに一致したときだけ結果を返す。
  - 出典: README.md L418-424; src/pattern.go L388-394, L416-462
- B3-3 [確定] 印の無い語（`sbtrkt`）はあいまい一致（fuzzy-match）。
  - 出典: README.md L403-405
- B3-4 [確定] `'` を前に付けた語（`'wild`）は exact-match で、`wild` をそのまま含む行に一致する（あいまいでない部分一致）。前後を `'` で囲んだ語（`'wild'`）は、両端が語の境界にある `wild` を含む行。
  - 出典: README.md L406-407; man/man1/fzf.1 L1576-1600
- B3-5 [確定] `^` を前に付けた語（`^music`）は `music` で始まる行、`$` を後ろに付けた語（`.mp3$`）は `.mp3` で終わる行。どちらも完全一致として扱う。実装では、`^` と `$` の両方を付けた語は行全体が等しいときの一致（`termEqual`）になる。
  - 出典: README.md L408-409; man/man1/fzf.1 L1581-1585; src/pattern.go L200-224
- B3-6 [確定] `!` を前に付けた語は否定で、その語を満たす行を除く。否定は既定で完全一致として扱う（`!fire` は fire を含まない行、`!^music` は music で始まらない行、`!.mp3$` は .mp3 で終わらない行）。
  - 出典: README.md L410-412; man/man1/fzf.1 L1602-1605
- B3-7 [確定] `|` だけの語は OR。`^core go$ | rb$ | py$` は、core で始まり、go・rb・py のどれかで終わる行に一致する。
  - 出典: README.md L418-424; man/man1/fzf.1 L1611-1617; src/pattern.go L189-193
- B3-8 [確定] `-e` / `--exact` で起動すると印の無い語が完全一致になり、そのとき `'` を付けた語は逆にあいまい一致になる。
  - 出典: README.md L414-416; man/man1/fzf.1 L1606-1610; src/pattern.go L210-216

## B4 キー割り当て

- B4-1 [確定] `vim.keymap.set({modes}, {lhs}, {rhs}, {opts})` はキーコードを関数かキーコードに割り当てる。`{modes}` はモードの短い名前（`nvim_set_keymap()` と同じ）かその配列、`{lhs}` は左辺の文字列かその配列（配列なら (mode, lhs) の組ごとに割り当てる）、`{rhs}` は右辺の文字列か Lua 関数。
  - 出典: neovim/neovim@f931bb9b runtime/doc/lua.txt L3953-3998（`*vim.keymap.set()*`）
- B4-2 [確定] `{opts}` は `:map-arguments` の表で、`nvim_set_keymap()` の opts と同じ。ただし `expr` が真なら `replace_keycodes` の既定が true になる。`noremap` は使えず、代わりに `remap`（既定 `false`。真で再帰的な割り当て）を使う。`buf`（`0` で今のバッファ）を付けるとバッファローカルになる。
  - 出典: runtime/doc/lua.txt L3990-4008
- B4-3 [確定] この版の実装は旧名の `buffer` も受け付ける（`buf` との同時指定は不可。0.13 で soft-deprecate、0.15 で外すという TODO がある）。
  - 出典: runtime/lua/vim/keymap.lua L97-104
- B4-4 [確定] `<Leader>` は、割り当てを定義する時点の `g:mapleader` の値に置き換わる。`g:mapleader` が未設定か空ならバックスラッシュ。後から `g:mapleader` を変えても、定義済みの割り当ては変わらない。
  - 出典: runtime/doc/map.txt L601-616（`*mapleader*`）
- B4-5 [確定] `<LocalLeader>` は `maplocalleader` を使う以外は `<Leader>` と同じで、バッファローカルの割り当てに使う。グローバルなプラグインでは `<Leader>`、ファイルタイプのプラグインでは `<LocalLeader>` を使う、と書く。
  - 出典: runtime/doc/map.txt L618-631（`*maplocalleader*`）
- B4-6 [確定] which-key.nvim は、キーを打っている途中で、続けて押せるキー割り当てをポップアップに出す。normal・insert・visual・operator pending・terminal・command の各モードで動き、モードごとに有効・無効を切り替えられる。
  - 出典: folke/which-key.nvim@3aab2147 README.md L1-22
- B4-7 [確定] 説明文は各割り当ての `desc` から取る。グループ名や、実在する割り当てではないものは、spec（`opts.spec` か `require("which-key").add()`）で足す。
  - 出典: README.md L249-272
- B4-8 [確定] ポップアップが出るまでの `delay` は `timeoutlen` とは別に決まり、既定は「plugin からなら 0、それ以外は 200」を返す関数。単位は README にも doc にも書いていない。
  - 出典: README.md L19, L76-79; doc/which-key.nvim.txt を "delay"・"ms"・"milli" で検索
- B4-9 [確定] 起動のきっかけは、トリガーのキー割り当てか、visual / operator pending モードでの `ModeChanged`。`triggers` の既定は `<auto>` だが、そのモードの綴りが README の既定値の表では "nxso"、Triggers の節の本文では "nixsotc" で、食い違う。既にある割り当て（Neovim 組み込みの1キーの割り当てを含む）には自動のトリガーを作らない。
  - 出典: README.md L91-97, L311-345
- B4-10 [確定] ポップアップの中のキー: 割り当てのキーを押すとグループを開くか実行する、`<esc>` で閉じる、`<bs>` で1段上へ、`<c-d>`/`<c-u>` でスクロール。`show({ keys = "<c-w>", loop = true })` の Hydra mode は `<esc>` を押すまで開いたまま。`show({ global = false })` でバッファローカルの割り当てだけを出す例が、README のインストールの例にある。
  - 出典: README.md L40-56, L388-408

## B5 En Croissant（GPL-3.0。コードは載せず、パスと事実だけを書く）

- B5-1 [確定] 取り込み: PGN ファイルを選び（ファイル選択の絞り込みは `pgn` と `pgn.zst`。取り込む側は拡張子 `bz2` と `zst` を展開して読む）、データベースの置き場の `<名前>.duckdb` に入れる。1回で複数のファイルを選べる。
  - 出典: franciscoBSalgueiro/en-croissant@8c4a1e45 src/components/databases/AddDatabase.tsx L70, L80, L165-176; src-tauri/src/db/mod.rs L253-300
- B5-2 [確定] データベースは SQLite ではなく DuckDB（`duckdb` クレート）。棋譜は `games` 表の1行で、列は event・site・round・fen・white・black・white_rating・black_rating・white_title・black_title・result・time_control・ply_count・utc_timestamp・movedata（指し手を aix の形式で圧縮した BLOB）・annotations・id。
  - 出典: src-tauri/Cargo.toml L72; src-tauri/src/db/init-database.sql L1-24; src-tauri/src/db/mod.rs L278
- B5-3 [確定] 以前の形式（SQLite）のデータベースは、ファイルの先頭が "SQLite format 3" かで見分ける。元のファイルを書き換えずに新しい形式へ写すコマンド `convert_legacy_database` がある。
  - 出典: src-tauri/src/db/legacy.rs L1, L27, L165; src-tauri/src/db/mod.rs L122
- B5-4 [確定] 局面の照合などに使う関数は、DuckDB の拡張 `aixchess` を接続ごとに読み込んで使う。拡張は別のリポジトリ franciscoBSalgueiro/aix の GitHub のリリース（既定は latest）から取る。
  - 出典: src-tauri/src/db/mod.rs L62-104, L229-251; scripts/prepare-aix-extension.mjs L10-19
- B5-5 [確定] 対局日の絞り込みは `utc_timestamp` 列を見る。この列は PGN の `UTCDate`（無ければ `Date`）と `UTCTime` から作る。
  - 出典: src-tauri/src/db/pgn.rs L84-88, L477-480; src-tauri/src/db/mod.rs L572-584
- B5-6 [確定] データベースの画面は Games・Players・Events の3つのタブ。
  - 出典: src/components/databases/DatabaseView.tsx L49-57; src/translation/en-US.json
- B5-7 [確定] Games タブで絞り込める項目（UI の文言）: Player 1 と Player 2（それぞれ横で White / Black / Any を選ぶ）、Player 1 ELO と Player 2 ELO（0〜3000、刻み 10 の範囲）、Tournament / Event、日付の From と To（入力欄の見本は YYYY-MM-DD）、Result（Any / White wins / Black wins / Draw）、Position（Advanced Search を開く）。
  - 出典: src/components/databases/GameFilters.tsx L160-319; src/components/databases/SideInput.tsx L18-22; src/translation/en-US.json
- B5-8 [確定] 条件の照合: 対局者は名前の完全一致（White / Black の指定どおりの列。Any なら白か黒のどちらか）、大会は event 列の完全一致、結果は result 列の完全一致、日付は From の日以上・To の翌日未満、レーティングは範囲の両端を含む。条件どうしは AND で結ぶ。
  - 出典: src-tauri/src/db/mod.rs L565-683, L772
- B5-9 [確定] 対局者と大会の入力欄は候補を出す。対局者は、入力が変わってから 100 ミリ秒後（その間に変われば取り直す）に、名前で探した上位 5 人をレーティングの高い順に出す。大会は対局数の多い順に 5 件。名前の探し方は、入力を英数字以外で区切った語のすべてが、小文字にして記号を空白に置き換えた名前に含まれること。
  - 出典: src/components/databases/PlayerSearchInput.tsx L33-56; src/components/databases/EventSearchInput.tsx L32-38; src-tauri/src/db/mod.rs L77-88, L873, L957
- B5-10 [確定] Games タブの一覧の列: white（名前の下にレーティング。0 なら "Unrated"）、black（同じ）、date（並べ替えできる）、result（"1/2" を "½" で出す）、event、ply_count（見出し "Plies"、並べ替えできる）、site。1ページの既定は 25 件、並びの既定は date の降順。行をダブルクリックすると分析のタブで開く。
  - 出典: src/components/databases/GameTable.tsx L107-123, L125-162, L170, L188-191
- B5-11 [確定] バックエンドが受ける並べ替えのキーは id・date（utc_timestamp）・whiteElo・blackElo・averageElo（両者の平均）・ply_count。
  - 出典: src-tauri/src/db/mod.rs L484-498, L685-703
- B5-12 [確定] 局面での検索は2種類: `exact`（FEN を渡し、拡張の関数 `matches_fen` で照合）と `scoutfish`（Scoutfish の JSON の問い合わせを `scoutfish_query` で照合）。局面の条件はほかの条件と AND で組み合わさる。
  - 出典: src-tauri/src/db/mod.rs L666-680, L772; src-tauri/src/db/search.rs L66-70, L280-330
- B5-13 [確定] aix の文書では、`matches_fen` は、対局中のどれかの局面が駒の配置・キャスリングの権利・手番・アンパッサンの升まで一致すれば真で、手数の数字は無視する。駒の配置だけを書いた sub-FEN で「少なくともその駒がある」局面に一致する `matches_subfen` も文書にあるが、En Croissant のこの版は呼んでいない。
  - 出典: franciscoBSalgueiro/aix@39513424 docs/functions.md L91-112; en-croissant@8c4a1e45 の src-tauri/src/（.rs 25本）と src/utils/ を `matches_subfen` と `subfen` で検索して0件
- B5-14 [推定] En Croissant のこの版の `exact` 検索も、B5-13 の aix の文書どおりに照合する。
  - 出典: En Croissant は aix の latest のリリースを取り、版を固定していない（scripts/prepare-aix-extension.mjs L12）。読んだ aix の版と、実際に読み込まれる版が同じかは見ていない
- B5-15 [確定] 分析盤の Database パネルで Local を選ぶと、盤の今の FEN（50 ミリ秒の debounce）を `exact` の局面検索に渡し、次の一手ごとの件数と白勝ち・引き分け・黒勝ちの数（Stats）と、一致した棋譜（Games）を出す。Options タブは、Games タブと同じ絞り込みを、局面の欄を隠して使う。参照先は Local / Lichess All / Lichess Masters から選ぶ。
  - 出典: src/components/panels/database/DatabasePanel.tsx L94-101, L112, L127-133, L206-208, L259-261; src/components/panels/database/options/LocalOptionsPanel.tsx L10-17; src-tauri/src/db/search.rs L73-80, L280-330
- B5-16 [確定] Advanced Search（Scoutfish の問い合わせを組む画面）の Query Mode は Simple（全ルールが同じ局面で一致）・Sequence（各段がこの順に、後のどこかで一致）・Streak（各段が連続する半手で一致）。ルールは Material・Imbalance・Sub-FEN・White Move・Black Move・Moved Piece(s)・Captured Piece(s)・Side to Move・Pass (any)。
  - 出典: src/components/databases/scoutfishQuery.ts L1-22, L82-92; src/components/databases/ScoutfishQueryModal.tsx L115-165
- B5-17 [確定] README の Features に "Absolute or partial position search in the database" とある。
  - 出典: README.md L31
- B5-18 [推定] README の "partial" は、Advanced Search の Sub-FEN などのルールで行う検索を指す。
  - 出典: この版の局面検索の種類が `exact` と `scoutfish` の2つだけ（B5-12）で、Sub-FEN がルールにある（B5-16）ことから推す。README にその対応は書いていない
- B5-19 [確定] Players タブは名前の検索と Min ELO / Max ELO で絞り、列は name と elo（どちらも並べ替えできる）。Events タブは名前の検索で絞り、列は name と games_count（見出しは Games、並べ替えできる）。
  - 出典: src/components/databases/PlayerTable.tsx L73, L95-116, L131-132; src/components/databases/TournamentTable.tsx L58, L77-78; src-tauri/src/db/mod.rs L829-843, L931-942
- B5-20 [確定] 絞り込みの欄の下に、全件数と、条件があるときは一致した件数（"matching"）を出す。"Clear filters" で条件を消す。
  - 出典: src/components/databases/GameFilters.tsx L436-466

## B6 Scid vs. PC と Scid

- B6-1 [確定] Scid vs. PC の検索は General（Header）・Current Board（盤面）・Material / Pattern・Move（指し手の並び）・CQL（Chess Query Language）。Search メニューにはほかに Player Finder・Tournament Finder・Load search file・Reset Filter・Negate filter・Filter to Last Move がある。
  - 出典: https://scidvspc.sourceforge.net/doc/Searches.htm の冒頭（Searches in Scid）; https://scidvspc.sourceforge.net/doc/Menus.htm の Search の節
- B6-2 [確定] 検索の結果は Filter を変えて表す。既定では Filter をリセットして（データベース全体から）探す。Filter に足す（Add）か、Filter を絞る（Restrict）も選べ、検索を重ねて組み立てられる。
  - 出典: Searches.htm の冒頭
- B6-3 [確定] Scid 本家の検索画面では、この選択の文言が "Operation on current filter:" と、"AND (Restrict filter)"・"OR (Add to filter)"・"IGNORE (Reset filter)"。
  - 出典: benini/scid@4a0d9356 tcl/search/search.tcl L26-41; tcl/lang/english.tcl（FilterOperation, FilterAnd, FilterOr, FilterIgnore）
- B6-4 [確定] Filter は今のデータベース（か PGN）から選んだ棋譜の集まりで、Game List は Filter の棋譜を出す。Filter から外す（Remove）のと削除（Delete の印を付け、Compact で消える）は別物で、外した棋譜は Reset で戻る。
  - 出典: https://scidvspc.sourceforge.net/doc/Filter.htm; https://scidvspc.sourceforge.net/doc/GameList.htm（The Game List, Filtered and Deleted Games）
- B6-5 [確定] Tree の Adjust-Filter は、今の局面に合う棋譜だけに Filter を変える（Game List の Moves 列は次の手になる）。外すと調整後の Filter が通常の Filter になり、Tree を閉じると Adjust-Filter を選ぶ前の Filter に戻る。
  - 出典: https://scidvspc.sourceforge.net/doc/Tree.htm（Adjust-Filter の段落）; GameList.htm（The Game List, Notes）
- B6-6 [確定] Filter Graph は、Filter の棋譜の傾向（日付・Elo・手数）をデータベース全体と比べて出す（Relative Filter Graph）か、Filter の件数を出す（Absolute Filter Graph）。
  - 出典: https://scidvspc.sourceforge.net/doc/Graphs.htm（Filter Graph Windows）
- B6-7 [確定] Database Switcher は開いている各データベースの名前と Filter の状態を出し、Switcher の中で別のデータベースへドラッグすると Filter の棋譜を写す。
  - 出典: https://scidvspc.sourceforge.net/doc/Switcher.htm; Filter.htm
- B6-8 [確定] Game List のクイック検索は `+` を AND に使える（例 "Kasparov+Karpov"）。Reset（Control+r）と Negate（Control+n）で Filter を戻す・反転する。列見出しの右クリックで列を足し・並べ替え、列見出しのクリックでデータベースそのものを並べ替える（元に戻せない）。
  - 出典: GameList.htm（The Game List, Sorting the Game List, Buttons, Other Features）
- B6-9 [確定] Header（General）検索は、指定した欄の全部が一致した棋譜を返す。名前の欄（White, Black, Event, Site, Round）は、大文字小文字と空白を無視した部分一致。二重引用符で囲むと `?`（1文字）と `*`（0文字以上）のワイルドカードで照合する（例: `"*USA"` で USA で終わる Site、`"1"` で Round 1 だけ）。色を問わないときは Ignore Colors。
  - 出典: Searches.htm（General (Header) Search）
- B6-10 [確定] Header 検索ではほかに、対局前のコメントと最終手のコメント（隠しコメントは除く）、Extra Tags（"Annotator" や "PlyCount" など。Value は任意で、数字で始まれば完全一致、それ以外は前方一致。White や Event などの通常のタグには使わない）、Flag Options（Game Properties・User Flags・Custom Flags）を指定できる。
  - 出典: Searches.htm（General (Header) Search）
- B6-11 [確定] Header 検索は PGN の本文のテキストも探せる（大文字小文字を区別、ワイルドカード無し、最大3つの語句をすべて含む）。遅いので他の条件で絞るよう書いてある。ECO で探すと ECO の無い棋譜は除く。冒頭の一覧は Header 検索の例として Players・Result・Date を挙げる。
  - 出典: Searches.htm（Searches in Scid, General (Header) Search）
- B6-12 [確定] Scid 本家のヘッダ検索の画面の欄: White / Black の名前とそれぞれの Rating の範囲、Ignore colors、Rating difference (White - Black) の範囲、白黒それぞれの FIDE の称号（gm, im, fm, none, wgm, wim, wfm, w）、Event・Site・Event の Date の範囲・Round、対局の Date の範囲（"-1Y" のボタン付き）、Result（1-0, 1/2-1/2, 0-1, * の各チェック）、Game length（half-moves の範囲）、Side to move at end of game、ECO code の範囲と "Games with no ECO?"、Game number の範囲、Variant（standard / 960）、"Annotated games only"、任意の Tag とその値（contains）、"PGN contains text"（3つ）。
  - 出典: benini/scid@4a0d9356 tcl/search/header.tcl L11, L111-470; 文言は tcl/lang/english.tcl
- B6-13 [確定] 同じ画面の "Find games with flags" は、StdStart・Promotions・Comments・Variations・Annotations・DeleteFlag・WhiteOpFlag・BlackOpFlag・MiddlegameFlag・EndgameFlag・NoveltyFlag・PawnFlag・TacticsFlag・KsideFlag・QsideFlag・BrilliancyFlag・BlunderFlag・UserFlag・CustomFlag1〜6（内部名）を、それぞれ Yes / No / Both で指定する。
  - 出典: tcl/search/header.tcl L16-21, L479-500
- B6-14 [確定] Scid 本家の同梱ヘルプは、ヘッダ検索を date・result・names・flags・ratings などヘッダに保存された情報の検索で、指し手を復号しなくてよいと書く。
  - 出典: benini/scid@4a0d9356 help/Searches.html（Search: Header）
- B6-15 [推定] benini/scid は Scid の開発者のリポジトリで、本家の置き場は SourceForge。
  - 出典: benini/scid の README.md が、ビルド手順で `https://git.code.sf.net/p/scid/code` を clone し、問題の報告先に SourceForge を挙げ、CI の名前が beninifulvio であることから推す
- B6-16 [確定] 盤面での検索（Current Board）は今の局面を含む棋譜を探し、キャスリングとアンパッサンの権利は無視する。種類は4つ: Exact（全マスが一致）、Pawns（ポーンの形が完全一致、他の駒はどこでも）、Files（各筋の白と黒のポーンの数が一致、他の駒はどこでも）、Material（駒とポーンはどこでも）。
  - 出典: Searches.htm（Current Board Searches）
- B6-17 [確定] Scid 本家のヘルプは、この4種はどれも駒の数（material）と手番が完全に同じことを一致の条件にすると書く。
  - 出典: benini/scid@4a0d9356 help/Searches.html（Search: Current Board）
- B6-18 [確定] 盤面での検索は Look in variations で変化手順も見る（遅くなる）。任意の局面は Edit → Setup Board で置いてから探す。局面・Tree・Material / Pattern の検索では、一致した棋譜を開くとその局面を出す（255 手目より後は除く）。検索の多くは本譜だけを見る。局面の検索は Tree の画面からもできる。
  - 出典: Searches.htm（Searches in Scid, Current Board Searches）
- B6-19 [確定] Material / Pattern 検索は、駒の種類ごとの最小・最大の数と、「f7 のビショップ」「f 筋のポーン」のような形を指定する。Scid vs. PC では最終局面だけを照合する Material 検索もできる。Move 検索は指し手の並びを入れて一致する局面を探し、`?` は任意の手（例 `Rh8 ? R1h7`）。
  - 出典: Searches.htm（Material / Pattern Searches, Move Searches）
- B6-20 [確定] Header と Material / Pattern の検索の設定は SearchOptions ファイル（.sso）に保存でき、Search → Load Search File で読み込む。
  - 出典: Searches.htm（Saving Search Settings）

## B7 lichess の棋譜の詳細検索

- B7-1 [確定] https://lichess.org/games/search のページは取れなかった。curl で取りに行くと HTTP 403 が返り、本文は "Just a moment... Enable JavaScript and cookies to continue" だった。
  - 出典: https://lichess.org/games/search（2026-11-29 に取得を試みた）
- B7-2 [判定不能] 実際のサイトの検索ページに出る欄が、下の lila の版（B7-5 から B7-7）と同じか。
  - 出典: ページが取れず（B7-1）、突き合わせられない。試したのは上の URL の取得だけ
- B7-3 [確定] lichess のサーバのソース（lila）では `/games/search` は `controllers.Search.index` に結びつく。
  - 出典: lichess-org/lila@92da3a13 conf/routes L20
- B7-4 [推定] 検索ページはログインか OAuth のトークンが要る。
  - 出典: `Search.index` が `AuthOrScopedBody` で包まれていることから推す（app/controllers/Search.scala L9）
- B7-5 [確定] lila の検索フォームの欄（画面の順と文言）: Players（ユーザー名を2つ）、White / Black、Winner、Loser（いずれも Players の2人から選ぶ欄で、初めは隠してある）、Rating（説明は "The average rating of both players"、From / To）、Opponent（Human / Computer）、A.I. level（level 1〜8、From / To）、Source、Variant、Mode（Casual / Rated）、Number of turns（From / To）、Duration（From / To）、Clock（Clock initial time, Clock increment）、Result（終局の種類から選ぶ）、Winner colour（White / Black）、Date（From / To、2011-01-01 から翌日まで）、Sort by、Analysis（"Only games where a computer analysis is available"）。
  - 出典: modules/gameSearch/src/main/GameSearchUi.scala L36-60, L146-148, L159-320; modules/gameSearch/src/main/GameSearchForm.scala L16-50; modules/gameSearch/src/main/FormHelpers.scala L51-87; translation/source/search.xml; translation/source/site.xml
- B7-6 [確定] Sort by で選べるのは Date・Number of turns・Rating と Descending・Ascending で、既定は Date の降順。
  - 出典: modules/gameSearch/src/main/Sorting.scala L9-20
- B7-7 [確定] White・Black・Winner・Loser は、Players に入れた2人のどちらかのときだけ条件に使い、それ以外の値は捨てる。
  - 出典: modules/gameSearch/src/main/GameSearchForm.scala L113-127
- B7-8 [推定] ページ送りは 100 ページまで。
  - 出典: app/controllers/Search.scala L12 の `Reasonable(page, Max(100))` から推す。`Reasonable` の定義は読んでいない

## 見つからなかったもの

- Scid vs. PC のヘッダ検索の画面の欄の全一覧。ヘルプ（Searches.htm の General (Header) Search の節、Index.htm、Menus.htm）には列挙が無く、文中に出る欄だけだった。Scid vs. PC のソースは、https://sourceforge.net/projects/scidvspc/files/source/scid_vs_pc-4.27.tgz/download・https://downloads.sourceforge.net/project/scidvspc/source/scid_vs_pc-4.27.tgz・https://master.dl.sourceforge.net/project/scidvspc/source/scid_vs_pc-4.27.tgz?viasf=1 のどれも HTML のページが返って取れず、コードの閲覧（https://sourceforge.net/p/scidvspc/code/HEAD/tree/）は HTTP 403。代わりに Scid 本家（benini/scid）の tcl/search/header.tcl を読んだ（B6-12、B6-13）。Scid vs. PC の画面が同じ欄かは見ていない。
- Scid 本家の公式サイト上のヘルプのページ。https://scid.sourceforge.net/ にヘルプへのリンクは無く（リンクは wiki・ダウンロード・doxygen だけ）、https://scid.sourceforge.net/help/Searches.html と https://scid.sourceforge.net/help/Searches.htm は HTTP 404。同梱のヘルプは benini/scid の help/ で読んだ。
- lichess の検索ページの実物（B7-1）。
- En Croissant の、"partial" という名前の局面検索の種類。この版の src-tauri/src/（.rs 25本）、src/components/databases/、src/components/panels/database/、src/utils/（.ts と .tsx で 68本）を "partial" で検索し、局面検索に関わるものは0件（`partial_cmp`、`PARTIAL_CONTENT`、`partialCoverage`、TypeScript の `Partial` だけ）。
- En Croissant からの `matches_subfen` の呼び出し。src-tauri/src/ と src/utils/ を `matches_subfen` と `subfen` で検索して0件。
- telescope の picker の `debounce` の既定値。lua/telescope/config.lua と doc/telescope.txt を "debounce" で検索して0件。
- which-key の `delay` の単位。README.md と doc/which-key.nvim.txt を "delay"・"ms"・"milli" で検索して記載なし。
- fzf の文書での "AND" という語。README.md の Search syntax の節と man/man1/fzf.1 の EXTENDED SEARCH MODE の節に無い（OR の例の説明の "and" だけ）。
- telescope-frecency の v2 の点数式の文書。doc/telescope-frecency.txt の導入の節は v1 の式のままで、v2 の式はコード（lua/frecency/v2/entry.lua）にしか無い。README の移行の節は "exponential decay" とだけ書く。

## 注記

- Scid についての一部の主張（B6-3、B6-12〜B6-15、B6-17）は、Scid vs. PC の公式ヘルプではなく、GitHub の benini/scid（Scid の開発者のリポジトリと推す。B6-15）のソースと同梱ヘルプから取った。
- lichess の欄（B7-3〜B7-8）は、ページが取れなかったので、サーバのソース（lila の HEAD）から取った。
