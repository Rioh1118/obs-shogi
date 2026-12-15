//! 検討と詰み探索に使うエンジンを起こし、その回の申告から送る設定を決めて `usinewgame` まで通す手順。
//!
//! どのプロセスが検討のものか（起動の世代、取り消し、`engine_id` への載せ替え）は知らない
//! （`analyzer` の `Startup`）。ここは渡された取り消しの欄を見て、起こす・送る・落とすだけを持つ。

use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio_util::sync::CancellationToken;

use crate::engine::ascii_path::prefer_ascii;
use crate::engine::binding::{self, BindingInput, Bound, EvalTarget};
use crate::engine::pool::Applied;
use crate::engine::protocol::USI_OK_TIMEOUT;
use crate::engine::registry::{EngineProcess, EngineRegistry, SPAWN_TIMEOUT};
use crate::engine::setup;
use crate::engine::start_input::{
    book_path_support, StartInput, BOOK_PATH_CHECK_LIMIT, EVAL_STAT_TIMEOUT,
};
use crate::engine::types::*;

const LOGT: &str = "obs_shogi::engine::analysis::start";

/// 起こし、**その回の申告から**送る設定を決め（`binding::bind`）、送って `usinewgame` まで通す。
/// 失敗したら起こしたプロセスを落とす。cwd は実行ファイルのフォルダ（`spawn_cancellable` の
/// 作業フォルダに `None` を渡す）——相対パスを cwd 基準で解くエンジンがあり、AI フォルダを cwd に
/// すると同じ設定が AI フォルダごとに違うファイルを指す
pub async fn start(
    registry: &EngineRegistry,
    engine_path: &str,
    input: &StartInput,
    cancel: &CancellationToken,
) -> Result<Started, EngineError> {
    // **評価関数を見るのは起こす前。** ディスクを見る待ちは取り消しと上限の外に出さない——
    // 起こした後で待つと、応答しないボリュームで握手を済ませたプロセスが残る
    let eval = match &input.eval_path {
        Some(path) => Some(tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err(cancelled_start()),
            target = eval_target(path, EVAL_STAT_TIMEOUT) => target,
        }),
        None => None,
    };
    let process = registry
        .spawn_cancellable(engine_path, None, SPAWN_TIMEOUT, USI_OK_TIMEOUT, cancel)
        .await?;
    let protocol = process.protocol();

    let checked = tokio::select! {
        biased;
        _ = cancel.cancelled() => Err(cancelled_start()),
        checked = book_path_support(&process, input.book.as_ref(), BOOK_PATH_CHECK_LIMIT) => checked,
    };
    let book_path_support = match checked {
        Ok(support) => support,
        Err(e) => {
            registry.shutdown(&process.id).await;
            return Err(e);
        }
    };

    let bound = bind_for(&process.info.options, input, eval, book_path_support);
    let mut warnings = bound.warnings;

    // `biased`: 取り消しと失敗が同時に揃ったら取り消しを採る
    let prepared = tokio::select! {
        biased;
        _ = cancel.cancelled() => Err(cancelled_start()),
        prepared = setup::checked_prepare(&protocol, &bound.options, None, None) => prepared,
    };
    // 定跡をパスで送った回は、`readyok` までの `info string` で読めたかを検査する
    // （`binding::book_load_warning`）。「断らなかった」だけでは、黙って捨てたエンジンを通してしまう
    let mut load_warnings = Vec::new();
    if let (Ok(texts), Some(sent)) = (&prepared, &bound.book_path_sent) {
        load_warnings.extend(binding::book_load_warning(texts, sent));
    }
    warnings.extend(load_warnings.iter().cloned());
    for warning in &warnings {
        log::info!(target: LOGT, "start_engine: not sent as saved: {warning:?}");
    }
    let prepared = match prepared {
        Ok(_) => protocol.new_game().await,
        Err(e) => Err(e),
    };
    if let Err(e) = prepared {
        registry.shutdown(&process.id).await;
        return Err(e);
    }
    Ok(Started {
        process,
        warnings,
        applied: Applied {
            sent: bound.options,
            book_path_support,
            load_warnings,
        },
    })
}

/// 起こし終えたプロセスと、送ったもの
pub struct Started {
    pub process: Arc<EngineProcess>,
    /// 送らなかった・変えて送った設定と、定跡を読んだかの警告
    pub warnings: Vec<StartWarning>,
    /// 送った値と、起こしたときの検査の結果。使い回すときに要る（`pool::Applied`）
    pub applied: Applied,
}

/// 検討と詰み探索が送る設定を、そのプロセスの申告から決める（`binding::bind` に検討の固定値を添える）。
/// 起こしたときと、待機していたプロセスを使い回すとき（`pool`）とで同じ決め方にする
pub fn bind_for(
    declared: &[EngineOption],
    input: &StartInput,
    eval: Option<EvalTarget>,
    book_path_support: BookPathSupport,
) -> Bound {
    binding::bind(
        declared,
        &BindingInput {
            values: input.values.clone(),
            eval,
            book: input.book.clone(),
            fixed: analysis_fixed_values(),
            book_path_support,
        },
    )
}

/// 評価関数のパスがフォルダかファイルか。**読めなければファイル扱い**——そのまま送れば、無いパスは
/// エンジンが読み込みの失敗として返す。フォルダ扱いにすると、ファイルを受けるエンジンに
/// 「フォルダを選んでいる」（`EvalNeedsFile`）という事実と違う警告が出る
pub async fn eval_target(path: &str, limit: Duration) -> EvalTarget {
    let started = Instant::now();
    let is_dir = match tokio::time::timeout(limit, tokio::fs::metadata(path)).await {
        Ok(Ok(meta)) => meta.is_dir(),
        _ => return EvalTarget::File(path.to_string()),
    };
    let sent = prefer_ascii(path, limit.saturating_sub(started.elapsed())).await;
    if is_dir {
        EvalTarget::Dir(sent)
    } else {
        EvalTarget::File(sent)
    }
}

/// 検討の方針として送る値（申告にある名前だけが送られる）: 検討モードを入れ、先読みを切る
pub fn analysis_fixed_values() -> Vec<SetOptionValue> {
    [("ConsiderationMode", "true"), ("USI_Ponder", "false")]
        .into_iter()
        .map(|(name, value)| SetOptionValue {
            name: name.to_string(),
            value: value.to_string(),
        })
        .collect()
}

/// 起動が取り消されたこと（`shutdown` か、より新しい起動が来た）
pub fn cancelled_start() -> EngineError {
    EngineError::Cancelled("the engine start was cancelled".to_string())
}

/// 評価関数を日本語のフォルダに置いても、送るパスは ASCII だけ
#[cfg(windows)]
#[cfg(test)]
mod windows_tests {
    use super::*;
    use crate::engine::ascii_path::windows_japanese_eval::Fixture;

    #[tokio::test]
    async fn an_eval_in_a_japanese_folder_is_sent_by_its_short_name() {
        let fixture = Fixture::new("start-eval-ascii");
        match eval_target(&fixture.dir(), Duration::from_secs(5)).await {
            EvalTarget::Dir(sent) => assert!(sent.is_ascii(), "{sent}"),
            other => panic!("フォルダで送らない: {other:?}"),
        }
    }
}
