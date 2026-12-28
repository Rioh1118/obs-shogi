//! USI の状態機械（`oxshogi_usi::UsiMachine`）に渡す値の作成と、状態機械のエラーの変換。ライブラリの
//! エラーの型を隠蔽する。

use oxshogi_usi::{EngineEnd, SetOption, UsiMachineError, UsiPosition};

use crate::engine::logging::shown;
use crate::engine::types::{EngineError, SetOptionValue, StartupReason};

/// アプリが終了させたプロセスへのリクエストを拒否する文
pub const GONE: &str = "engine process has been shut down";
/// 出力が終了したプロセスへのリクエストを拒否する文
pub const CLOSED: &str = "engine output has ended; the process cannot be reached";
/// 書き込みが停滞したプロセスへのリクエストを拒否する文。出力は終了していない
pub const STALLED: &str = "the engine stopped reading stdin; the process cannot be reached";

/// 終了の理由ごとに異なる文（`GONE`、`CLOSED`、`STALLED`）の `EngineError::CommunicationFailed` を返す。
pub fn closed_error(end: EngineEnd) -> EngineError {
    let text = match end {
        EngineEnd::Requested => GONE,
        EngineEnd::Exited => CLOSED,
        EngineEnd::Stalled => STALLED,
    };
    EngineError::CommunicationFailed(text.to_string().into())
}

/// 状態機械のエラーを、起動の失敗の分類で使用する列挙子に変換する。文は変更しない。
pub fn engine_error(error: UsiMachineError) -> EngineError {
    let text = error.to_string();
    match error {
        UsiMachineError::Closed(end) => closed_error(end),
        UsiMachineError::EndedBeforeUsiOk
        | UsiMachineError::EndedBeforeReady
        | UsiMachineError::EndedWhileChecking(_) => EngineError::CommunicationFailed(text.into()),
        UsiMachineError::StoppedBeforeUsiOk
        | UsiMachineError::StoppedBeforeReady
        | UsiMachineError::StoppedWhileChecking(_)
        | UsiMachineError::CheckGivenUp(_) => EngineError::Cancelled(text),
        UsiMachineError::NoIdName => EngineError::StartupFailed(StartupReason::NoIdName.into()),
        UsiMachineError::Refused { .. }
        | UsiMachineError::SearchNotEnded
        | UsiMachineError::NotPondering => EngineError::InvalidState(text),
    }
}

/// `options` を、順序を維持して変換する。`set_option` が拒否した値は、戻り値から除外して、ログに出力する。
pub fn set_options(options: &[SetOptionValue]) -> Vec<SetOption> {
    options
        .iter()
        .filter_map(|option| {
            set_option(option)
                .map_err(|e| log::warn!(target: super::LOGT, "prepare: not sent: {e}"))
                .ok()
        })
        .collect()
}

/// `setoption` で送る名前と値を作成する。
///
/// # エラー
///
/// エンジンが行を読み取ったときに別の名前になる名前（空の名前、前後の空白、連続する空白、語 `value` を含む
/// 名前）に、`EngineError::InvalidState` を返す。
pub fn set_option(option: &SetOptionValue) -> Result<SetOption, EngineError> {
    SetOption::new(option.name.as_str(), Some(option.value.clone())).map_err(|e| {
        EngineError::InvalidState(format!(
            "refusing option '{}' that USI cannot write: {e}",
            shown(&option.name, 40)
        ))
    })
}

/// `position` コマンドで送る局面を作成する。`position` は SFEN で、`moves` と指し手を続けてよい。
///
/// # エラー
///
/// `startpos` で開始する文字列、読み取れない SFEN、指し手ではない語、移動元に駒がない指し手に、
/// `EngineError::InvalidState` を返す。エラーの文は局面を含まない。
pub fn usi_position(position: &str) -> Result<UsiPosition, EngineError> {
    format!("sfen {position}").parse().map_err(|e| {
        EngineError::InvalidState(format!("refusing a position that USI cannot write: {e}"))
    })
}

#[cfg(test)]
pub const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_closed_texts_are_the_texts_of_the_machine() {
        for end in [EngineEnd::Requested, EngineEnd::Exited, EngineEnd::Stalled] {
            let EngineError::CommunicationFailed(detail) = closed_error(end) else {
                panic!("届かない理由が通信の失敗でない: {end:?}");
            };
            assert_eq!(detail.reason, UsiMachineError::Closed(end).to_string());
        }
    }

    #[test]
    fn each_refusal_keeps_its_kind() {
        let kind = |e: UsiMachineError| match engine_error(e) {
            EngineError::CommunicationFailed(_) => "communication",
            EngineError::Cancelled(_) => "cancelled",
            EngineError::StartupFailed(detail) if detail.reason == StartupReason::NoIdName => {
                "no-id-name"
            }
            EngineError::InvalidState(_) => "invalid",
            other => panic!("思わない種類: {other:?}"),
        };
        assert_eq!(kind(UsiMachineError::EndedBeforeUsiOk), "communication");
        assert_eq!(kind(UsiMachineError::EndedBeforeReady), "communication");
        assert_eq!(
            kind(UsiMachineError::EndedWhileChecking("A".into())),
            "communication"
        );
        assert_eq!(kind(UsiMachineError::StoppedBeforeUsiOk), "cancelled");
        assert_eq!(kind(UsiMachineError::StoppedBeforeReady), "cancelled");
        assert_eq!(
            kind(UsiMachineError::StoppedWhileChecking("A".into())),
            "cancelled"
        );
        assert_eq!(kind(UsiMachineError::CheckGivenUp("A".into())), "cancelled");
        assert_eq!(kind(UsiMachineError::NoIdName), "no-id-name");
        assert_eq!(kind(UsiMachineError::SearchNotEnded), "invalid");
        assert_eq!(kind(UsiMachineError::NotPondering), "invalid");
    }

    #[test]
    fn a_position_is_a_sfen_with_moves() {
        let hirate = HIRATE;
        assert_eq!(
            usi_position(&format!("{hirate} moves 7g7f 3c3d"))
                .expect("読める")
                .to_string(),
            format!("sfen {hirate} moves 7g7f 3c3d")
        );
        assert!(usi_position("startpos").is_err());
        assert!(usi_position("not a sfen").is_err());
        assert!(
            usi_position(&format!("{hirate} moves 5e5d")).is_err(),
            "駒の無い升から指している"
        );
    }

    #[test]
    fn an_option_keeps_its_value_and_refuses_an_ambiguous_name() {
        let path = SetOptionValue {
            name: "EvalDir".to_string(),
            value: r"C:\Users\me\将棋 エンジン\eval  dir".to_string(),
        };
        assert_eq!(
            set_option(&path).expect("書ける").to_string(),
            r"setoption name EvalDir value C:\Users\me\将棋 エンジン\eval  dir"
        );
        for name in ["", " Lead", "Two  Spaces", "Max value"] {
            let option = SetOptionValue {
                name: name.to_string(),
                value: "1".to_string(),
            };
            assert!(set_option(&option).is_err(), "{name:?}");
        }
    }
}
