//! 索引を作成している間に発生した問題についての、画面に表示する警告。
//!
//! 走査の失敗、読み取れない場所、処理の異常終了についての文を隠蔽する。
//! 棋譜を読み取れない理由の文は `read` が作成する。

use std::collections::HashSet;
use std::path::Path;

use serde::Serialize;

use crate::search::message::{for_screen, path_for_screen, ScreenMessage};
use crate::search::scan::ScanError;

/// `EVT_INDEX_WARN` の警告の対象。画面は、`Place` の警告を `File` の警告より先に表示する。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum IndexWarnKind {
    /// ワークスペース、または読み取れなかった場所
    Place,
    /// 1つの棋譜
    File,
}

/// `EVT_INDEX_WARN` のペイロード。索引を作成している間に発生した、1件の問題を表す。
///
/// 棋譜の一部だけを索引に追加した場合も発行するので、棋譜の全体が索引にないことを意味しない。
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct IndexWarnPayload {
    kind: IndexWarnKind,
    /// 警告の対象のパス。場所が分からない場合は空の文字列である
    path: String,
    message: ScreenMessage,
}

/// 走査が失敗した時点で、前の索引が残っているかどうか。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IndexSurvival {
    /// 残っている。差分だけを適用していない
    Kept,
    /// 残っていない。検索の結果は0件になる
    Gone,
}

impl IndexWarnPayload {
    /// 1つの棋譜についての警告を作成する。
    pub fn file(path: &Path, message: ScreenMessage) -> Self {
        Self {
            kind: IndexWarnKind::File,
            path: path_for_screen(path.to_string_lossy()),
            message,
        }
    }

    /// ワークスペースの走査の失敗についての警告を作成する。
    pub fn scan_failed(root: &Path, reason: &ScanError, survival: IndexSurvival) -> Self {
        Self::place(root.to_string_lossy(), scan_failure(reason, survival))
    }

    /// 走査で読み取れなかった場所についての警告を作成する。読み取れなかった場所がない場合は、空の一覧を返す。
    ///
    /// `carried` は、`unreadable` のうち、前の走査の結果を引き継いだ場所の集合である。
    /// 引き継いだ場所の棋譜は検索の結果に残り、その他の場所の棋譜は残らないので、別の警告にする。
    /// `unknown_gaps` が `true` の場合は、場所が分からない失敗の警告を、空のパスで追加する。
    pub fn unreadable(
        unreadable: &[String],
        unknown_gaps: bool,
        carried: &HashSet<String>,
        survival: IndexSurvival,
    ) -> Vec<Self> {
        let (kept, lost): (Vec<&String>, Vec<&String>) = unreadable
            .iter()
            .partition(|place| carried.contains(place.trim_end_matches('/')));

        let of_group = |places: Vec<&String>, carried_over| {
            let first = places.first()?;
            Some(Self::place(
                first.as_str(),
                unreadable_places(places.len(), carried_over),
            ))
        };
        [
            of_group(lost, false),
            of_group(kept, true),
            unknown_gaps.then(|| Self::place("", unreadable_gaps(survival))),
        ]
        .into_iter()
        .flatten()
        .collect()
    }

    fn place(path: impl Into<String>, message: ScreenMessage) -> Self {
        Self {
            kind: IndexWarnKind::Place,
            path: path_for_screen(path),
            message,
        }
    }
}

/// 走査の失敗について、画面に表示する文を返す。`reason` の `Display` の文字列は含めない。
pub fn scan_failure(reason: &ScanError, survival: IndexSurvival) -> ScreenMessage {
    let (what, how) = match reason {
        ScanError::RootNotFound(_) => (
            "ワークスペースが見つかりません",
            "つないでいるディスクや共有フォルダを確認するか、設定からワークスペースを選択し直してください",
        ),
        ScanError::RootUnreadable(_) => (
            "ワークスペースを読む権限がありません",
            "フォルダの権限を確認するか、設定からワークスペースを選択し直してください",
        ),
        ScanError::Io(_) => (
            "ワークスペースを読めませんでした",
            "ディスクやネットワークの接続を確認してください",
        ),
    };
    let lost = match survival {
        IndexSurvival::Kept => "索引は最後に読めたときのままで、新しくなっていません",
        IndexSurvival::Gone => "索引を作成できていないので、いま検索しても0件になります",
    };
    for_screen(&format_args!("{what}。{lost}。{how}"))
}

/// 1つの棋譜の索引を作成する処理が異常終了したことについて、画面に表示する文を返す。
pub fn indexing_crashed() -> ScreenMessage {
    for_screen(
        &"この棋譜を索引に入れられませんでした。検索には出ません。\
          開き直しても直らないときは、ファイルが壊れていないか確認してください",
    )
}

fn unreadable_places(count: usize, carried_over: bool) -> ScreenMessage {
    let more = if count > 1 {
        format!("（ほか {} 件）", count - 1)
    } else {
        String::new()
    };
    let lost = if carried_over {
        "中の棋譜は前回の索引のまま残ります。ここでの追加・変更は反映されません"
    } else {
        "中の棋譜は索引に入っていないので、検索に出ません"
    };
    for_screen(&format_args!(
        "この場所を読めません{more}。{lost}。権限を確認してください"
    ))
}

fn unreadable_gaps(survival: IndexSurvival) -> ScreenMessage {
    let lost = match survival {
        IndexSurvival::Kept => "どの場所かは分からないので、この回の削除は索引に反映していません",
        IndexSurvival::Gone => "どの場所かは分からないので、索引に入っていない棋譜があります",
    };
    for_screen(&format_args!(
        "ワークスペースの一部を読み取れませんでした。{lost}。\
         ディスクやネットワークの接続を確認してください（次に変更があれば取り直します）"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_message_says_what_was_lost() {
        let known = unreadable_places(2, false);
        assert!(
            known.to_string().contains("検索に出ません"),
            "何が失われたかが無い: {known}"
        );
        assert!(
            known.to_string().contains("ほか 1 件"),
            "件数が出ていない: {known}"
        );

        let unknown = unreadable_gaps(IndexSurvival::Kept);
        assert!(
            unknown.to_string().contains("削除は索引に反映していません"),
            "抑止したことを言っていない: {unknown}"
        );
    }

    #[test]
    fn carried_over_files_are_not_described_as_gone() {
        let carried = unreadable_places(1, true);
        assert!(
            !carried.to_string().contains("検索に出ません"),
            "引き継いだ棋譜を「出ない」と言っている: {carried}"
        );
        assert!(
            carried.to_string().contains("前回の索引のまま残ります"),
            "何が起きたかを言っていない: {carried}"
        );
    }

    #[test]
    fn no_user_message_carries_internal_words() {
        let messages = [
            unreadable_places(1, false),
            unreadable_gaps(IndexSurvival::Kept),
            unreadable_gaps(IndexSurvival::Gone),
            scan_failure(&ScanError::RootNotFound("/w".into()), IndexSurvival::Kept),
            scan_failure(&ScanError::RootUnreadable("/w".into()), IndexSurvival::Kept),
            scan_failure(
                &ScanError::Io(std::io::Error::other("x")),
                IndexSurvival::Gone,
            ),
            indexing_crashed(),
        ];
        for m in messages {
            for internal in [
                "io error",
                "root directory",
                "panicked",
                "spawn_blocking",
                "join",
                "read_dir",
                "unknown_gaps",
                "Err",
            ] {
                assert!(
                    !m.to_string().contains(internal),
                    "内部の識別子が画面に出る（{internal}）: {m}"
                );
            }
            assert!(
                m.to_string().contains("ください"),
                "次に何をすればよいかが無い: {m}"
            );
        }
    }

    fn places(v: &[&str]) -> HashSet<String> {
        v.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn each_place_is_told_what_actually_happened_to_it() {
        let unreadable = vec!["/w/新規".to_string(), "/w/既存".to_string()];
        let ws = IndexWarnPayload::unreadable(
            &unreadable,
            false,
            &places(&["/w/既存"]),
            IndexSurvival::Kept,
        );

        let lost = ws
            .iter()
            .find(|w| w.path == "/w/新規")
            .expect("引き継げなかった場所の警告が無い");
        assert!(
            lost.message.to_string().contains("検索に出ません"),
            "索引に入っていない場所を「残る」と言っている: {}",
            lost.message
        );

        let kept = ws
            .iter()
            .find(|w| w.path == "/w/既存")
            .expect("引き継げた場所の警告が無い");
        assert!(
            kept.message
                .to_string()
                .contains("前回の索引のまま残ります"),
            "引き継げた棋譜を「出ない」と言っている: {}",
            kept.message
        );

        for w in [lost, kept] {
            assert!(
                !w.message.to_string().contains("ほか"),
                "1件しか無い組が他の組の件数を数えている: {}",
                w.message
            );
        }
    }

    #[test]
    fn the_count_belongs_to_its_own_group() {
        let unreadable = vec!["/w/a".to_string(), "/w/b".to_string(), "/w/c".to_string()];
        let ws = IndexWarnPayload::unreadable(
            &unreadable,
            false,
            &places(&["/w/c"]),
            IndexSurvival::Kept,
        );

        let lost = ws.iter().find(|w| w.path == "/w/a").expect("組が無い");
        assert!(
            lost.message.to_string().contains("ほか 1 件"),
            "2件の組が自分の件数を言っていない: {}",
            lost.message
        );
        let kept = ws.iter().find(|w| w.path == "/w/c").expect("組が無い");
        assert!(
            !kept.message.to_string().contains("ほか"),
            "1件の組が他の組まで数えている: {}",
            kept.message
        );
    }

    #[test]
    fn warnings_about_places_say_they_are_about_places() {
        let ws = IndexWarnPayload::unreadable(
            &["/w/a".to_string()],
            true,
            &HashSet::new(),
            IndexSurvival::Kept,
        );
        assert_eq!(ws.len(), 2, "場所の分からない失敗が別の1件になっていない");
        for w in &ws {
            assert_eq!(w.kind, IndexWarnKind::Place, "種類が place でない: {w:?}");
        }
    }

    #[test]
    fn nothing_unreadable_says_nothing() {
        assert!(
            IndexWarnPayload::unreadable(&[], false, &HashSet::new(), IndexSurvival::Kept)
                .is_empty()
        );
    }

    #[test]
    fn a_thrown_away_index_is_not_described_as_intact() {
        let e = ScanError::RootNotFound("/w".into());
        let kept = scan_failure(&e, IndexSurvival::Kept);
        assert!(
            kept.to_string().contains("最後に読めたときのまま"),
            "{kept}"
        );

        let gone = scan_failure(&e, IndexSurvival::Gone);
        assert!(
            !gone.to_string().contains("最後に読めたときのまま"),
            "捨てた索引を「残っている」と言っている: {gone}"
        );
        assert!(
            gone.to_string().contains("0件"),
            "何が起きるかを言っていない: {gone}"
        );
    }
}
