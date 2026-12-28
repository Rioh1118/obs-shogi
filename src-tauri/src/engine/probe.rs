//! エンジンの情報（`usi` への応答）の取得。同時に届いた取得のリクエストの順序の判定と、取り消しを隠蔽する。

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use tokio_util::sync::CancellationToken;

use super::engines::{Engines, Purpose};
use super::error::EngineError;
use super::option_labels;
use super::options;
use super::start_failure;
use super::wire::{EngineInfo, ProbeOutcome, StartFailure, UsiOptionDef};

const LOGT: &str = "obs_shogi::engine::probe";

/// 取得のリクエストの番号。フロントエンドが、リクエストのたびに大きくする
pub type ProbeRequest = u64;

/// エンジンの情報を取得する値。アプリに1つだけ作成する
#[derive(Debug)]
pub struct Prober {
    engines: Engines,
    latest: Mutex<Latest>,
}

#[derive(Debug, Default)]
struct Latest {
    request: ProbeRequest,
    cancel: CancellationToken,
}

impl Prober {
    pub fn new(engines: Engines) -> Self {
        Self {
            engines,
            latest: Mutex::default(),
        }
    }

    /// `engine_path` のエンジンを起動して、情報を取得して、終了させる。前のリクエストが完了していない場合は、前の
    /// リクエストを取り消す。
    ///
    /// 戻り値の `reserved` は、検討の起動で、アプリが値を決定するオプションの名前である。
    ///
    /// # エラー
    ///
    /// 起動の失敗を、検討の起動と同じ種類で返す。`request` が処理済みの番号以下の場合は、起動しないで
    /// `StartFailureKind::Cancelled` を返す。
    pub async fn probe(
        &self,
        engine_path: &str,
        request: ProbeRequest,
    ) -> Result<ProbeOutcome, StartFailure> {
        let inspected = match self.supersede(request) {
            Ok(cancel) => self.engines.inspect(Path::new(engine_path), &cancel).await,
            Err(e) => Err(e),
        };
        match inspected {
            Ok(info) => Ok(outcome(engine_path, request, info)),
            Err(e) => {
                let failure = start_failure::describe(&e, engine_path, None).await;
                log::info!(target: LOGT, "probe: failed ({:?}): {e}", failure.kind);
                Err(failure)
            }
        }
    }

    fn supersede(&self, request: ProbeRequest) -> Result<CancellationToken, EngineError> {
        let mut latest = self.latest();
        if request <= latest.request {
            return Err(EngineError::Cancelled(
                "a newer probe was already requested".to_string(),
            ));
        }
        latest.cancel.cancel();
        *latest = Latest {
            request,
            cancel: CancellationToken::new(),
        };
        Ok(latest.cancel.clone())
    }

    fn latest(&self) -> MutexGuard<'_, Latest> {
        self.latest.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn outcome(engine_path: &str, request: ProbeRequest, info: EngineInfo) -> ProbeOutcome {
    let fixed = Purpose::Analysis.fixed_values();
    let definitions = info.options.iter().map(|option| {
        let mut definition = UsiOptionDef::from(option);
        option_labels::add_label(&mut definition);
        definition.sent_with_book = options::sent_with_book(&definition.name).map(str::to_string);
        definition
    });
    ProbeOutcome {
        token: request,
        engine_path: engine_path.to_string(),
        reserved: options::reserved_names(&info.options, &fixed),
        definitions: definitions.collect(),
        name: info.name,
        author: info.author,
    }
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::engines::script::{until, ScriptEngine};
    use crate::engine::wire::StartFailureKind;

    #[tokio::test]
    async fn recorded_engines_probe_to_the_same_screen_values() {
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/usi");
        for record in ["yaneuraou-v830", "yaneuraou-v900", "zermelo"] {
            let declared = fixtures.join(format!("{record}.usi.txt"));
            let cases = format!("usi) cat '{}';;", declared.display());
            let engine = ScriptEngine::new("probe-recorded", &cases).await;
            let prober = Prober::new(engine.engines.clone());
            let outcome = prober.probe(&engine.path, 1).await.expect("取得できない");
            assert_eq!((outcome.token, &outcome.engine_path), (1, &engine.path));
            assert_eq!(
                engine.processes.count(),
                0,
                "{record}: プロセスが残っている"
            );
            assert_eq!(engine.sent(), ["usi", "quit"], "{record}");

            let mut actual = serde_json::to_value(&outcome).expect("JSON");
            let fields = actual.as_object_mut().expect("オブジェクト");
            fields.remove("token");
            fields.remove("enginePath");
            let expected = std::fs::read_to_string(fixtures.join(format!("{record}.probe.json")));
            let expected: serde_json::Value =
                serde_json::from_str(&expected.expect("期待値")).expect("期待値の JSON");
            assert_eq!(actual, expected, "{record}");
        }
    }

    #[tokio::test]
    async fn only_a_newer_request_starts_an_engine_and_cancels_the_older() {
        let engine = ScriptEngine::new("probe-order", "").await;
        let silent = ScriptEngine::new("probe-silent", "usi) ;;").await;
        let prober = Prober::new(engine.engines.clone());
        let (first, second) = tokio::join!(prober.probe(&silent.path, 1), async {
            until("前の取得", || silent.starts() == 1).await;
            prober.probe(&engine.path, 2).await
        });
        assert_eq!(
            first.expect_err("取り消し").kind,
            StartFailureKind::Cancelled
        );
        assert_eq!(second.expect("新しい取得").name, "T");
        assert_eq!(engine.processes.count(), 0);
        for request in [1, 2] {
            let refused = prober.probe(&engine.path, request).await;
            let kind = refused.expect_err("古い番号").kind;
            assert_eq!(kind, StartFailureKind::Cancelled, "{request}");
        }
        assert_eq!(engine.starts(), 1);
    }
}
