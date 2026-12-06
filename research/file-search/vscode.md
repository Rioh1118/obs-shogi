# VS Code と応答時間の目安の事実（取得日 2026-11-29）

主張は問いごとの節に、「ID・等級・主張」の行と、その下の「出典」の行（推定では「根拠」の行）で並べる。
等級は、[確定] が一次資料を開いて確認したもの、[推定] が状況証拠から推したもの（根拠を併記）、[判定不能] が探しても決着しなかったもの。

## 等級の件数

| 節 | 確定 | 推定 | 判定不能 |
| --- | --- | --- | --- |
| S 出典の版 | 4 | 1 | 0 |
| A1 Quick Open | 18 | 1 | 0 |
| A2 Command Palette | 12 | 0 | 0 |
| A3 ファイル横断の検索 | 16 | 0 | 0 |
| A4 エクスプローラ | 18 | 1 | 0 |
| A5 キー割り当て | 18 | 0 | 0 |
| A6 パンくず | 6 | 0 | 0 |
| A7 NN/g の3つの限界 | 5 | 0 | 0 |
| A8 RAIL と INP | 8 | 0 | 0 |
| 計 | 105 | 3 | 0 |

## 出典の一覧

出典の行では、ドキュメントをページの題で、ソースをコミットとパスで書く。

- VS Code のドキュメント（2026-11-29 に開いた。古い URL からは転送された）
  - User interface: https://code.visualstudio.com/docs/editing/getting-started/userinterface （`/docs/getstarted/userinterface` から転送）
  - Code Navigation: https://code.visualstudio.com/docs/editing/editingevolved
  - Basic editing: https://code.visualstudio.com/docs/editing/codebasics
  - Keyboard shortcuts（題は "Keyboard shortcuts for Visual Studio Code"）: https://code.visualstudio.com/docs/configure/keybindings （`/docs/getstarted/keybindings` から転送）
  - Tips and tricks（題は "Visual Studio Code tips and tricks"）: https://code.visualstudio.com/docs/editing/getting-started/tips-and-tricks （`/docs/getstarted/tips-and-tricks` から転送）
  - when clause contexts: https://code.visualstudio.com/api/references/when-clause-contexts
  - Default settings reference: https://code.visualstudio.com/docs/reference/default-settings
- VS Code のリリースノート（機能が入った版を示すのに使った）: `https://code.visualstudio.com/updates/v1_28`、`v1_41`、`v1_58`、`v1_70`、`v1_85`、`v1_86`
- VS Code のソース: microsoft/vscode の main のコミット `6d819674258f6de6e5c918cc58e8ebc1664e91df`。出典の行では `6d81967` と略し、パスはリポジトリ直下から書く。
- 応答時間の目安
  - NN/g: https://www.nngroup.com/articles/response-times-3-important-limits/
  - RAIL: https://web.dev/articles/rail
  - INP: https://web.dev/articles/inp

## S 出典の版

- **S-1** [確定] 出典に引いたドキュメント7ページ（出典の一覧の VS Code のドキュメント）は、ページ末尾と `<meta name="ms.date">` に 11/25/2026 を出す。
  - 出典: 各ページの HTML
- **S-2** [推定] S-1 の日付は、ページごとの更新日ではなく、サイトを作り直した日の可能性がある。
  - 根拠: 内容の違う7ページと Configure settings（https://code.visualstudio.com/docs/configure/settings ）の計8ページで `ms.date` がすべて同じ
- **S-3** [確定] ソースのコミット `6d81967` の日時は 2026-11-29T00:41:56Z で、package.json の version は 1.149.0。
  - 出典: GitHub API `repos/microsoft/vscode/commits/6d819674258f6de6e5c918cc58e8ebc1664e91df`、`6d81967` の `package.json`
- **S-4** [確定] 安定版の最新は 1.148。`https://code.visualstudio.com/updates` は `/updates/v1_148`（見出し "Visual Studio Code 1.148"）へ転送され、タグ `1.148.0` は `661626d0e72f97806550790a98fb87116c9db825`。
  - 出典: https://code.visualstudio.com/updates 、`git ls-remote` のタグ一覧
- **S-5** [確定] 出典に引いた `6d81967` のファイル58個を、タグ 1.148.0 の同じファイルと突き合わせた。44個は同一。差分のあった14個も、引いた値と処理は 1.148.0 に同じ形である。
  - 出典: `1.148.0` と `6d81967` の diff

## A1 Quick Open（Go to File）

- **A1-1** [確定] 既定キーは、mac が ⌘P、Windows・Linux が Ctrl+P。
  - 出典: User interface「Command Palette」、Code Navigation「Quick file navigation」
- **A1-2** [確定] コマンドは `workbench.action.quickOpen`（表示名 "Go to File..."）。割り当ては primary が `CtrlCmd+P`。Windows・Linux にだけ secondary の `Ctrl+E` があり、mac に secondary は無い。
  - 出典: `6d81967` の `src/vs/workbench/browser/actions/quickAccessActions.ts`（`globalQuickAccessKeybinding`、`QuickAccessAction`）
- **A1-3** [確定] 1語の当て方: 打った文字が同じ順に現れれば、間が空いていても当たる。まずファイル名で当て、当たらなければ「フォルダの相対パス + 区切り + ファイル名」で当てるので、フォルダ名にも当たる。入力に区切り文字（`/` か `\`）があるときは、ファイル名だけの当て方を飛ばして相対パスで当てる。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`（`getAdditionalPicks` が `scoreItemFuzzy(..., true, ...)` を呼ぶ。`createAnythingPick` の description は `labelService.getUriLabel(dirname(resource), { relative: true })`）、`src/vs/base/common/fuzzyScorer.ts`（`doScoreItemFuzzy`、`doScoreItemFuzzySingle`）
- **A1-4** [確定] ファイルの結果の並び: (1) 入力がファイルの絶対パスと一致した行、(2) ファイル名で当たった行（得点の高い順。ファイル名の先頭から当たると基礎点が高い。同点なら短いファイル名が上）、(3) パスで当たった行（得点順）。
  - 出典: `6d81967` の `src/vs/base/common/fuzzyScorer.ts`（`compareItemScores` のコメント 1.〜3.、`PATH_IDENTITY_SCORE`、`LABEL_PREFIX_SCORE_THRESHOLD`、`LABEL_SCORE_THRESHOLD`）
- **A1-5** [確定] 入力は空白で複数の語に分かれ、すべての語が当たった行だけが残る。語を `"` で囲むと、その語はあいまい一致を使わず、連続した一致だけになる。
  - 出典: `6d81967` の `src/vs/base/common/fuzzyScorer.ts`（`prepareQuery`、`MULTIPLE_QUERY_VALUES_SEPARATOR = ' '`、`IPreparedQueryPiece.expectContiguousMatch` の doc、`doScoreItemFuzzyMultiple`）
- **A1-6** [確定] デスクトップ版の検索バックエンドは、ワークスペースのファイル一覧を `rg --files` で取り、相対パスに打った文字が同じ順に含まれるか（大文字小文字は無視）で候補を絞る（`fuzzyContains`）。今の入力が以前の入力で始まる（絞り込んでいる）ときは、以前の結果のキャッシュから絞る。
  - 出典: `6d81967` の `src/vs/workbench/services/search/node/ripgrepFileSearch.ts`（`spawnRipgrepCmd` の args に `'--files'`）、`src/vs/workbench/services/search/node/fileSearch.ts`（`isFileMatch`）、`src/vs/workbench/services/search/common/search.ts`（`isFilePatternMatch`）、`src/vs/base/common/strings.ts`（`fuzzyContains`）、`src/vs/workbench/services/search/node/rawSearchService.ts`（`getResultsFromCache`）
- **A1-7** [確定] 結果は、区切り「recently opened」の下に開いた履歴、その後に区切り「file results」の下にワークスペースのファイルが並ぶ（`search.quickOpen.includeSymbols` が true なら、区切りは「file and symbol results」）。履歴に出た行は、ファイルの結果から除く。⌘P / Ctrl+P で開く `workbench.action.quickOpen`（題は "Go to File..."）では、何も打っていないときは履歴だけを出す。コマンドセンターから開く `workbench.action.quickOpenWithModes`（題は "Quick Open"）は `includeHelp: true` を渡すので、何も打っていないときは履歴の前に、ほかの探し方（コマンドの実行など）へ移る項目も出す。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`（`doGetPicks` の L560-561、`getEditorHistoryPicks`、入力が空なら `[]` を返す `getFilePicks`、`getHelpPicks`）、`src/vs/workbench/browser/actions/quickAccessActions.ts` L125-196
- **A1-8** [確定] 1.28 のリリースノートは、既定では最近開いたファイルが検索の先頭に、ワークスペースの他のファイルがその下に出ると書いている（`search.quickOpen.includeHistory` を入れた版）。
  - 出典: https://code.visualstudio.com/updates/v1_28 「Exclude recently opened files from Quick Open」
- **A1-9** [確定] `search.quickOpen.includeHistory` の既定値は true（説明 "Whether to include results from recently opened files in the file results for Quick Open."）。`agentsWindow` 向けの既定値は false。false のときは、何か打つと履歴の行を出さない。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/search.contribution.ts`、`src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`（`getEditorHistoryPicks`）
- **A1-10** [確定] 打っている間の履歴の行は、入力に区切り文字が無ければファイル名だけで当てる。並びは `search.quickOpen.history.filterSortOrder` で決まる。既定の `default` は入力との関連度順、`recency` は開いた新しい順。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/search.contribution.ts`（enumDescriptions）、`src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`（`labelOnlyEditorHistoryPickAccessor`）
- **A1-11** [確定] 履歴（Recently Opened Editor）は最大200件で、再起動をまたいで保存される。
  - 出典: `6d81967` の `src/vs/workbench/services/history/browser/historyService.ts`（`//#region Go to: Recently Opened Editor (limit: 200, persisted)`、`MAX_HISTORY_ITEMS = 200`）
- **A1-12** [確定] ファイルの結果は最大512件（`MAX_RESULTS = 512`）。`search.quickOpen.includeSymbols` の既定値は false。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`（`getAdditionalPicks` の `top(...)`）、`src/vs/workbench/contrib/search/browser/search.contribution.ts`
- **A1-13** [確定] 待ち時間: Quick Open を開くたびに、ワークスペースのファイル一覧のキャッシュを作り始める。キャッシュが読み終わる前は、打鍵から200 ms 待って検索する（`TYPING_SEARCH_DELAY = 200`）。履歴の行は、ファイル検索の結果を最大200 ms 待ってから出し、それまでに結果が来れば一度にまとめて出す。結果を待つ間は `picker.busy` を true にする。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`（`pickState.set` の `createFileQueryCache`、`fileQueryDelayer`、`mergeDelay` に渡す `SYMBOL_PICKS_MERGE_DELAY = 200`）、`src/vs/platform/quickinput/browser/pickerQuickAccess.ts`（`applyFastAndSlowPicks`）
- **A1-14** [確定] `workbench.editor.enablePreviewFromQuickOpen` は、Quick Open から開いたエディタを preview editor（タブ名が斜体で、次に preview で開くエディタに置き換えられる）にするかの設定。既定値は false。`workbench.editor.showTabs` が `multiple` でないときは無視される。説明文は "When enabled, hold Ctrl before selection to open an editor as a non-preview." と書く。`workbench.editor.enablePreview`（既定 true）が false のときも preview にならない。
  - 出典: `6d81967` の `src/vs/workbench/browser/workbench.contribution.ts`、`src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`（`openEditorPinned: !editorConfig?.enablePreviewFromQuickOpen || !editorConfig?.enablePreview`）、User interface「Preview mode」
- **A1-15** [確定] 選んでいる行が変わったとき、Quick Open の `onDidChangeActive` が処理するのは、`@` で入るエディタ内シンボルの行の装飾と表示位置合わせだけ。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/anythingQuickAccess.ts`（`provide` の中の `picker.onDidChangeActive`、`decorateAndRevealSymbolRange`）
- **A1-16** [推定] ファイルの行の選択を動かすだけでは、そのファイルはエディタに開かれない。
  - 根拠: A1-15 と、`6d81967` の `src/vs/platform/quickinput/browser/pickerQuickAccess.ts` に `onDidChangeActive` が無いこと。実機では試していない
- **A1-17** [確定] 右矢印キーで、選んでいるファイルを背景で開き、Quick Open を開いたまま次を選べる。ソースでは、入力欄にフォーカスが無いか、カーソルが入力の末尾にあるときに効く（`quickInput.acceptInBackground`）。
  - 出典: Tips and tricks「Open multiple files from Quick Open」、`6d81967` の `src/vs/platform/quickinput/browser/quickInputActions.ts`
- **A1-18** [確定] Quick Open のキーを繰り返し押すと、最近開いたファイルを順に巡れる。
  - 出典: Tips and tricks「Navigate between recently opened files」
- **A1-19** [確定] `workbench.quickOpen.preserveInput`（前回の入力を戻す）の既定値は false、`workbench.quickOpen.closeOnFocusLost` の既定値は true。
  - 出典: `6d81967` の `src/vs/workbench/browser/workbench.contribution.ts`

## A2 Command Palette

- **A2-1** [確定] 既定キーは、mac が ⇧⌘P、Windows・Linux が Ctrl+Shift+P。
  - 出典: User interface「Command Palette」、Tips and tricks「Command Palette」
- **A2-2** [確定] コマンドは `workbench.action.showCommands`（表示名 "Show All Commands"）。primary は `CtrlCmd+Shift+P`（Firefox 上の web 版では primary なし）、secondary は F1。
  - 出典: `6d81967` の `src/vs/workbench/contrib/quickaccess/browser/commandsQuickAccess.ts`（`ShowAllCommandsAction`）
- **A2-3** [確定] Command Palette は、各コマンドの横に既定の割り当てキーを出す。
  - 出典: Tips and tricks「Default keyboard shortcuts」
- **A2-4** [確定] ソースでは、各行に `keybindingService.lookupKeybinding(commandId)` の結果を持たせ、一覧の行がそれを `KeybindingLabel` で描く。各行には歯車のボタン（tooltip "Configure Keybinding"）があり、押すと Keyboard Shortcuts エディタを `@command:<コマンド ID>` で絞って開く。
  - 出典: `6d81967` の `src/vs/platform/quickinput/browser/commandsQuickAccess.ts`（`toCommandPick`）、`src/vs/platform/quickinput/browser/quickInputList.ts`、`src/vs/workbench/contrib/quickaccess/browser/commandsQuickAccess.ts`（`getCommandPicks`）、`src/vs/workbench/services/preferences/browser/keybindingsEditorModel.ts`（`createKeybindingCommandQuery`）
- **A2-5** [確定] `workbench.commandPalette.history` は、Command Palette の履歴に残す最近使ったコマンドの数で、既定値は50。0で履歴を切る。
  - 出典: `6d81967` の `src/vs/workbench/browser/workbench.contribution.ts`、`src/vs/platform/quickinput/browser/commandsQuickAccess.ts`（`DEFAULT_COMMANDS_HISTORY_LENGTH = 50`）
- **A2-6** [確定] 並び: 履歴にあるコマンドを、新しく使った順に先頭へ置く（区切り「recently used」）。その後に履歴に無いコマンドを置く（区切り「other commands」）。履歴に無いものどうしは Developer カテゴリを後ろにし、残りを表示名の辞書順に並べる。実験的設定 `workbench.commandPalette.experimental.suggestCommands`（既定 false）を有効にすると、区切り「commonly used」も入る。履歴の行には「Remove from Recently Used」のボタンが付き、履歴全体は「Clear Command History」コマンドで消せる。
  - 出典: `6d81967` の `src/vs/platform/quickinput/browser/commandsQuickAccess.ts`（`getPicks` の並べ替えと区切り）、`src/vs/workbench/contrib/quickaccess/browser/commandsQuickAccess.ts`（`ClearCommandHistoryAction`）、`src/vs/workbench/browser/workbench.contribution.ts`
- **A2-7** [確定] 絞り込み: 入力が表示名か英語の別名に、連続した部分文字列として含まれるか、各単語の頭に当たれば残す（ソースのコメントの例: "gp" や "g p" が "Git: Pull" に当たる）。入力がコマンド ID と完全に同じ行も残す。3文字以上なら tf-idf で近いコマンドも加え、区切り「similar commands」の下に置く。
  - 出典: `6d81967` の `src/vs/platform/quickinput/browser/commandsQuickAccess.ts`（`WORD_FILTER = or(matchesBaseContiguousSubString, matchesWords)`、tf-idf の分岐）、`src/vs/base/common/filters.ts`（`matchesWords` の前のコメント）
- **A2-8** [確定] `workbench.commandPalette.preserveInput` の既定値は false（前回の入力を戻さない）。
  - 出典: `6d81967` の `src/vs/workbench/browser/workbench.contribution.ts`
- **A2-9** [確定] モードの切り替えの仕組み: Quick Open は、入力の先頭の文字列（prefix）ごとに provider を登録する。入力が変わるたびに、入力がその prefix で始まる provider を探し、長い prefix を優先する（ソースのコメントの例: `ext` より `ext install`）。provider が変わったら picker を作り直す。prefix が空の provider（ファイルを開く）が既定。
  - 出典: `6d81967` の `src/vs/platform/quickinput/common/quickAccess.ts`（`registerQuickAccessProvider` の並べ替え、`getQuickAccessProvider`）、`src/vs/platform/quickinput/browser/quickAccess.ts`（`picker.onDidChangeValue`）
- **A2-10** [確定] Command Palette のキーは、Quick Open を prefix `>` を入れた状態で開く操作。
  - 出典: `6d81967` の `src/vs/workbench/contrib/quickaccess/browser/commandsQuickAccess.ts`（`ShowAllCommandsAction.run` が `quickAccess.show(CommandsQuickAccessProvider.PREFIX)` を呼ぶ）、`src/vs/platform/quickinput/browser/commandsQuickAccess.ts`（`PREFIX = '>'`）
- **A2-11** [確定] 登録されている prefix: `>`（コマンド）、`?`（ヘルプ）、`:`（行へ移動）、`::`（文字位置へ移動）、`@`（エディタ内のシンボル。`@:` で種類ごとにまとめる）、`#`（ワークスペースのシンボル）、`%`（全文検索）、`view `、`edt `、`edt active `、`edt mru `、`term `、`task `、`debug `、`debug consoles `、`ext `、`ext install `、`issue `（デスクトップ版で、設定によって登録）、`mcpr `。
  - 出典: `6d81967` の各 `PREFIX`（`src/vs/platform/quickinput/browser/helpQuickAccess.ts`、`src/vs/editor/contrib/quickAccess/browser/gotoLineQuickAccess.ts`、`src/vs/editor/contrib/quickAccess/browser/gotoSymbolQuickAccess.ts`、`src/vs/workbench/contrib/search/browser/symbolsQuickAccess.ts`、`src/vs/workbench/contrib/search/browser/quickTextSearch/textSearchQuickAccess.ts`、`src/vs/workbench/contrib/quickaccess/browser/viewQuickAccess.ts`、`src/vs/workbench/browser/parts/editor/editorQuickAccess.ts`、`src/vs/workbench/contrib/terminalContrib/quickAccess/browser/terminalQuickAccess.ts`、`src/vs/workbench/contrib/tasks/browser/tasksQuickAccess.ts`、`src/vs/workbench/contrib/debug/browser/debugCommands.ts`、`src/vs/workbench/contrib/extensions/browser/extensionsQuickAccess.ts`、`src/vs/workbench/contrib/issue/browser/issueQuickAccess.ts`、`src/vs/workbench/contrib/mcp/browser/mcpResourceQuickAccess.ts`）、Tips and tricks「Go to Symbol in File」
- **A2-12** [確定] ドキュメントの説明: 入力欄に `?` を打つと、Command Palette から実行できるものの一覧が出る。`edt` や `term` の後に空白を打つと一覧が出る。
  - 出典: User interface「Command Palette」、Tips and tricks「Quick Open」

## A3 ファイル横断の検索（Search ビュー）

- **A3-1** [確定] 既定キーは、mac が ⇧⌘F、Windows・Linux が Ctrl+Shift+F。
  - 出典: Basic editing「Search across files」
- **A3-2** [確定] ソースでは、このキーで Search ビューの検索を始めるコマンドは `workbench.action.findInFiles`（"Find in Files"、when の指定なし）。検索する場所は `search.mode` で決まり、既定の `view` は Search ビュー（パネルかサイドバー）。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/searchActionsFind.ts`、`src/vs/workbench/contrib/search/browser/search.contribution.ts`（`search.mode`）
- **A3-3** [確定] 検索結果は、当たりを含むファイルごとにまとまり、ファイルごとの当たりの数と場所が出る。ファイルを展開すると、そのファイルの当たりの一覧が見える。当たりを1回クリックするとエディタに出る。
  - 出典: Basic editing「Search across files」
- **A3-4** [確定] 結果の表示の設定: `search.defaultViewMode` は `list`（既定）と `tree`。`search.collapseResults` の既定値は `alwaysExpand`（`auto` は当たりが10件未満のファイルを展開する）。`search.sortOrder` の既定 `default` は、フォルダ名とファイル名の辞書順。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/search.contribution.ts`、`src/vs/workbench/contrib/search/browser/search.common.contribution.ts`、`src/vs/workbench/services/search/common/search.ts`（`ViewMode`）
- **A3-5** [確定] 検索欄の切り替えは3つで、表示名は "Match Case"、"Match Whole Word"、"Use Regular Expression"。Search ビューにフォーカスがあるとき、mac は ⌥⌘C・⌥⌘W・⌥⌘R、Windows・Linux は Alt+C・Alt+W・Alt+R で切り替わる（コマンド `toggleSearchCaseSensitive`・`toggleSearchWholeWord`・`toggleSearchRegex`）。mac の Match Case は、結果のファイルかフォルダの行にフォーカスがあるときは効かない。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/searchWidget.ts`（`showCommonFindToggles: true`）、`src/vs/base/browser/ui/findinput/findInputToggles.ts`、`src/vs/workbench/contrib/search/browser/searchActionsNav.ts`、`src/vs/editor/contrib/find/browser/findModel.ts`（`ToggleCaseSensitiveKeybinding` など）
- **A3-6** [確定] ドキュメントの説明: 検索欄で正規表現が使える。検索欄の下の右にある「…」（Toggle Search Details、mac ⇧⌘J、Windows・Linux Ctrl+Shift+J）で詳細の欄を出す。
  - 出典: Basic editing「Search across files」
- **A3-7** [確定] 詳細の欄は、含めるファイル（"files to include"）と除外するファイル（"files to exclude"）の2つ。`,` で複数の pattern を区切り、glob が使え、Search ビューでは先頭の `**` が補われる。除外の欄の切り替え "Use Exclude Settings and Ignore Files" で、`.gitignore` と `files.exclude`・`search.exclude` を効かせるかを切り替える。含める欄には、変更のあるファイルだけに絞る切り替え（"Search only in Changed Files (Source Control)"）と、開いているエディタだけに絞る切り替え（"Search only in Open Editors"）がある。
  - 出典: Basic editing「Advanced search options」、`6d81967` の `src/vs/workbench/contrib/search/browser/searchView.ts`（`searchScope.includes`、`searchScope.excludes`）、`src/vs/workbench/contrib/search/browser/patternInputWidget.ts`
- **A3-8** [確定] `search.searchOnType` の既定値は true（"Search all files as you type."）。`search.searchOnTypeDebouncePeriod` の既定値は300（打ってから検索を始めるまでのミリ秒）。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/search.common.contribution.ts`
- **A3-9** [確定] 正規表現を有効にして打っているときは、キーボードの文字を並べた文字列にその式が当たる数で、待ちを伸ばす（50未満で1倍、100未満で5倍、それ以上で10倍）。正規表現として解釈できない入力では、打っている間の検索を始めない。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/searchWidget.ts`（`onSearchInputChanged`）
- **A3-10** [確定] 打つたびの検索は 1.41 で入り、既定の待ちは300 ms と書かれている。
  - 出典: https://code.visualstudio.com/updates/v1_41 「Update search results as you type」
- **A3-11** [確定] `search.maxResults` の既定値は20000（`DEFAULT_MAX_SEARCH_RESULTS`）。`null` で上限なし。上限に当たると "The result set only contains a subset of all matches. Be more specific in your search to narrow down the results." を出す。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/search.common.contribution.ts`、`src/vs/workbench/services/search/common/search.ts`、`src/vs/workbench/contrib/search/browser/searchView.ts`（`searchMaxResultsWarning`）
- **A3-12** [確定] 1.58 のリリースノートは、`search.maxResults` を新しく入れ、既定を10,000から20,000に上げたと書いている。
  - 出典: https://code.visualstudio.com/updates/v1_58 「Search max results setting」
- **A3-13** [確定] ドキュメントは、ワークスペースの検索に ripgrep（`rg`）を使うと書いている。
  - 出典: Basic editing「Troubleshoot search performance and excessive ripgrep processes」「Why is search slow or consuming excessive CPU?」
- **A3-14** [確定] ソースでは、デスクトップ版の全文検索が `rg` のプロセスを起動する（`cp.spawn(resolvedRgDiskPath, rgArgs, { cwd })`）。`rg` の実体は、依存パッケージ `@vscode/ripgrep-universal`（package.json では `^1.18.0`）から取る。
  - 出典: `6d81967` の `src/vs/workbench/services/search/node/ripgrepTextSearchEngine.ts`、`src/vs/base/node/ripgrep.ts`、`package.json`
- **A3-15** [確定] 関連の既定値: `search.useIgnoreFiles` は true、`search.followSymlinks` は true、`search.smartCase` は false、`search.ripgrep.maxThreads` は0（エンジンが決める）、`search.exclude` は `**/node_modules`・`**/bower_components`・`**/*.code-search`。
  - 出典: `6d81967` の `src/vs/workbench/contrib/search/browser/search.common.contribution.ts`
- **A3-16** [確定] Command Palette の "Search: Quick Search" で、全文検索を Quick Open の中で行える（prefix `%`）。
  - 出典: Basic editing「Search across files」、`6d81967` の `src/vs/workbench/contrib/search/browser/quickTextSearch/textSearchQuickAccess.ts`（`TEXT_SEARCH_QUICK_ACCESS_PREFIX = '%'`）

## A4 エクスプローラ（ファイルツリー）

- **A4-1** [確定] `explorer.compactFolders` は、子が1つだけのフォルダを1つの行にまとめて出すかの設定（説明 "In such a form, single child folders will be compressed in a combined tree element. Useful for Java package structures, for example."）。既定値は true。
  - 出典: `6d81967` の `src/vs/workbench/contrib/files/browser/files.contribution.ts`
- **A4-2** [確定] compact folders は 1.41 で Explorer に入り、既定で有効と書かれている。
  - 出典: https://code.visualstudio.com/updates/v1_41 「Compact folders in Explorer」
- **A4-3** [確定] `workbench.tree.enableStickyScroll`（ツリーの sticky scroll）の既定値は true。固定して出す要素の数 `workbench.tree.stickyScrollMaxItemCount` の既定値は7（最小1）。
  - 出典: `6d81967` の `src/vs/platform/list/browser/listService.ts`
- **A4-4** [確定] 1.85（November 2023）のリリースノートの Preview Features に入り、`workbench.tree.enableStickyScroll: true` で有効にすると書かれている。sticky の領域は、ビューの高さの40%まで。
  - 出典: https://code.visualstudio.com/updates/v1_85 「Sticky Scroll in trees」
- **A4-5** [確定] タグ 1.85.0 のソースでは、既定値が `typeof product.quality === 'string' && product.quality !== 'stable'`（コメント "only enable as default in insiders"）で、安定版では false。タグ 1.86.0 で `default: true`。1.86（January 2024）のリリースノートでは、Preview でない節に載る。
  - 出典: タグ 1.85.0（`af28b32d7e553898b2a91af498b1fb666fdebe0c`）とタグ 1.86.0（`f5442d1f9fcdc7ce89a34c6e52a11ba44e47b423`）の `src/vs/platform/list/browser/listService.ts`、https://code.visualstudio.com/updates/v1_86 「Sticky Scroll in tree views」
- **A4-6** [確定] sticky の要素を選ぶと、ツリーのその要素へ飛ぶ。親の要素の山形の印（chevron）を押すと、その子をすべて隠す。
  - 出典: https://code.visualstudio.com/updates/v1_86 「Sticky Scroll in tree views」
- **A4-7** [確定] ツリーの中の検索: Explorer にフォーカスがある状態で、mac は ⌥⌘F、Windows・Linux は Ctrl+Alt+F で Find control を開き、ファイル名かフォルダ名の一部を打つ。VS Code のすべてのツリービューで使える。
  - 出典: User interface「Advanced tree navigation」
- **A4-8** [確定] ソースではコマンド `list.find`。primary は `CtrlCmd+Alt+F`、secondary は F3。リストにフォーカスがあり、そのリストが find に対応しているときに効く（`RawWorkbenchListFocusContextKey` と `WorkbenchListSupportsFind`）。Escape で閉じる（`list.closeFind`）。ツリーの Find control は 1.70（July 2022）で入った。
  - 出典: `6d81967` の `src/vs/workbench/browser/actions/listCommands.ts`、https://code.visualstudio.com/updates/v1_70 「Tree find control」
- **A4-9** [確定] Find control の Filter ボタンで、強調（highlighting）と絞り込み（filtering）の2つのモードを切り替える。下矢印で最初の一致へ移り、続けて次の一致へ進む。強調のモードでは、一致を含むフォルダにバッジが出る。Fuzzy Match ボタンで、完全一致とあいまい一致を切り替える。
  - 出典: User interface「Advanced tree navigation」
- **A4-10** [確定] `workbench.list.defaultFindMode` は `highlight`（既定。"Highlight elements when searching. Further up and down navigation will traverse only the highlighted elements."）と `filter`（"Filter elements when searching."）。`workbench.list.defaultFindMatchType` は `fuzzy`（既定）と `contiguous`。
  - 出典: `6d81967` の `src/vs/platform/list/browser/listService.ts`
- **A4-11** [確定] Explorer の Find control は、強調と絞り込みのどちらのモードでも、展開していないフォルダを含めたワークスペース全体を、検索サービスのファイル検索で探す（ファイルの側は最大512件）。上限に当たると "The result set only contains a subset of all matches. Be more specific in your search to narrow down the results." を出す。750 ms を超えると Explorer に進捗を出す。
  - 出典: `6d81967` の `src/vs/workbench/contrib/files/browser/views/explorerViewer.ts`（`ExplorerFindProvider` の `find`・`doFind`・`doHighlightFind`・`doFilterFind`・`searchInWorkspace`）
- **A4-12** [確定] `workbench.list.typeNavigationMode` は `automatic`（既定）と `trigger`。`trigger` では、`list.triggerTypeNavigation` コマンドを実行してから打鍵での移動が始まる。このコマンドに既定のキーは無い。
  - 出典: `6d81967` の `src/vs/platform/list/browser/listService.ts`（markdownDescription）、`src/vs/workbench/browser/actions/listCommands.ts`（keybinding を付けずに `CommandsRegistry.registerCommand` で登録）
- **A4-13** [確定] 打鍵での移動（type navigation）: 入力欄の外で、リストかツリーに印字できる文字を打つと、打った文字をつないだ語で行を探す。最初の1文字ではフォーカスの次の行から、続く文字では今の行から順に探し、ラベルがその語で始まる最初の行へフォーカスを移して、見える位置まで動かす。最後の打鍵から800 ms たつと語を捨てる。
  - 出典: `6d81967` の `src/vs/base/browser/ui/list/listWidget.ts`（`TypeNavigationController` の `enable`・`onInput`）
- **A4-14** [確定] オプション `typeNavigationEnabled` を立てたリストだけは、前方一致に加えて、連続したあいまい一致でも移る。`src/vs` でこれを設定しているのは `actionList.ts`・`notebookDiffEditor.ts`・`notebookEditorWidget.ts` の3か所。
  - 出典: `6d81967` の `src/vs/base/browser/ui/list/listWidget.ts`（`onInput`）、`src/vs` を `typeNavigationEnabled` で grep
- **A4-15** [推定] Explorer の打鍵での移動は、前方一致だけで当たる。
  - 根拠: A4-14 の3か所に Explorer が無く、`typeNavigationEnabled` が無いときは前方一致の分岐に入る（`listWidget.ts` の `onInput`）。実機では試していない
- **A4-16** [確定] 旧設定 `workbench.list.keyboardNavigation`（`simple`・`highlight`・`filter`）は非推奨で、`workbench.list.defaultFindMode` と `workbench.list.typeNavigationMode` に置き換わった。
  - 出典: `6d81967` の `src/vs/platform/list/browser/listService.ts`（deprecationMessage）
- **A4-17** [確定] `explorer.autoReveal` は、ファイルを開いたときに、Explorer がそのファイルを見える位置に出して選ぶかの設定。値は true（既定。"Files will be revealed and selected."）、false、`focusNoScroll`（"Files will not be scrolled into view, but will still be focused."）。除外は `explorer.autoRevealExclude`（既定 `**/node_modules`・`**/bower_components`）。
  - 出典: `6d81967` の `src/vs/workbench/contrib/files/browser/files.contribution.ts`
- **A4-18** [確定] `explorer.sortOrder` の値は6つ: `default`（既定。名前順でフォルダが先）、`mixed`（名前順でファイルとフォルダを混ぜる）、`filesFirst`（名前順でファイルが先）、`type`（拡張子でまとめてから名前順、フォルダが先）、`modified`（最終更新日の新しい順、フォルダが先）、`foldersNestsFiles`（名前順でフォルダが先、入れ子の子を持つファイルを他のファイルより先）。関連に `explorer.sortOrderLexicographicOptions`（既定 `default`）と `explorer.sortOrderReverse`（既定 false）。
  - 出典: `6d81967` の `src/vs/workbench/contrib/files/browser/files.contribution.ts`、`src/vs/workbench/contrib/files/common/files.ts`（`SortOrder`）
- **A4-19** [確定] `workbench.tree.indent` はツリーの字下げ（ピクセル）で、既定値は8、範囲は4〜40。`workbench.tree.renderIndentGuides` の既定値は `onHover`。
  - 出典: `6d81967` の `src/vs/platform/list/browser/listService.ts`

## A5 キー割り当て

- **A5-1** [確定] Keyboard Shortcuts エディタは、File > Preferences > Keyboard Shortcuts か、コマンド "Preferences: Open Keyboard Shortcuts"（mac ⌘K ⌘S、Windows・Linux Ctrl+K Ctrl+S）で開く。既定では、エディタ領域の上に modal overlay で開く。
  - 出典: Keyboard shortcuts「Keyboard Shortcuts editor」
- **A5-2** [確定] ソースではコマンド `workbench.action.openGlobalKeybindings`、割り当ては `KeyChord(CtrlCmd+K, CtrlCmd+S)`。
  - 出典: `6d81967` の `src/vs/workbench/contrib/preferences/browser/preferences.contribution.ts`
- **A5-3** [確定] 一覧には、割り当てのあるコマンドも無いコマンドも出る。検索欄にコマンドか割り当てキーを入れて絞る。キーで絞ると、そのキーに割り当てたコマンドが分かる。
  - 出典: Keyboard shortcuts「Keyboard Shortcuts editor」「How can I find out what command is bound to a specific key?」
- **A5-4** [確定] ソースでは、検索の文字列を、コマンド ID、コマンドの表示名と既定の表示名、Source、When、割り当てキー、拡張の ID と名前に当てる。`@command:`、`@source:`（`user`・`default`・`system`・`extension`）、`@ext:`、`@keybinding:` の指定も使える。
  - 出典: `6d81967` の `src/vs/workbench/services/preferences/browser/keybindingsEditorModel.ts`（`fetch`、`filterByText`、`COMMAND_REGEX`・`SOURCE_REGEX`・`EXTENSION_REGEX`・`KEYBINDING_REGEX`）
- **A5-5** [確定] Record Keys: 検索欄の操作に "Record Keys" の切り替えがあり、検索欄にフォーカスがあるとき、mac は ⌥⌘K、Windows・Linux は Alt+K で切り替わる（コマンド `keybindings.editor.recordSearchKeys`）。記録中は検索欄に "Recording Keys. Press Escape to exit" と出て、"Recording Keys" のバッジが付く。押したキーは、2打の組み合わせも含め、keybindings.json の綴りを `"` で囲んだ形で検索欄に入る。
  - 出典: `6d81967` の `src/vs/workbench/contrib/preferences/browser/keybindingsEditor.ts`（`recordKeysAction`、`keybindingsSearchPlaceholder`、`recordingBadge`、`quoteRecordedKeys: true`）、`src/vs/workbench/contrib/preferences/browser/keybindingWidgets.ts`、`src/vs/workbench/contrib/preferences/browser/preferences.contribution.ts`
- **A5-6** [確定] 割り当ての衝突: 一覧の行を右クリックして "Show Same Keybindings" を選ぶと、同じキーを持つ行をすべて出す。
  - 出典: Keyboard shortcuts「Detecting keyboard shortcut conflicts」
- **A5-7** [確定] ソースでは、"Show Same Keybindings"（`keybindings.editor.showConflicts`）は検索欄に `"<そのキー>"` を入れる。割り当てを変える小窓（"Press desired key combination and then press ENTER."）は、押したキーを既に持つコマンドの数を "{0} existing commands have this keybinding" と出し、それを押すと検索欄をそのキーで絞る。
  - 出典: `6d81967` の `src/vs/workbench/contrib/preferences/browser/keybindingsEditor.ts`（`showSimilarKeybindings`、`defineKeybindingWidget.onDidChange`・`onShowExistingKeybidings`）、`src/vs/workbench/contrib/preferences/browser/keybindingWidgets.ts`（`printExisting`）、`src/vs/workbench/contrib/preferences/common/preferences.ts`（`KEYBINDINGS_EDITOR_COMMAND_SHOW_SIMILAR` の値）
- **A5-8** [確定] 一覧の列は Command、Keybinding、When、Source。"Sort by Precedence (Highest first)" の切り替え（mac ⌥⌘P、Windows・Linux Alt+P）で、優先する順に並べ替える。
  - 出典: `6d81967` の `src/vs/workbench/contrib/preferences/browser/keybindingsEditor.ts`（列の label、`sortByPrecedenceAction`）、`src/vs/workbench/contrib/preferences/browser/preferences.contribution.ts`
- **A5-9** [確定] 行の操作: 鉛筆のアイコンか Enter で割り当てを変える。右クリックの Remove Keybinding で外す（ソースでは、行にフォーカスがあるとき Windows・Linux は Delete、mac は ⌘Backspace でも外す）。More Actions（…）の Show User Keybindings を選ぶと `@source:user` で絞り、自分で変えた割り当てだけが出る。
  - 出典: Tips and tricks「Customize your keyboard shortcuts」、Keyboard shortcuts「Removing a keyboard shortcut」「Viewing modified keyboard shortcuts」、`6d81967` の `src/vs/workbench/contrib/preferences/browser/preferences.contribution.ts`（`KEYBINDINGS_EDITOR_COMMAND_DEFINE`、`KEYBINDINGS_EDITOR_COMMAND_REMOVE`）
- **A5-10** [確定] `keybindings.json` の1件（keyboard rule）は、`key`（押すキー）、`command`（実行するコマンド ID）、`when`（省略できる。文脈で評価する真偽の式）、`systemWide`（省略できる）を持つ。`args` でコマンドに引数を渡せる（例 `"args": { "text": "Hello World" }`）。
  - 出典: Keyboard shortcuts「Keyboard rules」「Command arguments」
- **A5-11** [確定] 評価: 規則は下から上へ評価し、`key` と `when` の両方が合う最初の規則を採って、そこで止まる。`keybindings.json` の規則は実行時に既定の規則の下に足されるので、既定を上書きできる。`keybindings.json` は監視されていて、実行中に編集するとすぐ規則に反映される。
  - 出典: Keyboard shortcuts「Keyboard rules」
- **A5-12** [確定] 既定の割り当ての外し方: `command` の前に `-` を付けた規則を足す（例 `{ "key": "tab", "command": "-jumpToNextSnippetPlaceholder" }`）。`"command": ""` にすると、そのキーの割り当てを空の動作で上書きする。
  - 出典: Keyboard shortcuts「Removing a keyboard shortcut」
- **A5-13** [確定] `when` 句: `when` が無い割り当ては常に効く。演算子は `==`、`!=`、`||`、`&&`、`=~` など。文脈の例: `editorTextFocus`（エディタの本文にフォーカスがあり、カーソルが点滅している）、`textInputFocus`、`inputFocus`、`listFocus`、`isMac`・`isWindows`・`isLinux`。
  - 出典: Keyboard shortcuts「when clause contexts」「Conditional operators」、when clause contexts「Available context keys」
- **A5-14** [確定] 2打の組み合わせ（chord）は、2つの押し方を空白で区切って書く（例 `ctrl+k ctrl+w`）。
  - 出典: Keyboard shortcuts「Keyboard rules」
- **A5-15** [確定] ソースでは、chord の1打目を押すと、状態表示に "({0}) was pressed. Waiting for second key of chord..." を出す。5秒操作が無いか、ウィンドウのフォーカスが外れると、2打目を待つのをやめる。続きの割り当てが無いと "The key combination ({0}, {1}) is not a command." を10秒出す。
  - 出典: `6d81967` の `src/vs/platform/keybinding/common/abstractKeybindingService.ts`（`_expectAnotherChord`、`_scheduleLeaveChordMode`）
- **A5-16** [確定] OS ごとの既定: ドキュメントは閲覧している OS のキーを出し、キーにマウスを載せると他の OS のキーを出す。既定の割り当ての印刷用 PDF が Windows・macOS・Linux 別にある（Help > Keyboard Shortcut Reference）。例えば、ファイルと編集位置を戻る操作は mac ⌃-、Windows Alt+Left、Linux Ctrl+Alt+-。修飾キーの綴りは、macOS が Ctrl+ Shift+ Alt+ Cmd+、Windows が Ctrl+ Shift+ Alt+ Win+、Linux が Ctrl+ Shift+ Alt+ Meta+。
  - 出典: Keyboard shortcuts の冒頭の Note、「Keyboard Shortcuts reference」「Accepted keys」、Code Navigation「Quick file navigation」
- **A5-17** [確定] ソースでは、既定の割り当てを `primary`・`secondary` と、OS ごとの上書き `win`・`linux`・`mac` で書き、動いている OS に合う方を選ぶ（上書きが無ければ `primary`）。修飾 `CtrlCmd` は mac で Cmd、他の OS で Ctrl になり、`WinCtrl` は mac で Ctrl、他の OS で Win（Meta）になる。
  - 出典: `6d81967` の `src/vs/platform/keybinding/common/keybindingsRegistry.ts`（`IKeybindings`、`bindToPlatform`）、`src/vs/base/common/keybindings.ts`（`createSimpleKeybinding`）
- **A5-18** [確定] `keybindings.json` の編集中に ⌘K ⌘K（Windows・Linux Ctrl+K Ctrl+K）で Define Keybinding の入力欄が開き、押したキーの規則の綴りを差し込める。
  - 出典: Keyboard shortcuts「Keyboard layouts」
- **A5-19** [確定] Quick Open の中で次と前の行へ移るコマンドのうち、`workbench.action.quickOpenSelectNext`（"Select Next in Quick Open"）と `workbench.action.quickOpenSelectPrevious`（"Select Previous in Quick Open"）には、macOS だけ Ctrl+N と Ctrl+P を割り当てる。Windows と Linux では、この2つのコマンドに既定のキーは無い（`primary: 0`）。効くのは Quick Open が開いている間（`inQuickPickContext`）。↓ と ↑ で行を移る `quickInput.next` と `quickInput.previous` は、どの OS にも既定で付く。PageDown と PageUp は、どの OS でも1画面ぶん次と前へ移る（`quickInput.pageNext`、`quickInput.pagePrevious`）。
  - 出典: `69c2a5a3`（main、2026-11-29T07:17:09Z）の `src/vs/workbench/browser/actions/quickAccessActions.ts` L245-282、`src/vs/platform/quickinput/browser/quickInputActions.ts` L102-125

## A6 パンくず（Breadcrumbs）

- **A6-1** [確定] パンくずはエディタの上の帯で、常にファイルのパスを出す。言語の拡張がシンボルを出せるファイルでは、カーソル位置までのシンボルのパスも出す。シンボルは Outline view と Go to Symbol と同じもの。
  - 出典: Code Navigation「Breadcrumbs」、User interface「Breadcrumbs」
- **A6-2** [確定] パスの1つを選ぶと、その階層の兄弟の一覧が開き、他のフォルダやファイルへ移れる。シンボルでは、同じ階層とその下のシンボルの一覧が開く。
  - 出典: Code Navigation「Breadcrumbs」
- **A6-3** [確定] キー操作: "Focus Breadcrumbs" コマンドか、mac ⇧⌘.（Windows・Linux Ctrl+Shift+.）で最後の要素を選んで一覧を開く。←・→ で前後の要素へ移る。一覧が開いたところで打つと、当たる要素が強調され、最もよく当たる要素が選ばれる。mac ⇧⌘;（Windows・Linux Ctrl+Shift+;）は、一覧を開かずに最後の要素へフォーカスを移し、Space でその要素をエディタに出す。
  - 出典: Code Navigation「Breadcrumb keyboard navigation」
- **A6-4** [確定] ソースでは、⇧⌘. / Ctrl+Shift+. は `breadcrumbs.focusAndSelect`（"Focus and Select Breadcrumbs"）、⇧⌘; / Ctrl+Shift+; は `breadcrumbs.focus`（"Focus Breadcrumbs"）。Enter か ↓ でフォーカスした要素の一覧を開き、Space か `CtrlCmd+Enter` でエディタに出し、Escape でエディタへ戻る。
  - 出典: `6d81967` の `src/vs/workbench/browser/parts/editor/breadcrumbsControl.ts`（`breadcrumbs.selectFocused`・`breadcrumbs.revealFocused`・`breadcrumbs.selectEditor`）
- **A6-5** [確定] 設定: `breadcrumbs.enabled` の既定値は true。`breadcrumbs.filePath` と `breadcrumbs.symbolPath` は `on`（既定）・`off`・`last`（最後の要素だけ）。`breadcrumbs.symbolSortOrder` は `position`（既定）・`name`・`type`。`breadcrumbs.icons` を false にするとアイコンを消す。出し入れは View > Appearance > Toggle Breadcrumbs か "View: Toggle Breadcrumbs"。
  - 出典: `6d81967` の `src/vs/workbench/browser/parts/editor/breadcrumbs.ts`、Code Navigation「Breadcrumb customization」「Symbol order in Breadcrumbs」、User interface「Breadcrumbs」
- **A6-6** [確定] エディタのタブを右クリックして Copy Breadcrumbs Path を選ぶと、ファイル名とシンボル名を含むパス全体をコピーする。シンボルの区切り `breadcrumbs.symbolPathSeparator` の既定は `.`。
  - 出典: Code Navigation「Breadcrumb path copying」

## A7 Nielsen Norman Group「Response Times: The 3 Important Limits」

- **A7-1** [確定] 記事の日付は January 1, 1993（著者 Jakob Nielsen）。本文は1993年の著書 Usability Engineering 第5章の抜粋で、2014年に1節を足している。
  - 出典: NN/g の記事の冒頭、「Web-Based Application Response Time」
- **A7-2** [確定] 0.1秒: "0.1 second is about the limit for having the user feel that the system is reacting instantaneously, meaning that no special feedback is necessary except to display the result."
  - 出典: NN/g の記事の本文（Summary の後の抜粋）
- **A7-3** [確定] 1秒: "1.0 second is about the limit for the user's flow of thought to stay uninterrupted, even though the user will notice the delay."
  - 出典: 同上
- **A7-4** [確定] 10秒: "10 seconds is about the limit for keeping the user's attention focused on the dialogue." 同じ段落は、これより長い遅れには終わる見込みを返すよう書き、次の段落は、約10秒を超える操作に percent-done の進捗表示を使う目安を書く。
  - 出典: 同上
- **A7-5** [確定] 2014年に足した節では、0.1秒を "Limit for users feeling that they are directly manipulating objects in the UI"、1秒を "Limit for users feeling that they are freely navigating the command space without having to unduly wait for the computer"、10秒を "Limit for users keeping their attention on the task" と書く。1秒を超える遅れには処理中であることを示し、10秒を超えるものには percent-done の表示と中断の手段が要ると書く。
  - 出典: NN/g の記事「Web-Based Application Response Time」

## A8 web.dev の RAIL と INP

- **A8-1** [確定] 記事「Measure performance with the RAIL model」の更新日は Last updated 2020-06-10 UTC。RAIL は response、animation、idle、load の4つ。冒頭の Key point は、性能の目標の決め方として RAIL より Core Web Vitals を推奨し、閾値も違うと書いている。
  - 出典: RAIL の記事の冒頭
- **A8-2** [確定] Response: 見出しは "Process events in under 50ms"。目標は、入力から始まる変化を100 ms 以内に終えること。50 ms を超える処理には常にフィードバックを出すと書く。
  - 出典: RAIL の記事「Response: Process events in under 50ms」
- **A8-3** [確定] Animation: 見出しは "Produce a frame in 10 ms"。1フレームの予算は16 ms（1000 ms / 60 fps）だが、ブラウザの描画に約6 ms かかるので10 ms とする。
  - 出典: RAIL の記事「Animation: Produce a frame in 10 ms」
- **A8-4** [確定] Idle: アイドル時間の作業は50 ms 以下に分ける（"Perform work during idle time in 50 ms or less."）。
  - 出典: RAIL の記事「Idle: Maximize idle time」
- **A8-5** [確定] Load: 初回は、中位のモバイル端末と遅い 3G の回線で、5秒以内に読み込んで操作できること。2回目以降は2秒未満。
  - 出典: RAIL の記事「Load: Deliver content and become interactive in under 5 seconds」
- **A8-6** [確定] 遅れの感じ方の表: 0〜16 ms（アニメーションが滑らかに見える）、0〜100 ms（結果がすぐ出たと感じる）、100〜1000 ms（作業の自然な流れの一部に感じる）、1000 ms 以上（作業への集中が切れる）、10000 ms 以上（いら立ち、作業をやめやすい）。
  - 出典: RAIL の記事「Focus on the user」
- **A8-7** [確定] INP（Interaction to Next Paint）の閾値: 200 ms 以下が good、200 ms を超え500 ms 以下が needs improvement、500 ms を超えると poor。現場で記録したページ読み込みの75パーセンタイルを、モバイルとデスクトップに分けて見る。ページの日付は Published May 06, 2022、Last updated September 2, 2025。
  - 出典: INP の記事「What is a good INP score?」
- **A8-8** [確定] INP は、操作50回ごとに最も遅い1回を除いて数える。INP は First Input Delay（FID）の後継。
  - 出典: INP の記事「What is INP?」「How is INP different from First Input Delay (FID)?」

## 見つからなかったもの

- **調べた設定の既定値と説明が、ドキュメントに無い。** 対象は `search.quickOpen.includeHistory`、`search.quickOpen.history.filterSortOrder`、`workbench.commandPalette.history`、`search.searchOnType`、`search.maxResults`、`explorer.compactFolders`、`workbench.tree.enableStickyScroll`、`workbench.tree.stickyScrollMaxItemCount`、`workbench.list.defaultFindMode`、`workbench.list.defaultFindMatchType`、`workbench.list.typeNavigationMode`、`explorer.autoReveal`、`explorer.sortOrder`、`workbench.tree.indent`。探した場所は、出典の一覧の7ページ、Configure settings（https://code.visualstudio.com/docs/configure/settings ）、docs のトップ（https://code.visualstudio.com/docs ）の HTML。検索語は各設定名と、`compactFolders`・`commandPalette.`・`quickOpen.` などの一部。当たったのは `workbench.editor.enablePreviewFromQuickOpen`（User interface。既定値は書いていない）と `search.useIgnoreFiles`（Basic editing）だけ。Default settings reference は値を載せず、"Preferences: Open Default Settings (JSON)" で見るよう案内している。既定値はソースで取った。
- **Record Keys と Sort by Precedence が、Keyboard shortcuts のページに無い。** 探した場所は https://code.visualstudio.com/docs/configure/keybindings の HTML。検索語 "record" の当たりは、ページ上部のバナー（"Watch the VS Code session recordings from Microsoft Ignite."）の1件だけ。"precedence" は0件。ソースで取った（A5-5、A5-8）。
- **Quick Open のあいまい一致の当て方（文字の順、パスへの当て方）と、履歴が先に出る並びの説明が、ドキュメントに無い。** 探した場所は User interface、Code Navigation、Tips and tricks、Basic editing、Keyboard shortcuts。検索語 "fuzzy" の当たりは Explorer の Fuzzy Match ボタンの1件。"recently opened" と "history" は Quick Open の並びに触れていない（Tips and tricks の「Navigate between recently opened files」は A1-18 の巡回だけ）。ソースと 1.28 のリリースノートで取った。
- **Quick Open で選んでいる行のファイルを先に表示する機能が、見つからない。** ソースの `anythingQuickAccess.ts` と `pickerQuickAccess.ts` を `onDidChangeActive` と `preview` で検索した。ファイルの行で表示する処理は無く、あるのはシンボルの行の処理だけ（A1-15）。ドキュメントで Quick Open と preview を結ぶ記述は、User interface「Preview mode」の `workbench.editor.enablePreviewFromQuickOpen`（preview editor の設定）だけ。実機では試していないので、A1-16 は推定。
- **Command Palette の F1 が、ドキュメントに無い。** 出典の一覧の7ページを "F1" で検索した。当たりは Keyboard shortcuts の scan code の一覧（`[F1]-[F19]`）だけ。ソースで取った（A2-2）。
- **Search ビューの3つの切り替え（Match Case など）とそのキーが、ドキュメントに無い。** 探した場所は Basic editing「Search across files」「Advanced search options」。Search ビューについて書いてあるのは、正規表現が使えることだけ。"Match Case"・"Match Whole Word"・"Regular Expression" の一覧は、同じページの「Advanced find and replace options」（ファイルの中の Find control）にある。ソースで取った（A3-5）。
- **ツリーの sticky scroll、打鍵での移動、Explorer の Find control がワークスペース全体を探すことが、ドキュメントに無い。** 探した場所は User interface（「Sticky Scroll」はエディタの sticky scroll だけ、「Advanced tree navigation」は Find control だけ）と Tips and tricks。検索語は "sticky"、"type navigation"、"typeNavigation"、"keyboard navigation"。リリースノートとソースで取った（A4-3〜A4-6、A4-11〜A4-15）。
