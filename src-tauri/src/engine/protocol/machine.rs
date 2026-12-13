//! 状態機械（`oxshogi_usi::UsiMachine`）との境目。頼む値（`SetOption`・`UsiPosition`）を作り、
//! 断りと失敗の答え（`UsiMachineError`）を `EngineError` に写す。
//!
//! 状態機械は oxshogi-usi が持つ。状態と入力の全部の組は `docs/state-transitions/engine.md` の
//! 「1本のプロセスの USI の状態」の表。

use oxshogi_usi::{EngineEnd, SetOption, UsiMachineError, UsiPosition};

use crate::engine::logging::shown;
use crate::engine::types::{EngineError, SetOptionValue, StartupReason};

/// こちらが落とした後に送ろうとしたときの文言
pub const GONE: &str = "engine process has been shut down";
/// 出力が終わったプロセスへ送ろうとしたときの文言
pub const CLOSED: &str = "engine output has ended; the process cannot be reached";
/// 書き込みが詰まったプロセスへ送ろうとしたときの文言。
/// **`CLOSED` と分ける。** あちらは読み取りが終わった状態で、こちらは
/// 出力は続いているのに stdin を読まなくなった状態。原因も直し方も違う
pub const STALLED: &str = "the engine stopped reading stdin; the process cannot be reached";

/// 届かない理由の文言。**理由ごとに分ける**（`Requested` / `Exited` / `Stalled`）。
/// 利用者に見せる説明も次の手も違うので、1つの文に潰さない
pub fn closed_error(end: EngineEnd) -> EngineError {
    let text = match end {
        EngineEnd::Requested => GONE,
        EngineEnd::Exited => CLOSED,
        EngineEnd::Stalled => STALLED,
    };
    EngineError::CommunicationFailed(text.to_string().into())
}

/// 状態機械の断りと失敗の答えを、種類（`start_failure::classify` が分ける）ごとに写す。文は状態機械の文のまま。
///
/// - 出力が終わった・届かない → `CommunicationFailed`
/// - こちらが止めた・確認を諦めた → `Cancelled`
/// - `id name` の無い名乗り → `StartupFailed(NoIdName)`
/// - いまの状態では受けない → `InvalidState`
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

/// 準備で送る `setoption` の並び。書いた行をエンジンが別の名前と読む名前（語 `value` を含む名前など）の設定は、
/// 送らずに記録して落とす。準備ごと断ると、その option を申告したエンジンが起動できなくなる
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

/// `setoption` の名前と値。書いた行をエンジンが別の名前と読む名前（空、前後の空白、続く空白、語 `value` を含む）は断る
pub fn set_option(option: &SetOptionValue) -> Result<SetOption, EngineError> {
    SetOption::new(option.name.as_str(), Some(option.value.clone())).map_err(|e| {
        EngineError::InvalidState(format!(
            "refusing option '{}' that USI cannot write: {e}",
            shown(&option.name, 40)
        ))
    })
}

/// `position` の後ろに書く局面。`position` は SFEN（`moves` が続いてよい）で、`startpos` の前置きは受けない。
/// 読めない SFEN と、指し手と読めない語（`resign` などを含む）と、移動元に駒の無い手は断る。**断りに局面を載せない**（webview から来た文字列）
pub fn usi_position(position: &str) -> Result<UsiPosition, EngineError> {
    format!("sfen {position}").parse().map_err(|e| {
        EngineError::InvalidState(format!("refusing a position that USI cannot write: {e}"))
    })
}

/// 平手の開始局面。テストが `position` に渡す（`startpos` の前置きは [`usi_position`] が断る）
#[cfg(test)]
pub const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

#[cfg(test)]
mod tests {
    use super::*;

    /// 届かない理由の文は、状態機械の文と同じ（記録とログで2通りの文にしない）
    #[test]
    fn the_closed_texts_are_the_texts_of_the_machine() {
        for end in [EngineEnd::Requested, EngineEnd::Exited, EngineEnd::Stalled] {
            let EngineError::CommunicationFailed(detail) = closed_error(end) else {
                panic!("届かない理由が通信の失敗でない: {end:?}");
            };
            assert_eq!(detail.reason, UsiMachineError::Closed(end).to_string());
        }
    }

    /// 起動の失敗の見せ方（`start_failure.rs`）は種類で分かれる。止めたのと終わったのを混ぜない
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

    /// 局面は SFEN で受ける。`startpos` の前置きと読めない SFEN は書く前に断る（受け入れる違いの E5）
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

    /// `setoption` の値は空白も `\` もそのまま。読み直すと別の名前になる名前は断る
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
