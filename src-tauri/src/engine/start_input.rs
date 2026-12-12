//! 起動に渡す、利用者が選んだもの（値・評価関数・定跡）と、その検査。検討・詰み探索・対局が同じものを使う。
//!
//! どの名前で送るかは決めない（`binding`）。起こす手順も持たない（検討と詰み探索は `analysis::start`、
//! 対局は `game::start`）。

use std::time::Duration;

use super::binding;
use super::registry::EngineProcess;
use super::setup;
use super::types::*;

const LOGT: &str = "obs_shogi::engine::start_input";

/// 起動で渡す、利用者が選んだもの。**USI の名前は含まない**——どの名前で送るかは `binding::bind` が
/// その回の申告から決める
#[derive(Debug, Clone, Default)]
pub struct StartInput {
    /// 利用者の値（プリセットの `options`）
    pub values: Vec<SetOptionValue>,
    /// 選んだ評価関数（絶対パス。ファイルでもフォルダでもよい）
    pub eval_path: Option<String>,
    pub book: Option<BookChoice>,
}

/// 選んだ定跡の名前が選択肢に無いときだけ、パスを受けるかをこのプロセスで検査する
/// （保存した結果を使うと、同じパスに別の版を置いたときに食い違う）。検査しなければ `Unchecked`
pub async fn book_path_support(
    process: &EngineProcess,
    book: Option<&BookChoice>,
    limit: Duration,
) -> Result<BookPathSupport, EngineError> {
    let Some(name) = binding::book_path_check_name(&process.info.options, book) else {
        return Ok(BookPathSupport::Unchecked);
    };
    let support = setup::check_book_path_support(&process.protocol(), &name, limit).await?;
    if matches!(support, BookPathSupport::NoAnswer) {
        log::warn!(
            target: LOGT,
            "book path check: {} did not answer whether `{name}` accepts a path in {limit:?}",
            process.info.name
        );
    }
    Ok(support)
}

/// ディスクを見に行く上限。応答しないボリュームで起動ごと止めない
pub const EVAL_STAT_TIMEOUT: Duration = Duration::from_secs(2);

/// 定跡をパスで受けるかを検査する（`setup::check_book_path_support`）ときに、2回目の `usiok` を待つ上限。
/// 来なければ `NoAnswer` として定跡を切り、`BookPathCheckTimedOut` で知らせる（別の定跡で動くより安全）
pub const BOOK_PATH_CHECK_LIMIT: Duration = Duration::from_secs(5);

/// 値だけで断れる入力を、起こす前に断る。利用者の値に加えて、**評価関数と定跡のパスも**
/// （`setoption` の値として送るので、改行や長さの制約は同じ）
pub fn validate_input(input: &StartInput) -> Result<(), EngineError> {
    let mut all = input.values.clone();
    let path = |name: &str, value: &str| SetOptionValue {
        name: name.to_string(),
        value: value.to_string(),
    };
    if let Some(eval) = &input.eval_path {
        all.push(path("(evaluation)", eval));
    }
    if let Some(book) = &input.book {
        all.push(path("(book)", &book.path));
    }
    setup::validate_options(&all)
}
