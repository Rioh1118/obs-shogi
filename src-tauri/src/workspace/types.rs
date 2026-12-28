//! ファイルツリーを画面に渡す形式。

use serde::{Deserialize, Serialize};

/// ファイルツリーの1つの行。ワークスペース、フォルダ、棋譜のどれかを表す。
#[derive(Serialize, Deserialize, Debug, Clone, ts_rs::TS)]
pub struct FileTreeNode {
    /// 1回の走査の中で一意の識別子。走査ごとに割り当て直すので、別の走査の値と比較できない
    pub id: String,
    pub name: String,
    pub path: String,
    #[serde(rename = "isDir")]
    pub is_dir: bool,
    /// フォルダの直下の行。棋譜の場合と、表示する行が1つもないフォルダの場合は `None` になる
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub children: Option<Vec<FileTreeNode>>,
    /// 走査の上限に達したので、`children` に含めていない行がある場合に `true` になる。深さの上限のフォルダは、
    /// 内容を確認しないで `true` にする
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(optional, as = "Option<bool>")]
    pub truncated: bool,
    /// 更新時刻（UNIX 時刻の秒）。取得できない場合と、1970年より前の場合は `None` になる
    #[serde(rename = "lastModified", skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_modified: Option<i64>,
    /// ファイルのバイト数。フォルダの場合は `None` になる
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub size: Option<u64>,
    /// 小文字に変換した拡張子。フォルダの場合は `None` になる
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub extension: Option<String>,
}
