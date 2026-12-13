//! 読めなかった理由を、利用者に出す一文へ組む。
//!
//! **読み手が名指ししたものを消さない。** 固定の文言に潰すと、
//! どのファイルのどこが悪いのかを知る手段が無くなる。
//!
//! **どれも Tauri を要らない形に切ってある**（`AppHandle` を取らない）ので、
//! テストから直に呼べる。ただし**呼ばれていることまでは見ていない**
//! ——emit の側を落としても、ここのテストは緑のまま。

use std::fmt;

use oxshogi::{InvalidCsaError, InvalidJkfError, InvalidKakinokiError};

use crate::search::message::for_screen;
use crate::search::read::outcome::KifuReadError;

/// 棋譜を木にできなかった理由。形式ごとの読み手（oxshogi）の誤りと、読む前に断った理由。
#[derive(Debug)]
pub(crate) enum RecordError {
    /// KIF・KI2 の読み手が断った。行番号は `line_number` に、`Display` は理由と読めなかった行
    Kakinoki(InvalidKakinokiError),
    /// CSA の読み手が断った
    Csa(InvalidCsaError),
    /// 画面（tsshogi）が開けない CSA を先に断った（`csa::viewer_refuses`）。中身は行番号と理由と行
    CsaTheViewerRefuses(String),
    /// JKF が UTF-8 でない
    JkfNotUtf8,
    /// JKF が JSON として読めない
    JkfJson(serde_json::Error),
    /// JKF の手が局面に合わない、手合割を知らない、など。木を組めなかった
    JkfRecord(InvalidJkfError),
    /// JKF の手合割が `OTHER` なのに盤が無い
    JkfNoBoard,
    /// 読めない行を飛ばしたら何も残らなかった。`line_number` と `text` は最初に飛ばした行
    NothingRecognised { line_number: usize, text: String },
    /// CSA の読み手が、読めない行を飛ばしたら何も残らなかった。`line_number` と `text` は最初に飛ばした行
    CsaNothingRecognised { line_number: usize, text: String },
    /// どの文字コードでも誤り無く文字列にできなかった
    Undecodable,
}

impl RecordError {
    /// 読み手が、読めない指し手や文を名指して断ったか。読めない行を飛ばしただけ（`NothingRecognised`）や、
    /// 文字にできなかったときは偽
    pub(crate) fn names_a_broken_line(&self) -> bool {
        matches!(self, Self::Kakinoki(_) | Self::Csa(_))
    }
}

impl fmt::Display for RecordError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Kakinoki(e) => write!(f, "at line {}: {e}", e.line_number),
            Self::Csa(e) => write!(f, "at line {}: {e}", e.line_number),
            Self::CsaTheViewerRefuses(reason) => f.write_str(reason),
            Self::JkfNotUtf8 => f.write_str("not UTF-8"),
            Self::JkfJson(e) => e.fmt(f),
            Self::JkfRecord(e) => e.fmt(f),
            Self::JkfNoBoard => f.write_str("initial: preset OTHER has no board"),
            Self::NothingRecognised { line_number, text } => {
                write!(f, "at line {line_number}: no line could be read: {text}")
            }
            Self::CsaNothingRecognised { line_number, text } => {
                write!(
                    f,
                    "at line {line_number}: no CSA statement could be read: {text}"
                )
            }
            Self::Undecodable => f.write_str("decode error"),
        }
    }
}

/// 読み手の理由を、そのまま利用者に出せる文言にする。
///
/// **形式ごとの案内を持つのはここだけ。** 総当たりを掛けない JKF は
/// `kifu_reader::read_path_inner` から直に、掛ける3形式は候補を選んだあとの
/// `encoding::describe` から呼ばれる。どちらの経路でも同じ案内が出る。
///
/// [`KifuReadError::ParseFailed`] の doc が定めた「何が読めなかったかと
/// 次に何をすればよいか」を満たすのはこの関数の仕事。読み手の文言は
/// **行番号と読めなかった行の本文**を持っていて役に立つので捨てないが、
/// 利用者の言葉ではない。前に1文を置いて、何をすればよいかを言う。
///
/// **案内を先に、読み手の引用を後ろに置く。** どのマッチアームも組み上がりを
/// [`parse_failed`] がもう一度刈るので、引用の後ろに置いた案内は
/// 引用が長いときに丸ごと落ちる。
///
/// **埋め込む前に [`for_screen`] を通す。** 読み手の文言は読めなかった行を引用するので、
/// 改行の無いファイルではファイルの中身がまるごと1本の `String` になる。
pub(crate) fn unreadable_record(e: RecordError) -> String {
    let by_reader = for_screen(&e);
    match e {
        RecordError::JkfNotUtf8 => {
            "UTF-8 として読めませんでした。Shift_JIS で保存されている可能性があります。\
             UTF-8 で保存し直してください"
                .to_owned()
        }
        RecordError::Csa(_)
        | RecordError::CsaTheViewerRefuses(_)
        | RecordError::CsaNothingRecognised { .. } => format!(
            "CSA として読めません。V2.2 のヘッダと手番行（+ か -）があるか\
             確認してください（{by_reader}）"
        ),
        RecordError::JkfJson(_) => format!(
            "JKF（JSON）として壊れています。元のアプリで書き出し直してください\
             （{by_reader}）"
        ),
        RecordError::Kakinoki(_) | RecordError::NothingRecognised { .. } => format!(
            "棋譜として読めない行があります。その行を直すか、\
             拡張子が中身と合っているか確認してください:\n{by_reader}"
        ),
        RecordError::Undecodable => format!(
            "文字として読めませんでした。棋譜ではないファイルに棋譜の拡張子が\
             付いていないか確認してください（{by_reader}）"
        ),
        RecordError::JkfRecord(_) | RecordError::JkfNoBoard => format!(
            "書かれている手が局面に合いません。手合割の名前がこのアプリの知っている\
             ものか、その手数のところで指し手が書き写せているか確認してください\
             （{by_reader}）"
        ),
    }
}

/// 読めなかった理由を、**このファイルが検索に出ないこと**を添えて警告にする
pub(crate) fn parse_failed(e: impl std::fmt::Display) -> KifuReadError {
    KifuReadError::ParseFailed(for_screen(&e).followed_by("。このファイルの局面は検索に出ません"))
}

/// 開けなかったファイルの警告
pub(crate) fn cannot_open(e: std::io::Error) -> KifuReadError {
    parse_failed(cannot_open_reason(&e))
}

/// 開けなかった理由を、利用者のすることが分かる一文にする。`io::Error` の綴りは内部の語なので出さない
pub(crate) fn cannot_open_reason(e: &std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::PermissionDenied => {
            "ファイルを開く権限がありません。権限を確認するか、この場所を索引から除外してください"
                .to_owned()
        }
        std::io::ErrorKind::NotFound => "索引を作成している間にファイルが無くなりました".to_owned(),
        _ => {
            "ファイルを読めませんでした。ディスクやネットワークの接続を確認してください".to_owned()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 画面に出る文言に内部の語彙が混じらないこと。
    ///
    /// **`io::Error` の `Display` は内部の綴り**（`Permission denied (os error 13)`）。
    /// 素で流すと、利用者は自分に関係のある文字列だと読んで検索する。
    #[test]
    fn no_open_failure_message_carries_internal_words() {
        use std::io::ErrorKind;
        for kind in [
            ErrorKind::PermissionDenied,
            ErrorKind::NotFound,
            ErrorKind::Other,
        ] {
            let m = cannot_open_reason(&std::io::Error::new(kind, "os error 13"));
            for internal in ["os error", "ErrorKind", "Err", "read_dir"] {
                assert!(
                    !m.contains(internal),
                    "内部の識別子が画面に出る（{internal}）: {m}"
                );
            }
            assert!(!m.is_empty(), "文言が無い（{kind:?}）");
        }
        // **直せるものだけ「ください」と言う。** 索引を組んでいる間に消えた
        // ファイルには利用者のすることが無いので、案内を足すと直せないものを
        // 直しに行かせる
        for kind in [ErrorKind::PermissionDenied, ErrorKind::Other] {
            let m = cannot_open_reason(&std::io::Error::new(kind, "os error 13"));
            assert!(m.contains("ください"), "次に何をすればよいかが無い: {m}");
        }
    }
}
