//! 検討と詰み探索のエンジンの起動から `usinewgame` までの手順。設定を決定する方法と、失敗した場合の
//! プロセスの終了を隠蔽する。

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

/// エンジンを起動して、設定を送り、`readyok` を待って、`usinewgame` を送る。作業フォルダは、実行ファイルの
/// フォルダである。
///
/// `readyok` を待つ時間に上限はない。取り消しは `cancel` で実行する。
///
/// # エラー
///
/// 起動、設定の送信、`readyok` までの失敗と、取り消し（`EngineError::Cancelled`）を返す。返す前に、起動した
/// プロセスを終了させる。
pub async fn start(
    registry: &EngineRegistry,
    engine_path: &str,
    input: &StartInput,
    cancel: &CancellationToken,
) -> Result<Started, EngineError> {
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

    let prepared = tokio::select! {
        biased;
        _ = cancel.cancelled() => Err(cancelled_start()),
        prepared = setup::checked_prepare(&protocol, &bound.options, None, None) => prepared,
    };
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

/// 起動が完了したプロセス
pub struct Started {
    pub process: Arc<EngineProcess>,
    pub warnings: Vec<StartWarning>,
    pub applied: Applied,
}

/// 検討と詰み探索が送る設定を決定する。起動した場合と、待機しているプロセスを使用する場合の両方で使用する。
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

/// 送る評価関数のパスを返す。`limit` までにディスクで確認できない場合は、ファイルとして返す。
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

/// 検討と詰み探索が値を固定するオプションを返す。
pub fn analysis_fixed_values() -> Vec<SetOptionValue> {
    [("ConsiderationMode", "true"), ("USI_Ponder", "false")]
        .into_iter()
        .map(|(name, value)| SetOptionValue {
            name: name.to_string(),
            value: value.to_string(),
        })
        .collect()
}

pub fn cancelled_start() -> EngineError {
    EngineError::Cancelled("the engine start was cancelled".to_string())
}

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
