//! ファイルのプロパティの名前と、コードの名前の変換。
//!
//! ファイルの名前は、v0.6.0 以前のアプリと同じである。変更すると、利用者が旧いバージョンに戻した場合に、
//! 値を読み取れない。

use serde_json::{Map, Value};

/// 1つのプロパティの、ファイルの名前（`stored`）とコードの名前（`code`）。
pub struct StoredName {
    stored: &'static str,
    code: &'static str,
}

/// `app.json` の、エンジンのフォルダのパス。
pub const ENGINE_ROOT: StoredName = StoredName {
    stored: "ai_root",
    code: "engine_root",
};

/// `engine_presets.json` のプリセットの、評価関数と定跡のフォルダの名前。
pub const PROFILE_NAME: StoredName = StoredName {
    stored: "aiName",
    code: "profileName",
};

impl StoredName {
    /// ファイルから読み取った `properties` の名前を、コードの名前に変更する。両方の名前がある場合は、
    /// ファイルの名前の値を使用する。
    pub fn to_code(&self, properties: Map<String, Value>) -> Map<String, Value> {
        rename(properties, self.stored, self.code)
    }

    /// ファイルに書き込む `properties` の名前を、ファイルの名前に変更する。両方の名前がある場合は、
    /// コードの名前の値を使用する。
    pub fn to_stored(&self, properties: Map<String, Value>) -> Map<String, Value> {
        rename(properties, self.code, self.stored)
    }
}

fn rename(mut properties: Map<String, Value>, from: &str, to: &str) -> Map<String, Value> {
    if !properties.contains_key(from) {
        return properties;
    }
    properties.shift_remove(to);
    properties
        .into_iter()
        .map(|(name, value)| {
            if name == from {
                (to.to_owned(), value)
            } else {
                (name, value)
            }
        })
        .collect()
}
