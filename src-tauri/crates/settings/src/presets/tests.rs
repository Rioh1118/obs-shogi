use super::contents::{revision_of, Document, CURRENT_VERSION, PRESETS_FILE};
use super::load::{load_from, replace_original};
use super::save::save_to;
use super::types::{EnginePreset, PresetsLoadNotice, SaveFailureKind};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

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
        let source = include_str!("types.rs");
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
    let refused = save_to(&dir, vec![blank], loaded.revision.as_deref()).expect_err("通している");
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

#[cfg(unix)]
#[test]
fn f3x_a_broken_file_that_cannot_be_moved_is_opened_read_only() {
    use std::os::unix::fs::PermissionsExt;
    let dir = dir("presets-broken-stuck");
    fs::write(file(&dir), "{").unwrap();
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o500)).unwrap();

    let loaded = load_from(&dir, at(1));
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();

    assert!(!loaded.writable);
    assert!(loaded.presets.is_empty());
    assert_eq!(loaded.revision, Some(revision_of(b"{")));
    assert!(
        matches!(
            loaded.load_notice,
            Some(PresetsLoadNotice::NotRecovered { .. })
        ),
        "{:?}",
        loaded.load_notice
    );
    assert_eq!(fs::read(file(&dir)).unwrap(), b"{");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn f1b_a_backup_that_cannot_be_written_stops_the_migration() {
    let dir = dir("presets-backup-unwritable");
    fs::create_dir(dir.join("engine_presets.v1.bak.tmp")).unwrap();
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
fn f1w_a_migration_that_cannot_be_written_is_opened_read_only() {
    let dir = dir("presets-migration-unwritable");
    fs::create_dir(dir.join("engine_presets.json.tmp")).unwrap();
    fs::write(file(&dir), V1).unwrap();

    let loaded = load_from(&dir, at(100));
    assert!(!loaded.writable);
    assert!(
        matches!(
            loaded.load_notice,
            Some(PresetsLoadNotice::MigrationFailed { .. })
        ),
        "{:?}",
        loaded.load_notice
    );
    assert_eq!(loaded.presets.len(), 1);
    assert_eq!(loaded.revision, Some(revision_of(V1.as_bytes())));
    assert_eq!(fs::read(file(&dir)).unwrap(), V1.as_bytes());
    assert_eq!(
        fs::read(dir.join("engine_presets.v1.bak")).unwrap(),
        V1.as_bytes()
    );
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn s5_a_failed_write_is_refused_as_io() {
    let dir = dir("presets-save-unwritable");
    let body = r#"{"version":2,"presets":[{"id":"a"}]}"#;
    fs::write(file(&dir), body).unwrap();
    fs::create_dir(dir.join("engine_presets.json.tmp")).unwrap();
    let loaded = load_from(&dir, at(1));

    let refused = save_to(&dir, loaded.presets, loaded.revision.as_deref())
        .expect_err("書けたことになっている");
    assert_eq!(refused.kind, SaveFailureKind::Io);
    assert_eq!(fs::read(file(&dir)).unwrap(), body.as_bytes());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn f1w_a_file_changed_during_the_migration_is_not_overwritten() {
    let dir = dir("presets-changed-midway");
    let elsewhere = r#"{"presets":[{"id":"b","label":"他で足した"}]}"#;
    fs::write(file(&dir), elsewhere).unwrap();

    let refused = replace_original(&file(&dir), V1.as_bytes(), &Document::default())
        .expect_err("他の変更を上書きしている");

    assert_eq!(
        refused.to_string(),
        "the presets file changed while it was being migrated"
    );
    assert_eq!(fs::read(file(&dir)).unwrap(), elsewhere.as_bytes());
    let _ = fs::remove_dir_all(&dir);
}
