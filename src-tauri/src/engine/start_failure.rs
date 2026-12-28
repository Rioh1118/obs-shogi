//! 起動の失敗を、利用者が次に実行する操作の種類（`StartFailureKind`）に分類する。エラーの値と、
//! エンジンの出力から種類を判定する規則を隠蔽する。

use std::path::{Path, PathBuf};
use std::time::Duration;

use super::error::{EngineError, StartupReason};
use super::eval_type::read_eval_type;
use super::launchable::{self, Inspection, Launchability};
use super::logging::shown;
use super::wire::{StartFailure, StartFailureKind};

const MAX_FAILURE_MESSAGE: usize = 512;

const FILE_CHECK_TIMEOUT: Duration = Duration::from_secs(2);

// やねうら王は、評価関数の型が一致しない場合に、この語を含む行を返して終了する。
const EVAL_TYPE_MISMATCH: &str = "FileMissMatch";

/// 失敗を分類して、利用者に表示する値を返す。
///
/// 出力が終了した失敗の場合は、`engine_path` の隔離属性を読み取る。評価関数の型の不一致の場合は、
/// `eval_path`（選択した評価関数のファイル、またはフォルダ）から、エンジンが読み込んだファイルの型を
/// 読み取る。読み取りの上限の時間を超えた場合は、隔離属性がない、または型が不明として処理する。
///
/// `StartupReason::NoUsiOk` は `NotUsi` に分類する。`usiok` を待つ時間を `USI_OK_TIMEOUT` より短く
/// した呼び出し側は、この関数を使用しない。
pub async fn describe(
    error: &EngineError,
    engine_path: &str,
    eval_path: Option<&str>,
) -> StartFailure {
    let mut kind = kind_of(error);
    if matches!(error, EngineError::CommunicationFailed(_)) {
        let path = PathBuf::from(engine_path);
        let inspected = read_file(move || launchable::inspect(&path)).await;
        if inspected == Some(Inspection::Program(Launchability::Quarantined)) {
            kind = StartFailureKind::Quarantined;
        }
    }
    let mut failure = StartFailure {
        kind,
        message: shown(&error.to_string(), MAX_FAILURE_MESSAGE),
        last_output: error
            .last_output()
            .map(|output| shown(output, MAX_FAILURE_MESSAGE)),
        eval_type: None,
    };
    if let (StartFailureKind::EvalTypeMismatch, Some(chosen)) = (kind, eval_path) {
        let chosen = PathBuf::from(chosen);
        let named = failure.last_output.as_deref().and_then(refused_eval_file);
        failure.eval_type = read_file(move || read_eval_type(&loaded_eval_file(&chosen, named)))
            .await
            .flatten();
    }
    failure
}

fn kind_of(error: &EngineError) -> StartFailureKind {
    match error {
        EngineError::Cancelled(_) => StartFailureKind::Cancelled,
        EngineError::Timeout(_) => StartFailureKind::TimedOut,
        EngineError::InvalidState(_) => StartFailureKind::InvalidValue,
        EngineError::StartupFailed(detail) => match detail.reason {
            StartupReason::NoUsiOk { .. } | StartupReason::NoIdName => StartFailureKind::NotUsi,
            StartupReason::Other(_) => StartFailureKind::SpawnFailed,
        },
        EngineError::CommunicationFailed(_)
            if error
                .last_output()
                .is_some_and(|output| output.contains(EVAL_TYPE_MISMATCH)) =>
        {
            StartFailureKind::EvalTypeMismatch
        }
        EngineError::CommunicationFailed(_) => StartFailureKind::ExitedEarly,
    }
}

// 例: `info string Error! : failed to read nn.bin : FileMissMatch`
fn refused_eval_file(output: &str) -> Option<String> {
    let line = output
        .split(" / ")
        .find(|line| line.contains(EVAL_TYPE_MISMATCH))?;
    let (_, rest) = line.split_once("failed to read ")?;
    let name = rest.split(" : ").next()?.trim();
    (!name.is_empty()).then(|| name.to_string())
}

fn loaded_eval_file(chosen: &Path, named: Option<String>) -> PathBuf {
    let is_folder = chosen.is_dir();
    let folder = if is_folder {
        chosen
    } else {
        chosen.parent().unwrap_or(Path::new(""))
    };
    match named {
        Some(name) => folder.join(name),
        None if is_folder => folder.join("nn.bin"),
        None => chosen.to_path_buf(),
    }
}

async fn read_file<T: Send + 'static>(read: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    let reading = tokio::task::spawn_blocking(read);
    match tokio::time::timeout(FILE_CHECK_TIMEOUT, reading).await {
        Ok(Ok(value)) => Some(value),
        Ok(Err(_)) | Err(_) => None,
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use test_support::dir::temp_dir;

    use super::*;
    use crate::engine::error::FailureDetail;
    use crate::engine::eval_type::nnue_header;

    fn gone(last_output: &str) -> EngineError {
        EngineError::CommunicationFailed(FailureDetail {
            reason: "gone".to_string(),
            last_output: Some(last_output.to_string()),
        })
    }

    async fn kind(error: &EngineError) -> StartFailureKind {
        describe(error, "/nonexistent/engine", None).await.kind
    }

    #[tokio::test]
    async fn failures_are_sorted_by_what_the_user_can_do() {
        let startup = |reason: StartupReason| EngineError::StartupFailed(reason.into());
        let waited = Duration::from_secs(30);
        let no_name = StartupReason::NoIdName.to_string();
        for (error, expected) in [
            (
                EngineError::Cancelled("x".into()),
                StartFailureKind::Cancelled,
            ),
            (EngineError::Timeout("x".into()), StartFailureKind::TimedOut),
            (
                EngineError::InvalidState("x".into()),
                StartFailureKind::InvalidValue,
            ),
            (
                startup(StartupReason::NoUsiOk { waited }),
                StartFailureKind::NotUsi,
            ),
            (startup(StartupReason::NoIdName), StartFailureKind::NotUsi),
            (EngineError::startup(no_name), StartFailureKind::SpawnFailed),
            (
                EngineError::communication("x"),
                StartFailureKind::ExitedEarly,
            ),
            (
                gone("Error! : failed to read nn.bin : FileOpenError"),
                StartFailureKind::ExitedEarly,
            ),
            (
                gone("Error! : failed to read nn.bin : FileMissMatch"),
                StartFailureKind::EvalTypeMismatch,
            ),
        ] {
            assert_eq!(kind(&error).await, expected, "{error}");
        }
    }

    #[tokio::test]
    async fn the_text_is_bounded_and_has_no_control_characters() {
        let failure = describe(&gone(&"a\n".repeat(2_000)), "/nonexistent", None).await;
        for text in [Some(failure.message), failure.last_output] {
            let text = text.expect("値がある");
            assert_eq!(text.chars().count(), MAX_FAILURE_MESSAGE + 1);
            assert!(!text.chars().any(char::is_control));
        }
        let paren = describe(
            &gone("failed to load nn.bin (code 2)"),
            "/nonexistent",
            None,
        )
        .await;
        assert_eq!(
            paren.message,
            "Communication failed: gone (last output: failed to load nn.bin (code 2))"
        );
        assert_eq!(
            paren.last_output.as_deref(),
            Some("failed to load nn.bin (code 2)")
        );
    }

    #[tokio::test]
    async fn a_mismatch_carries_the_type_of_the_file_the_engine_loaded() {
        let dir = temp_dir("start-failure-eval");
        let write = |name: &str, architecture: &str| {
            fs::write(dir.join(name), nnue_header(architecture)).expect("書けない");
            dir.join(name).to_string_lossy().into_owned()
        };
        let folder = dir.to_string_lossy().into_owned();
        let loaded = write("nn.bin", "Features=HalfKA2(Friend)[73305->1024x2]");
        let other = write("other.bin", "Features=HalfKP(Friend)[1->256x2]");
        fs::write(dir.join("notes.txt"), "x").expect("書けない");
        let notes = dir.join("notes.txt").to_string_lossy().into_owned();

        let named = "stderr: x / info string Error! : failed to read nn.bin : FileMissMatch";
        for (output, eval, expected) in [
            (named, Some(&loaded), Some("HalfKA2 1024x2")),
            (named, Some(&folder), Some("HalfKA2 1024x2")),
            (named, Some(&notes), Some("HalfKA2 1024x2")),
            ("FileMissMatch", Some(&folder), Some("HalfKA2 1024x2")),
            ("FileMissMatch", Some(&other), Some("HalfKP 256x2")),
            ("FileMissMatch", Some(&notes), None),
            (named, None, None),
            ("failed to read nn.bin : FileOpenError", Some(&loaded), None),
        ] {
            let failure = describe(&gone(output), "/x", eval.map(String::as_str)).await;
            assert_eq!(failure.eval_type.as_deref(), expected, "{output} {eval:?}");
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn a_quarantine_explains_only_an_engine_that_ended() {
        use std::os::unix::fs::PermissionsExt;

        let dir = temp_dir("start-failure-quarantine");
        let engine = dir.join("engine");
        fs::write(&engine, "#!/bin/sh\n").expect("書けない");
        fs::set_permissions(&engine, fs::Permissions::from_mode(0o755)).expect("権限");
        xattr::set(&engine, "com.apple.quarantine", b"0081;5f;Safari;").expect("属性");
        let path = engine.to_string_lossy();
        for (error, expected) in [
            (
                EngineError::communication("x"),
                StartFailureKind::Quarantined,
            ),
            (gone("FileMissMatch"), StartFailureKind::Quarantined),
            (EngineError::Timeout("x".into()), StartFailureKind::TimedOut),
            (EngineError::startup("x"), StartFailureKind::SpawnFailed),
        ] {
            assert_eq!(
                describe(&error, &path, None).await.kind,
                expected,
                "{error}"
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
