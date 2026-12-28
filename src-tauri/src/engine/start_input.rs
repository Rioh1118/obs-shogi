//! エンジンの起動に使用する、利用者が選択した値と、その検査。検討、詰み探索、対局の起動が使用する。
//! 値の検査の内容と、定跡のパスを受け付けるかどうかを確認する条件を隠蔽する。

use std::time::Duration;

use super::binding;
use super::registry::EngineProcess;
use super::setup;
use super::types::*;

const LOGT: &str = "obs_shogi::engine::start_input";

/// エンジンの起動に使用する、利用者が選択した値。評価関数と定跡を送るオプションの名前は含まない。
/// その名前は `binding::bind` が決定する。
#[derive(Debug, Clone, Default)]
pub struct StartInput {
    /// プリセットの `options` の値
    pub values: Vec<SetOptionValue>,
    /// 評価関数の絶対パス。ファイルとフォルダのどちらでもよい。`None` は、選択していないことを示す
    pub eval_path: Option<String>,
    pub book: Option<BookChoice>,
}

/// 定跡のファイルを受け取るオプションが、選択肢にないパスを受け付けるかどうかを返す。
///
/// 選択した定跡の名前が選択肢にない場合だけ、`process` に `setoption` と `usi` を送って確認する。確認が
/// 不要な場合は `Unchecked`、`limit` までに応答がない場合は `NoAnswer` を返す。
///
/// # エラー
///
/// 書き込みの失敗と、応答の前のプロセスの終了を返す。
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

/// 評価関数と定跡のファイルの情報を、ディスクから取得する時間の上限
pub const EVAL_STAT_TIMEOUT: Duration = Duration::from_secs(2);

/// `book_path_support` が応答を待つ時間の上限
pub const BOOK_PATH_CHECK_LIMIT: Duration = Duration::from_secs(5);

/// 利用者の値、評価関数のパス、定跡のパスを、エンジンに送れるかどうかを検査する。プロセスを起動する前に
/// 呼び出す。
///
/// # エラー
///
/// 件数、長さ、文字のどれかが `setup::validate_options` の条件を満たさない場合に、
/// `EngineError::InvalidState` を返す。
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
