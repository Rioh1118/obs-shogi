import { readFileSync } from "node:fs";
import { join } from "node:path";
import { codeOf } from "./sourceText";
import { REPO_ROOT, rustRoots, SRC, sourceFiles, TAURI_CONF } from "./walk";

/** `verify-gate.sh` などのフックとその検査。シェルだが、表が関数名を仕様として引く */
const HOOKS = join(REPO_ROOT, ".claude/hooks");

/**
 * バッククォートが指す**識別子**が実在するかを見る判定の本体。
 * パスを見る `docsSourcePaths.ts` の隣。あちらはファイル、こちらは名前。
 *
 * **走査範囲は持たない。** 渡す側が決める——doc は `docsIdentifiers.test.ts`
 * （範囲は `docsSourcePaths.ts` の `scannedDocs`）、`src/**` の TS コメントは
 * `srcCommentIdentifiers.test.ts`。
 *
 * 判定はこのモジュールだけが持つ。テスト側に同じ判定を書き写さないこと。
 */

/**
 * 拾う綴り。**下線を1つ以上含むか、大文字の切れ目を持つもの。**
 *
 * 下線か大文字の切れ目を要求するのは、表の記号（`A3` / `E11` / `G0`）と頭字語
 * （`USI` / `SFEN` / `KIF`）を除くため。長さで切ると `USI` は落とせても `SFEN` が残り、
 * 記号の桁数が増えるとまた拾い始める。**綴りの規則なので、桁数と違って後から破れない。**
 *
 * **camelCase も見る。** このリポジトリで実際に腐るのは TS 側の綴りなので、
 * 下線だけを見ると肝心のところが空く。
 */
const IDENTIFIER =
  /^([A-Z][A-Z0-9]*(_[A-Z0-9]+)+|[a-z][a-z0-9]*(_[a-z0-9]+)+|[a-z][a-z0-9]*([A-Z][A-Za-z0-9]*)+)$/;

/**
 * 拾わない綴り。ソースに無くて当然のもの。
 *
 * 増やすときは**なぜソースに無くてよいか**を1件ずつ書くこと。
 * 説明を書けないなら、それは腐った doc であって除外の対象ではない。
 *
 * **走査範囲は4つ、免除のリストは3つ。** ここは **`scannedDocs` が返す doc** の
 * バッククォート**と `src/**` の TS コメント**（`srcCommentIdentifiers` がこのリストごと借りる）。
 * `state_table_terms.rs` の `NOT_IDENTIFIERS` は状態遷移表の表本体、
 * `comment_identifiers.rs` の `EXEMPT` は Rust のコメント。
 *
 * **doc と `src/**` のコメントは同じリストを共有する。** 片方の都合で1件足すと、
 * もう片方でもその綴りが二度と検査されない——**検査の名前をここに足さないこと**。
 * コメントから検査を指したいならパスで書く（`src/__tests__/foo.test.ts`）。
 *
 * **綴りの形と、どこに書いたかの掛け算で、要るリストが決まる** ——
 * 大文字＋下線を表に書けば前2つ、Rust のコメントにも書けば3つとも要る。
 * 片方にしか要らない綴りが現に在る（`peek_text` は Rust のコメントだけ）。
 */
export const EXEMPT = new Set([
  // ShogiHome（TypeScript）の定数。定跡の表が「あちらはこう書く」の出典に引く
  "SCORE_NONE",
  "DEPTH_NONE",
  // やねうら王（C++）の綴り。同じく本家との差の出典
  "get_number",
  "line_buffer",
  // YaneuraOu-ScriptCollection（Python）の関数。局面数の数え方の出典
  "count_yaneuraou_db_positions",
  // ShogiHome の設定名。対局の表が「あちらの既定」の出典に引く
  "enableEngineTimeout",
  // `@tauri-apps/plugin-opener` のコマンドと関数。あちらの綴りであって、こちらの識別子ではない
  "reveal_item_in_dir",
  "open_path",
  "openPath",
  // `shogi.js`（別リポジトリ）の綴り。局面を組むタブが「あちらは編集モードで何を止め、
  // 何を止めないか」の出典に引く。`deadEnd` はあちらの中の局所変数
  "checkTurn",
  "flagEditMode",
  "nextTurn",
  "prevTurn",
  "deadEnd",
  "pieceHistogram",
  "fromPreset",
  "getIllegalUnpromotedRow",
  "colorToString",
  // `json-kifu-format`（別リポジトリ）の `JKFPlayer` のメソッド。棋譜を書き換える側が
  // 「あちらのこのメソッドを通さない理由」と「非公開なので呼べないメソッド」の出典に引く
  "inputMove",
  "updateForksAndCurrentStream",
  // DOM の綴り。使わない理由を書くために引くので、こちらの識別子ではない
  "offsetParent",
  "checkVisibility",
  // oxshogi-usi 0.1.0（別リポジトリ）の状態機械の定数とテストの名前。状態機械を移したので、
  // `state-transitions/engine.md` の表が、列ごとのテストと上限の出典に引く
  "MAX_DECLARED_BYTES",
  "MAX_OPTIONS",
  "a_bestmove_ends_only_the_search_it_belongs_to",
  "a_checkmate_answers_the_stop_of_a_mate_search_only",
  "a_checkmate_line_ends_a_mate_search",
  "a_checkmate_line_goes_only_to_a_running_search",
  "a_dropped_search_writes_stop_and_waits_for_nobody",
  "a_kill_answers_everyone_and_then_kills",
  "a_readyok_nobody_asked_for_changes_nothing",
  "a_search_starts_only_when_idle",
  "a_stalled_write_closes_with_its_own_reason",
  "a_stop_waits_only_for_the_search_it_names",
  "an_id_line_is_collected_only_before_usiok",
  "an_info_line_goes_to_whoever_is_waiting_for_it",
  "an_option_line_is_declared_only_before_usiok",
  "an_unreadable_line_changes_nothing",
  "check_value_is_asked_only_before_a_search",
  "closed_absorbs_every_later_input",
  "declared_options_are_kept_only_while_open",
  "game_over_is_written_only_when_idle",
  "identify_after_an_early_exit_says_it_ended_before_usiok",
  "identify_writes_usi_once_and_then_remembers",
  "naming_runs_beside_the_preparation",
  "new_game_is_written_only_when_idle",
  "nothing_but_stop_ponderhit_and_quit_is_written_during_a_search",
  "ponderhit_is_only_for_the_ponder_search_that_is_running",
  "prepare_always_writes_isready",
  "quit_marks_the_end_as_ours",
  "readyok_answers_only_a_prepare",
  "the_end_of_the_output_answers_everyone_waiting",
  "usiok_answers_the_one_who_asked",
  "who_stopped_the_engine_is_not_flattened_into_one_message",
]);

/**
 * ソースを1つの文字列として持つ。識別子が現れるかだけを見るので、構文解析はしない。
 *
 * **コメントを落としてから数える**（`codeOf`）。落とさないと、腐った名前を
 * 説明のために引いたコメント1行が、その名前を「実在する」に戻す。
 *
 * **`__tests__` を外す。** テストの期待値には「消えた名前」を書くのが正当な用途で
 * （改名を捕まえられることを固定するため）、それは文字列リテラルなので
 * `codeOf` では落ちない。外さないと、検査が自分の固定値を根拠に緑を返す。
 * `walk.ts` が「テスト中の言及を実装として数えると答えが変わる検査だけ外す」と
 * 書いている、その一例。
 */
let corpus: string | null = null;

/**
 * フックのシェルもソースに数える。
 *
 * `verify-gate-decision.md` はフックの関数名（`gate_kinds_for_path` ほか）を仕様として引く。
 * `.claude/hooks/` を外すと、表が実在する関数を指しているのに「無い」と言われ、直しようが無い。
 *
 * **検査の側も数える。** `expect_kinds` などは判定表が仕様として引く本物の定義で、
 * 外すと表が実在する関数を指しているのに落ちる。期待値に書いた名前が母数に入らないのは、
 * `codeOf` の shell の分岐が引用符の中を落とすため。
 *
 * `.sh` に絞るのは、その shell の分岐を使うから——別の言語のファイルを混ぜると
 * `#` 以外のコメントが落ちない。歩くのは `walk.ts`（`CONTRIBUTING.md` の「走査の対象と起点」）
 */
function hookCorpus(): string[] {
  return sourceFiles(HOOKS)
    .filter((path) => path.endsWith(".sh"))
    .map((path) => codeOf(readFileSync(path, "utf8"), "shell"));
}

function sourceCorpus(): string {
  if (corpus !== null) return corpus;

  corpus = [
    ...[
      ...sourceFiles(SRC, { includeTests: false }),
      ...rustRoots().flatMap((root) => sourceFiles(root)),
    ].map((path) => codeOf(readFileSync(path, "utf8"))),
    ...hookCorpus(),
    // ウィンドウの設定も数える。画面の仕様が起動の1枚目を `tauri.conf.json` の
    // `backgroundColor` のように**キーの綴りで**指すので、外すと実在する設定を
    // 指しているのに「無い」と言われ、直しようが無い
    readFileSync(TAURI_CONF, "utf8"),
  ].join("\n");
  return corpus;
}

/** バッククォートの中の識別子を拾う。`running_clock()` の括弧は落とす */
export function identifiersIn(markdown: string): string[] {
  const found = new Set<string>();

  for (const [, inline] of markdown.matchAll(/`([^`\n]+)`/g)) {
    const bare = inline.replace(/\(\)$/, "");
    if (!IDENTIFIER.test(bare)) continue;
    if (EXEMPT.has(bare)) continue;
    found.add(bare);
  }

  return [...found].sort();
}

/**
 * ソースに1度も現れないものだけを返す。
 *
 * **見るのは綴りが在るかだけ。** 種類（関数か定数か欄名か）も、指している対象が
 * 合っているかも見ていない。**限界は4つある。**
 *
 * 1. **別の場所に同じ綴りが在る改名は素通りする。** 関数名を変えても、
 *    その綴りが構造体の欄名として残っていれば緑になる
 * 2. **型名・バリアント名は1つも見ていない。** `IDENTIFIER` のどの分岐も先頭に
 *    小文字を要求する（大文字始まりを受けるのは大文字＋下線の分岐だけ）ので、
 *    `ClocksView` や `Aborted` は候補にすら入らない
 * 3. 語境界で照合するので接尾辞を足す改名（`FOO` → `STOP_FOO`）は拾えるが、
 *    `Foo::Bar` の `Bar` 側は 2 の理由で拾えない
 * 4. **Rust のコメントが指す識別子は見ていない**（`comment_identifiers.rs` が見る）
 */
export function missingIdentifiers(identifiers: string[]): string[] {
  return missingIn(identifiers, sourceCorpus());
}

/**
 * 判定の本体。テストからも直に引ける。
 *
 * **部分一致では見ない。** `includes` だと、消えた `FOO` が生きている
 * `STOP_FOO` の一部として見つかって緑になる。接尾辞や接頭辞を足す改名は
 * 最も普通の形なので、そこが抜けると検査の意味が大きく減る。
 */
export function missingIn(identifiers: string[], source: string): string[] {
  return identifiers.filter((name) => !new RegExp(`\\b${name}\\b`).test(source));
}

export function docsPath(relative: string): string {
  return join(REPO_ROOT, "docs", relative);
}
