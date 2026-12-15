//! 定跡を開いて局面から候補手を引くモジュール。
//!
//! 定跡の形式の読み手・鍵・辿り方は `oxshogi_book`。ここが持つのは、ファイルを開くこと、
//! 読む前の大きさの上限、ハンドル、Tauri コマンド、フロントへ渡す型、失敗の文面、ログ。
//!
//! 形式ごとの差は `BookReader`（crate 内）の裏に閉じ、開いた定跡は
//! `session::BookState` がハンドルで束ねる。
//!
//! 説明は「型名から読めないもの」にだけ付ける。`BookInfo::handle` のように
//! 名前と型で決まるものは書かない。書く / 書かないが混ざると、次に足す人が迷う。
//!
//! レイヤは types → error → sfen → reader → yaneuraou_db / yaneuraou_ybb → formats →
//! open → session → walk → commands。**これを見ている機械は無い**
//! （`tests/layering.rs` がレイヤの向きを見るのは `src/engine` だけで、`book` では外へ伸びる辺しか見ない）。TODO(#399)
//!
//! **定跡を開く経路は `open_book` コマンドだけ。** それを保っているのは
//! `pub(crate)` ではなく、**`open` と `reader` が private であること**
//! （`pub(crate)` は crate 全体に見えるので、それ単体では何も止めない）。
//! `mod open;` を `pub mod open;` に1語変えるだけでこの宣言は偽になる ——
//! **止める機械は無い。** 形式ごとの reader を足すときも、
//! この境界を越えて reader を直に作れるようにしないこと。
//!
//! `commands` と `session` を public にする ——
//! コマンドは各スライスの `commands` レイヤにだけ置き、`lib.rs` はそこを
//! 完全修飾で名指す。再エクスポートを挟むと、登録漏れを目で探すことになる。

pub mod commands;
mod error;
mod formats;
mod open;
mod reader;
// `session` は `pub` だが、**`BookState` の操作は全て `pub(crate)`。**
// 名前が crate 外から引けるのは `lib.rs` が `.manage()` へ渡すためで、
// 外から開いたり閉じたりできるという意味ではない。
pub mod session;
mod sfen;
mod types;
mod walk;
mod yaneuraou_db;
mod yaneuraou_ybb;

// **再輸出を置かない**。`pub use` の facade があると、
// レイヤの名前を通らずに到達できる経路ができ、レイヤの表が記述でなくなる。
//
// コマンドの署名に出る型（`BookError` / `BookInfo` / `BookMove` /
// `OpenBookInput` ほか）は `pub` のままだが、置いてあるレイヤ
// （`error` / `types`）が private なので外から名前を引けない。
// 名前が要るなら、そのレイヤを `pub mod` にすること ——
// どのレイヤに居るかが呼び出し側から読める形にする。
