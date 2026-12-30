//! プリセットと、読み込みと保存の結果の型。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;

/// 1件のプリセット。`id` 以外のプロパティは、ファイルにない場合に既定値になる。
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct EnginePreset {
    pub id: String,
    pub label: String,

    /// 評価関数と定跡のフォルダの名前。ファイルのプロパティの名前は `aiName` である。
    pub profile_name: String,

    pub engine_path: String,
    pub eval_file_path: String,

    pub book_enabled: bool,
    pub book_file_path: Option<String>,

    pub options: HashMap<String, String>,
    pub analysis: Option<AnalysisDefaults>,

    /// このバージョンが定義していないプロパティ。読み込んだ値を、保存するときに書き込む。
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl EnginePreset {
    pub(super) fn has_id(&self) -> bool {
        !self.id.trim().is_empty()
    }
}

/// プリセットごとの、検討の終了条件と詰み探索の設定。
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AnalysisDefaults {
    pub time_seconds: Option<u32>,
    pub depth: Option<u32>,
    pub nodes: Option<u64>,
    pub mate_search: Option<bool>,
    /// `EnginePreset::extra` と同じ。
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// ファイルを読み込んだ結果。
#[derive(Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct LoadedPresets {
    /// 形式は、フロントエンドの `EnginePreset` が定義する。
    #[ts(type = "unknown[]")]
    pub presets: Vec<EnginePreset>,
    /// 読み込んだ時点の内容を識別する値。保存するときに指定する。
    /// ファイルがない場合と、読み取れない場合は `None` である。
    pub revision: Option<String>,
    /// `false` の場合は、保存が失敗する。
    pub writable: bool,
    /// 読み取れないので `presets` に含めていない件数。保存しても、ファイルから削除しない。
    /// 新しいバージョンのファイルの場合は、数えないで0にする。
    pub unreadable_count: usize,
    pub load_notice: Option<PresetsLoadNotice>,
}

/// 読み込みで、利用者に通知する結果。`reason` は OS またはライブラリのエラーの文である。
#[derive(Serialize, Debug, PartialEq, Eq, ts_rs::TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PresetsLoadNotice {
    /// 旧いバージョンの形式を変換した。`backup` は、変換の前の内容を保存したファイルのパスである。
    Migrated {
        from: u64,
        backup: String,
    },
    /// 変換の前の内容を保存できないので、変換していない。
    BackupFailed {
        reason: String,
    },
    MigrationFailed {
        reason: String,
    },
    /// プリセットの形式として読み取れないファイルを、`destination` に移動した。
    Recovered {
        destination: String,
    },
    /// プリセットの形式として読み取れないファイルを、移動できない。
    NotRecovered {
        reason: String,
    },
    NewerVersion {
        version: u64,
    },
    Unreadable {
        reason: String,
    },
}

/// 保存の失敗の種類。どの失敗でも、ファイルは変更しない。
#[derive(Serialize, Debug, PartialEq, Eq, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum SaveFailureKind {
    /// 読み込んだ後に、ファイルの内容が変わった。
    Conflict,
    /// ファイルを読み取れないか、このバージョンが書き込める形式ではない。
    ReadOnly,
    Io,
    /// `id` が空のプリセットがある。
    Invalid,
}

#[derive(Serialize, Debug, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub struct SaveFailure {
    pub kind: SaveFailureKind,
    /// ログのための文。
    pub message: String,
}

impl SaveFailure {
    pub(crate) fn new(kind: SaveFailureKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}
