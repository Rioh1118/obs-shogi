//! エンジンのプリセットのファイル（`engine_presets.json`）の読み書きと、旧いバージョンの形式からの変換。
//!
//! 条件と結果の組み合わせは `docs/state-transitions/presets-file.md` に記載している。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    collections::HashMap,
    fs, io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

use ::fs::write::atomic_write;

use crate::stored_names::PROFILE_NAME;

const PRESETS_FILE: &str = "engine_presets.json";

/// このバージョンが書き込むファイルの形式の番号。
pub const CURRENT_VERSION: u64 = 2;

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

    #[serde(flatten)]
    /// このバージョンが定義していないプロパティ。読み込んだ値を、保存するときに書き込む。
    pub extra: Map<String, Value>,
}

/// プリセットごとの、検討の終了条件と詰み探索の設定。
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AnalysisDefaults {
    pub time_seconds: Option<u32>,
    pub depth: Option<u32>,
    pub nodes: Option<u64>,
    pub mate_search: Option<bool>,
    #[serde(flatten)]
    /// `EnginePreset::extra` と同じ。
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
    fn new(kind: SaveFailureKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

fn presets_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// 設定のフォルダのファイルに、`load_from` を実行する。
///
/// # エラー
///
/// 設定のフォルダのパスを取得できない場合に返す。ファイルを読み取れない場合は、`LoadedPresets::load_notice` で返す。
pub fn load(app: &AppHandle) -> Result<LoadedPresets, String> {
    Ok(load_from(&presets_dir(app)?, SystemTime::now()))
}

/// 設定のフォルダのファイルに、`save_to` を実行する。
///
/// # エラー
///
/// `save_to` のエラーに加えて、設定のフォルダのパスを取得できない場合に `SaveFailureKind::Io` を返す。
pub fn save(
    app: &AppHandle,
    presets: Vec<EnginePreset>,
    expected_revision: Option<&str>,
) -> Result<String, SaveFailure> {
    let dir = presets_dir(app).map_err(|e| SaveFailure::new(SaveFailureKind::Io, e))?;
    save_to(&dir, presets, expected_revision)
}

fn revision_of(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}-{}", bytes.len())
}

fn timestamp(now: SystemTime) -> u64 {
    now.duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn unused_path(dir: &Path, stem: &str, suffix: &str, now: SystemTime) -> PathBuf {
    let base = format!("{stem}-{}", timestamp(now));
    let mut candidate = dir.join(format!("{base}{suffix}"));
    let mut n = 1;
    while candidate.exists() {
        candidate = dir.join(format!("{base}-{n}{suffix}"));
        n += 1;
    }
    candidate
}

enum VersionField {
    Missing,
    Known(u64),
    Newer(u64),
    Invalid,
}

fn version_field(value: Option<&Value>) -> VersionField {
    let Some(value) = value else {
        return VersionField::Missing;
    };
    if value.is_null() {
        return VersionField::Missing;
    }
    let version = match (value.as_u64(), value.as_f64()) {
        (Some(v), _) => v,
        (None, Some(f)) if f.is_finite() && f >= 0.0 && f.fract() == 0.0 => {
            if f > u64::MAX as f64 {
                return VersionField::Newer(u64::MAX);
            }
            f as u64
        }
        _ => return VersionField::Invalid,
    };
    if version > CURRENT_VERSION {
        VersionField::Newer(version)
    } else {
        VersionField::Known(version)
    }
}

enum Parsed {
    Readable {
        version: u64,
        presets: Vec<EnginePreset>,
        unreadable: Vec<Value>,
        extra: Map<String, Value>,
    },
    Newer {
        version: u64,
        presets: Vec<EnginePreset>,
    },
    Broken,
}

fn upgrade(_from: u64, top: Map<String, Value>) -> Map<String, Value> {
    top
}

fn split_entries(entries: Vec<Value>) -> (Vec<EnginePreset>, Vec<Value>) {
    let mut presets = Vec::new();
    let mut unreadable = Vec::new();
    for entry in entries {
        let named_as_code = match entry.clone() {
            Value::Object(properties) => Value::Object(PROFILE_NAME.to_code(properties)),
            other => other,
        };
        match serde_json::from_value::<EnginePreset>(named_as_code) {
            Ok(preset) if !preset.id.trim().is_empty() => presets.push(preset),
            _ => unreadable.push(entry),
        }
    }
    (presets, unreadable)
}

fn parse(bytes: &[u8]) -> Parsed {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    let Ok(Value::Object(mut top)) = serde_json::from_slice::<Value>(bytes) else {
        return Parsed::Broken;
    };
    let version = match version_field(top.get("version")) {
        VersionField::Invalid => return Parsed::Broken,
        VersionField::Newer(version) => {
            let presets = match top.remove("presets") {
                Some(Value::Array(entries)) => split_entries(entries).0,
                _ => Vec::new(),
            };
            return Parsed::Newer { version, presets };
        }
        VersionField::Missing => 1,
        VersionField::Known(version) => version,
    };
    top.remove("version");
    let mut top = upgrade(version, top);
    let entries = match top.remove("presets") {
        None => Vec::new(),
        Some(Value::Array(entries)) => entries,
        Some(_) => return Parsed::Broken,
    };
    let (presets, unreadable) = split_entries(entries);
    Parsed::Readable {
        version,
        presets,
        unreadable,
        extra: top,
    }
}

fn render(
    presets: &[EnginePreset],
    unreadable: &[Value],
    extra: &Map<String, Value>,
) -> Result<Vec<u8>, String> {
    let mut top = extra.clone();
    top.insert("version".to_string(), Value::from(CURRENT_VERSION));
    let mut entries = Vec::with_capacity(presets.len() + unreadable.len());
    for preset in presets {
        let Value::Object(properties) = serde_json::to_value(preset).map_err(|e| e.to_string())?
        else {
            return Err("a preset is not a JSON object".to_string());
        };
        entries.push(Value::Object(PROFILE_NAME.to_stored(properties)));
    }
    entries.extend(unreadable.iter().cloned());
    top.insert("presets".to_string(), Value::Array(entries));
    serde_json::to_vec_pretty(&Value::Object(top)).map_err(|e| e.to_string())
}

fn empty(
    revision: Option<String>,
    writable: bool,
    load_notice: Option<PresetsLoadNotice>,
) -> LoadedPresets {
    LoadedPresets {
        presets: Vec::new(),
        revision,
        writable,
        unreadable_count: 0,
        load_notice,
    }
}

fn back_up_original(dir: &Path, from: u64, bytes: &[u8], now: SystemTime) -> io::Result<PathBuf> {
    let name = format!("engine_presets.v{from}.bak");
    let plain = dir.join(&name);
    let target = match fs::read(&plain) {
        Ok(existing) if existing == bytes => return Ok(plain),
        Ok(_) => unused_path(dir, &name, "", now),
        Err(e) if e.kind() == io::ErrorKind::NotFound => plain,
        Err(e) => return Err(e),
    };
    atomic_write(&target, bytes)?;
    Ok(target)
}

/// `dir` のプリセットのファイルを読み込む。ファイルがない場合は0件を返す。
///
/// 旧いバージョンの形式の場合は、バックアップを作成してから、ファイルを現在の形式に変換する。
/// プリセットの形式として読み取れない場合は、ファイルの名前を変更する。
/// `now` は、この2つの処理が作成するファイルの名前に使用する。
pub fn load_from(dir: &Path, now: SystemTime) -> LoadedPresets {
    let path = dir.join(PRESETS_FILE);
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return empty(None, true, None),
        Err(e) => {
            return empty(
                None,
                false,
                Some(PresetsLoadNotice::Unreadable {
                    reason: e.to_string(),
                }),
            )
        }
    };
    let revision = revision_of(&bytes);

    let (version, presets, unreadable, extra) = match parse(&bytes) {
        Parsed::Broken => {
            let destination = unused_path(dir, "engine_presets.unreadable", ".json", now);
            return match fs::rename(&path, &destination) {
                Ok(()) => empty(
                    None,
                    true,
                    Some(PresetsLoadNotice::Recovered {
                        destination: destination.to_string_lossy().into_owned(),
                    }),
                ),
                Err(e) => empty(
                    Some(revision),
                    false,
                    Some(PresetsLoadNotice::NotRecovered {
                        reason: e.to_string(),
                    }),
                ),
            };
        }
        Parsed::Newer { version, presets } => {
            return LoadedPresets {
                presets,
                revision: Some(revision),
                writable: false,
                unreadable_count: 0,
                load_notice: Some(PresetsLoadNotice::NewerVersion { version }),
            }
        }
        Parsed::Readable {
            version,
            presets,
            unreadable,
            extra,
        } => (version, presets, unreadable, extra),
    };
    let unreadable_count = unreadable.len();
    let loaded =
        |revision: String, writable: bool, load_notice: Option<PresetsLoadNotice>| LoadedPresets {
            presets: presets.clone(),
            revision: Some(revision),
            writable,
            unreadable_count,
            load_notice,
        };

    if version == CURRENT_VERSION {
        return loaded(revision, true, None);
    }

    let backup = match back_up_original(dir, version, &bytes, now) {
        Ok(backup) => backup,
        Err(e) => {
            return loaded(
                revision,
                false,
                Some(PresetsLoadNotice::BackupFailed {
                    reason: e.to_string(),
                }),
            )
        }
    };
    let written = render(&presets, &unreadable, &extra).and_then(|next| {
        let still = fs::read(&path).map_err(|e| e.to_string())?;
        if still != bytes {
            return Err("the presets file changed while it was being migrated".to_string());
        }
        atomic_write(&path, &next).map_err(|e| e.to_string())?;
        Ok(next)
    });
    match written {
        Ok(next) => loaded(
            revision_of(&next),
            true,
            Some(PresetsLoadNotice::Migrated {
                from: version,
                backup: backup.to_string_lossy().into_owned(),
            }),
        ),
        Err(reason) => loaded(
            revision,
            false,
            Some(PresetsLoadNotice::MigrationFailed { reason }),
        ),
    }
}

/// `dir` のプリセットの全体を `presets` に置き換えて、新しい `revision` を返す。
///
/// `expected_revision` には、最後に読み込んだか保存した時点の `revision` を指定する。
/// 読み取れなかったプリセットと、このバージョンが定義していないプロパティは、削除しないで書き込む。
///
/// # エラー
///
/// `SaveFailureKind` に記載した場合に返す。
pub fn save_to(
    dir: &Path,
    presets: Vec<EnginePreset>,
    expected_revision: Option<&str>,
) -> Result<String, SaveFailure> {
    if let Some(bad) = presets.iter().find(|p| p.id.trim().is_empty()) {
        return Err(SaveFailure::new(
            SaveFailureKind::Invalid,
            format!("a preset has an empty id (label: {:?})", bad.label),
        ));
    }

    let path = dir.join(PRESETS_FILE);
    let current = match fs::read(&path) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(SaveFailure::new(SaveFailureKind::ReadOnly, e.to_string())),
    };
    let current_revision = current.as_deref().map(revision_of);
    if current_revision.as_deref() != expected_revision {
        return Err(SaveFailure::new(
            SaveFailureKind::Conflict,
            "the presets file changed after it was read",
        ));
    }

    let (unreadable, extra) = match current.as_deref().map(parse) {
        None => (Vec::new(), Map::new()),
        Some(Parsed::Readable {
            version: CURRENT_VERSION,
            unreadable,
            extra,
            ..
        }) => (unreadable, extra),
        Some(Parsed::Readable { version, .. }) => {
            return Err(SaveFailure::new(
                SaveFailureKind::ReadOnly,
                format!("the presets file is version {version} and has not been migrated"),
            ))
        }
        Some(Parsed::Newer { .. }) => {
            return Err(SaveFailure::new(
                SaveFailureKind::ReadOnly,
                "the presets file was written by a newer version",
            ))
        }
        Some(Parsed::Broken) => {
            return Err(SaveFailure::new(
                SaveFailureKind::ReadOnly,
                "the presets file is not readable JSON",
            ))
        }
    };

    let next = render(&presets, &unreadable, &extra)
        .map_err(|e| SaveFailure::new(SaveFailureKind::Io, e))?;
    atomic_write(&path, &next).map_err(|e| SaveFailure::new(SaveFailureKind::Io, e.to_string()))?;
    Ok(revision_of(&next))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    const V1: &str = r#"{
  "presets": [
    {
      "id": "a",
      "label": "水匠",
      "aiName": "suisho",
      "enginePath": "/ai/engines/YaneuraOu",
      "evalFilePath": "/ai/suisho/eval/nn.bin",
      "bookEnabled": false,
      "bookFilePath": null,
      "options": { "Threads": "4" },
      "analysis": null
    }
  ]
}"#;

    fn at(secs: u64) -> SystemTime {
        UNIX_EPOCH + Duration::from_secs(secs)
    }

    fn dir(tag: &str) -> PathBuf {
        test_support::dir::temp_dir(tag)
    }

    fn file(dir: &Path) -> PathBuf {
        dir.join(PRESETS_FILE)
    }

    fn read_json(path: &Path) -> Value {
        serde_json::from_slice(&fs::read(path).expect("読める")).expect("JSON")
    }

    #[test]
    fn a_v1_file_is_kept_as_is_and_rewritten_as_v2() {
        let dir = dir("presets-v1");
        fs::write(file(&dir), V1).unwrap();

        let loaded = load_from(&dir, at(100));
        assert!(loaded.writable);
        assert_eq!(loaded.presets.len(), 1);
        assert_eq!(loaded.presets[0].label, "水匠");
        let Some(PresetsLoadNotice::Migrated { backup, .. }) = &loaded.load_notice else {
            panic!("移したことを伝えていない: {:?}", loaded.load_notice);
        };
        assert_eq!(
            fs::read(backup).unwrap(),
            V1.as_bytes(),
            "原本がそのまま残っていない"
        );
        assert_eq!(read_json(&file(&dir))["version"], CURRENT_VERSION);

        let again = load_from(&dir, at(200));
        assert_eq!(again.load_notice, None, "2回目も移している");
        assert_eq!(again.revision, loaded.revision);
        assert_eq!(again.presets[0].eval_file_path, "/ai/suisho/eval/nn.bin");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_profile_name_of_v0_6_0_is_read_and_written_under_the_name_in_the_file() {
        let dir = dir("presets-profile-name");
        let v0_6_0 = serde_json::json!({
            "version": 2,
            "presets": [{
                "id": "a",
                "label": "水匠",
                "aiName": "suisho",
                "enginePath": "/ai/engines/YaneuraOu",
                "evalFilePath": "/ai/suisho/eval/nn.bin",
                "bookEnabled": true,
                "bookFilePath": "/ai/suisho/book/user.db",
                "options": { "Threads": "4" },
                "analysis": { "timeSeconds": 5, "depth": null, "nodes": null, "mateSearch": false },
                "reservedNames": ["EvalDir"],
            }, { "label": "id の無い件", "aiName": "kept" }],
        });
        fs::write(file(&dir), v0_6_0.to_string()).unwrap();

        let loaded = load_from(&dir, at(1));
        let sent = serde_json::to_value(&loaded.presets[0]).unwrap();
        assert_eq!(sent["profileName"], "suisho");
        assert_eq!(sent.get("aiName"), None);

        let from_the_screen = vec![serde_json::from_value(sent).unwrap()];
        save_to(&dir, from_the_screen, loaded.revision.as_deref()).expect("書ける");
        assert_eq!(read_json(&file(&dir)), v0_6_0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_newer_file_is_read_with_the_profile_name() {
        let dir = dir("presets-newer-profile-name");
        fs::write(
            file(&dir),
            r#"{"version":99,"presets":[{"id":"a","aiName":"suisho"}]}"#,
        )
        .unwrap();
        assert_eq!(load_from(&dir, at(1)).presets[0].profile_name, "suisho");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_different_v1_does_not_overwrite_the_earlier_backup() {
        let dir = dir("presets-v1-twice");
        fs::write(dir.join("engine_presets.v1.bak"), "older original").unwrap();
        fs::write(file(&dir), V1).unwrap();

        let loaded = load_from(&dir, at(100));
        let Some(PresetsLoadNotice::Migrated { backup, .. }) = &loaded.load_notice else {
            panic!("移していない: {:?}", loaded.load_notice);
        };
        assert_ne!(Path::new(backup), dir.join("engine_presets.v1.bak"));
        assert_eq!(
            fs::read(dir.join("engine_presets.v1.bak")).unwrap(),
            b"older original"
        );
        assert_eq!(fs::read(backup).unwrap(), V1.as_bytes());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn one_broken_entry_does_not_take_the_others_down() {
        let dir = dir("presets-partial");
        fs::write(
            file(&dir),
            r#"{"version":2,"presets":[
                {"id":"a","label":"欄が欠けた件"},
                {"label":"id の無い件","enginePath":"/x"},
                {"id":"c","label":"普通の件","enginePath":"/e","evalFilePath":"/v","bookEnabled":false,"options":{}}
            ]}"#,
        )
        .unwrap();

        let loaded = load_from(&dir, at(1));
        assert!(loaded.writable);
        assert_eq!(loaded.unreadable_count, 1);
        let labels: Vec<_> = loaded.presets.iter().map(|p| p.label.as_str()).collect();
        assert_eq!(labels, ["欄が欠けた件", "普通の件"]);

        let kept: Vec<_> = loaded.presets.into_iter().take(1).collect();
        save_to(&dir, kept, loaded.revision.as_deref()).expect("書ける");
        let written = read_json(&file(&dir));
        let entries = written["presets"].as_array().unwrap();
        assert_eq!(entries.len(), 2, "読めない件が保存で消えた: {written}");
        assert_eq!(entries[1]["label"], "id の無い件");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn fields_it_does_not_know_survive_a_save() {
        let dir = dir("presets-extra");
        fs::write(
            file(&dir),
            r#"{"version":2,"theme":"dark","presets":[{"id":"a","label":"x","futureField":{"n":1}}]}"#,
        )
        .unwrap();

        let loaded = load_from(&dir, at(1));
        save_to(&dir, loaded.presets, loaded.revision.as_deref()).expect("書ける");

        let written = read_json(&file(&dir));
        assert_eq!(written["theme"], "dark", "最上位の知らない欄が消えた");
        assert_eq!(
            written["presets"][0]["futureField"]["n"], 1,
            "1件の知らない欄が消えた"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_newer_version_is_read_but_never_written() {
        let dir = dir("presets-newer");
        let newer = r#"{"version":3,"presets":[{"id":"a","label":"x","values":{"Threads":"8"}}]}"#;
        fs::write(file(&dir), newer).unwrap();

        let loaded = load_from(&dir, at(1));
        assert!(!loaded.writable);
        assert_eq!(
            loaded.load_notice,
            Some(PresetsLoadNotice::NewerVersion { version: 3 })
        );
        assert_eq!(loaded.presets.len(), 1);

        let refused = save_to(&dir, loaded.presets, loaded.revision.as_deref())
            .expect_err("新しい版を書き潰している");
        assert_eq!(refused.kind, SaveFailureKind::ReadOnly);
        assert_eq!(fs::read(file(&dir)).unwrap(), newer.as_bytes());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_broken_file_is_moved_aside_before_starting_empty() {
        let dir = dir("presets-broken");
        let broken = br#"{"presets": [ {"id": "a", "#;
        fs::write(file(&dir), broken).unwrap();

        let loaded = load_from(&dir, at(42));
        assert!(loaded.writable);
        assert!(loaded.presets.is_empty());
        let Some(PresetsLoadNotice::Recovered { destination }) = &loaded.load_notice else {
            panic!("移していない: {:?}", loaded.load_notice);
        };
        assert_eq!(fs::read(destination).unwrap(), broken);
        assert!(
            !file(&dir).exists(),
            "元の場所に残っている（次の保存で上書きされる）"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_top_level_of_the_wrong_shape_counts_as_broken() {
        for body in [r#"{"presets":{}}"#, r#"{"version":"2","presets":[]}"#, "[]"] {
            let dir = dir("presets-shape");
            fs::write(file(&dir), body).unwrap();
            let loaded = load_from(&dir, at(1));
            assert!(
                matches!(
                    loaded.load_notice,
                    Some(PresetsLoadNotice::Recovered { .. })
                ),
                "{body}: {:?}",
                loaded.load_notice
            );
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn a_save_after_someone_else_wrote_is_refused() {
        let dir = dir("presets-conflict");
        fs::write(
            file(&dir),
            r#"{"version":2,"presets":[{"id":"a","label":"x"}]}"#,
        )
        .unwrap();
        let loaded = load_from(&dir, at(1));

        let elsewhere = r#"{"version":2,"presets":[{"id":"b","label":"他で足した"}]}"#;
        fs::write(file(&dir), elsewhere).unwrap();

        let refused = save_to(&dir, loaded.presets, loaded.revision.as_deref())
            .expect_err("他の変更を上書きしている");
        assert_eq!(refused.kind, SaveFailureKind::Conflict);
        assert_eq!(fs::read(file(&dir)).unwrap(), elsewhere.as_bytes());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_first_save_creates_the_file_and_the_revision_chains() {
        let dir = dir("presets-fresh");
        let loaded = load_from(&dir, at(1));
        assert!(loaded.writable);
        assert_eq!(loaded.revision, None);

        let preset = EnginePreset {
            id: "a".to_string(),
            ..EnginePreset::default()
        };
        let first = save_to(&dir, vec![preset.clone()], None).expect("作れる");
        save_to(&dir, vec![preset], Some(&first)).expect("続けて書ける");
        assert_eq!(read_json(&file(&dir))["version"], CURRENT_VERSION);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_empty_id_is_refused() {
        let dir = dir("presets-empty-id");
        let refused = save_to(&dir, vec![EnginePreset::default()], None).expect_err("通している");
        assert_eq!(refused.kind, SaveFailureKind::Invalid);
        assert!(!file(&dir).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn every_kind_goes_on_the_wire_as_camel_case() {
        fn declared(name: &str) -> Vec<String> {
            let source = include_str!("presets.rs");
            let body = source
                .split_once(&format!("pub enum {name} {{"))
                .expect("宣言が見つからない")
                .1;
            body.lines()
                .take_while(|line| *line != "}")
                .map(str::trim)
                .filter(|line| line.starts_with(char::is_uppercase))
                .map(|line| {
                    line.split([' ', ',', '{'])
                        .next()
                        .unwrap_or_default()
                        .to_string()
                })
                .collect()
        }
        fn camel(name: &str) -> String {
            let mut chars = name.chars();
            chars
                .next()
                .map(|first| first.to_lowercase().collect::<String>() + chars.as_str())
                .unwrap_or_default()
        }
        let reason = || "x".to_string();
        let notices = [
            (
                "Migrated",
                PresetsLoadNotice::Migrated {
                    from: 1,
                    backup: reason(),
                },
            ),
            (
                "BackupFailed",
                PresetsLoadNotice::BackupFailed { reason: reason() },
            ),
            (
                "MigrationFailed",
                PresetsLoadNotice::MigrationFailed { reason: reason() },
            ),
            (
                "Recovered",
                PresetsLoadNotice::Recovered {
                    destination: reason(),
                },
            ),
            (
                "NotRecovered",
                PresetsLoadNotice::NotRecovered { reason: reason() },
            ),
            (
                "NewerVersion",
                PresetsLoadNotice::NewerVersion { version: 3 },
            ),
            (
                "Unreadable",
                PresetsLoadNotice::Unreadable { reason: reason() },
            ),
        ];
        let declared_notices = declared("PresetsLoadNotice");
        assert!(declared_notices.len() > 4, "{declared_notices:?}");
        assert_eq!(
            declared_notices.len(),
            notices.len(),
            "見本に無い種類がある: {declared_notices:?}"
        );
        for (name, notice) in &notices {
            assert!(
                declared_notices.iter().any(|d| d == name),
                "{name} が宣言に無い"
            );
            let wire = serde_json::to_value(notice).expect("直列化できる");
            assert_eq!(wire["kind"], camel(name), "{name} の線の綴りが違う");
        }

        let kinds = [
            ("Conflict", SaveFailureKind::Conflict),
            ("ReadOnly", SaveFailureKind::ReadOnly),
            ("Io", SaveFailureKind::Io),
            ("Invalid", SaveFailureKind::Invalid),
        ];
        let declared_kinds = declared("SaveFailureKind");
        assert_eq!(
            declared_kinds.len(),
            kinds.len(),
            "見本に無い種類がある: {declared_kinds:?}"
        );
        for (name, kind) in &kinds {
            assert_eq!(
                serde_json::to_value(kind).expect("直列化できる"),
                camel(name),
                "{name} の線の綴りが違う"
            );
        }
    }

    #[test]
    fn a_newer_version_is_decided_before_the_shape() {
        for body in [
            r#"{"version":3,"presets":{"a":{"id":"a"}}}"#,
            r#"{"version":1e30,"presets":[]}"#,
        ] {
            let dir = dir("presets-newer-shape");
            fs::write(file(&dir), body).unwrap();

            let loaded = load_from(&dir, at(1));
            assert!(!loaded.writable, "{body}");
            assert!(
                matches!(
                    loaded.load_notice,
                    Some(PresetsLoadNotice::NewerVersion { .. })
                ),
                "{body}: {:?}",
                loaded.load_notice
            );
            assert_eq!(fs::read(file(&dir)).unwrap(), body.as_bytes(), "{body}");
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn hand_edited_forms_are_read_rather_than_moved_aside() {
        let cases: [(&[u8], bool); 3] = [
            (
                b"\xEF\xBB\xBF{\"version\":2,\"presets\":[{\"id\":\"a\"}]}",
                false,
            ),
            (b"{\"version\":2.0,\"presets\":[{\"id\":\"a\"}]}", false),
            (b"{\"version\":null,\"presets\":[{\"id\":\"a\"}]}", true),
        ];
        for (body, migrates) in cases {
            let dir = dir("presets-hand-edited");
            fs::write(file(&dir), body).unwrap();

            let loaded = load_from(&dir, at(1));
            assert!(loaded.writable);
            assert_eq!(
                loaded.presets.len(),
                1,
                "{:?}",
                String::from_utf8_lossy(body)
            );
            assert_eq!(
                matches!(loaded.load_notice, Some(PresetsLoadNotice::Migrated { .. })),
                migrates,
                "{:?}",
                loaded.load_notice
            );
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn a_negative_version_counts_as_broken() {
        let dir = dir("presets-negative");
        fs::write(file(&dir), r#"{"version":-1,"presets":[]}"#).unwrap();
        let loaded = load_from(&dir, at(1));
        assert!(matches!(
            loaded.load_notice,
            Some(PresetsLoadNotice::Recovered { .. })
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_unmigrated_file_is_never_overwritten() {
        let dir = dir("presets-unmigrated");
        fs::write(file(&dir), V1).unwrap();

        let refused = save_to(&dir, Vec::new(), Some(&revision_of(V1.as_bytes())))
            .expect_err("古い版を原本を残さずに上書きしている");
        assert_eq!(refused.kind, SaveFailureKind::ReadOnly);
        assert_eq!(fs::read(file(&dir)).unwrap(), V1.as_bytes());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn fields_it_does_not_know_inside_analysis_survive_a_save() {
        let dir = dir("presets-analysis-extra");
        fs::write(
            file(&dir),
            r#"{"version":2,"presets":[{"id":"a","analysis":{"depth":3,"multiPv":5}}]}"#,
        )
        .unwrap();

        let loaded = load_from(&dir, at(1));
        save_to(&dir, loaded.presets, loaded.revision.as_deref()).expect("書ける");

        let written = read_json(&file(&dir));
        assert_eq!(written["presets"][0]["analysis"]["multiPv"], 5);
        assert_eq!(written["presets"][0]["analysis"]["depth"], 3);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_revision_depends_only_on_the_bytes() {
        assert_eq!(revision_of(b"abc"), revision_of(b"abc"));
        assert_ne!(revision_of(b"abc"), revision_of(b"abd"));
        assert_eq!(revision_of(b""), "cbf29ce484222325-0");
    }

    #[test]
    fn a_broken_file_moves_to_a_name_that_avoids_earlier_ones() {
        let dir = dir("presets-broken-twice");
        fs::write(dir.join("engine_presets.unreadable-42.json"), "first").unwrap();
        fs::write(dir.join("engine_presets.unreadable-42-1.json"), "second").unwrap();
        fs::write(file(&dir), "{").unwrap();

        let loaded = load_from(&dir, at(42));
        let Some(PresetsLoadNotice::Recovered { destination }) = &loaded.load_notice else {
            panic!("移していない: {:?}", loaded.load_notice);
        };
        assert_eq!(
            Path::new(destination),
            dir.join("engine_presets.unreadable-42-2.json")
        );
        assert_eq!(
            fs::read(dir.join("engine_presets.unreadable-42.json")).unwrap(),
            b"first"
        );
        assert_eq!(
            fs::read(dir.join("engine_presets.unreadable-42-1.json")).unwrap(),
            b"second"
        );
        assert_eq!(loaded.revision, None);
        save_to(&dir, Vec::new(), None).expect("移した後は版なしで書ける");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_fractional_version_counts_as_broken() {
        let dir = dir("presets-fractional");
        fs::write(file(&dir), r#"{"version":2.5,"presets":[]}"#).unwrap();
        let loaded = load_from(&dir, at(1));
        assert!(
            matches!(
                loaded.load_notice,
                Some(PresetsLoadNotice::Recovered { .. })
            ),
            "{:?}",
            loaded.load_notice
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_file_without_presets_reads_as_empty() {
        let dir = dir("presets-no-entries");
        fs::write(file(&dir), r#"{"version":2,"theme":"dark"}"#).unwrap();

        let loaded = load_from(&dir, at(1));
        assert!(loaded.writable);
        assert_eq!(loaded.load_notice, None);
        assert!(loaded.presets.is_empty());

        save_to(&dir, Vec::new(), loaded.revision.as_deref()).expect("書ける");
        assert_eq!(read_json(&file(&dir))["theme"], "dark");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_blank_id_counts_as_empty() {
        let dir = dir("presets-blank-id");
        fs::write(
            file(&dir),
            r#"{"version":2,"presets":[{"id":"  ","label":"空白"},{"id":"a"}]}"#,
        )
        .unwrap();

        let loaded = load_from(&dir, at(1));
        assert_eq!(loaded.presets.len(), 1);
        assert_eq!(loaded.unreadable_count, 1);

        let blank = EnginePreset {
            id: "  ".to_string(),
            ..EnginePreset::default()
        };
        let refused =
            save_to(&dir, vec![blank], loaded.revision.as_deref()).expect_err("通している");
        assert_eq!(refused.kind, SaveFailureKind::Invalid);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_same_original_reuses_the_existing_backup() {
        let dir = dir("presets-v1-same");
        fs::write(dir.join("engine_presets.v1.bak"), V1).unwrap();
        fs::write(file(&dir), V1).unwrap();

        let loaded = load_from(&dir, at(100));
        let Some(PresetsLoadNotice::Migrated { backup, .. }) = &loaded.load_notice else {
            panic!("移していない: {:?}", loaded.load_notice);
        };
        assert_eq!(Path::new(backup), dir.join("engine_presets.v1.bak"));
        let backups = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".bak"))
            .count();
        assert_eq!(backups, 1, "同じ原本の `.bak` を増やしている");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_original_that_cannot_be_kept_is_not_migrated() {
        let dir = dir("presets-backup-failed");
        fs::create_dir(dir.join("engine_presets.v1.bak")).unwrap();
        fs::write(file(&dir), V1).unwrap();

        let loaded = load_from(&dir, at(100));
        assert!(!loaded.writable);
        assert!(
            matches!(
                loaded.load_notice,
                Some(PresetsLoadNotice::BackupFailed { .. })
            ),
            "{:?}",
            loaded.load_notice
        );
        assert_eq!(loaded.presets.len(), 1);
        assert_eq!(fs::read(file(&dir)).unwrap(), V1.as_bytes());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_unreadable_file_is_neither_treated_as_missing_nor_written() {
        let dir = dir("presets-unreadable");
        fs::create_dir(file(&dir)).unwrap();

        let loaded = load_from(&dir, at(1));
        assert!(!loaded.writable);
        assert_eq!(loaded.revision, None);
        assert!(
            matches!(
                loaded.load_notice,
                Some(PresetsLoadNotice::Unreadable { .. })
            ),
            "{:?}",
            loaded.load_notice
        );

        let refused = save_to(&dir, Vec::new(), None).expect_err("読めないファイルへ書いている");
        assert_eq!(refused.kind, SaveFailureKind::ReadOnly);
        assert!(file(&dir).is_dir());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_save_after_the_file_was_removed_is_refused() {
        let dir = dir("presets-removed");
        fs::write(
            file(&dir),
            r#"{"version":2,"presets":[{"id":"a","label":"x"}]}"#,
        )
        .unwrap();
        let loaded = load_from(&dir, at(1));
        fs::remove_file(file(&dir)).unwrap();

        let refused = save_to(&dir, loaded.presets, loaded.revision.as_deref())
            .expect_err("消えたファイルを作り直している");
        assert_eq!(refused.kind, SaveFailureKind::Conflict);
        assert!(!file(&dir).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_broken_file_is_never_overwritten() {
        let dir = dir("presets-broken-kept");
        let broken = br#"{"presets": [ {"id": "a", "#;
        fs::write(file(&dir), broken).unwrap();

        let refused = save_to(&dir, Vec::new(), Some(&revision_of(broken)))
            .expect_err("壊れたファイルを上書きしている");
        assert_eq!(refused.kind, SaveFailureKind::ReadOnly);
        assert_eq!(fs::read(file(&dir)).unwrap(), broken);
        let _ = fs::remove_dir_all(&dir);
    }
}
