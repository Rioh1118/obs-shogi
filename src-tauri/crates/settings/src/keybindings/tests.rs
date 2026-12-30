use super::contents::{load_from, KeybindingsFile, ShapeProblem, KEYBINDINGS_FILE};
use super::edit::{save_to, KeybindingsEdit, SaveOutcome};
use super::location::{location_in, Location};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn dir(tag: &str) -> PathBuf {
    test_support::dir::temp_dir(tag)
}

fn load_text(tag: &str, text: &str) -> KeybindingsFile {
    let dir = dir(tag);
    fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
    load_from(&dir)
}

#[test]
fn a_missing_file_is_reported_and_not_created() {
    let dir = dir("keybindings-missing");
    assert_eq!(load_from(&dir), KeybindingsFile::Missing);
    assert!(!dir.join(KEYBINDINGS_FILE).exists());
}

#[test]
fn without_the_file_the_location_is_the_folder() {
    let dir = dir("keybindings-location-missing");
    assert_eq!(location_in(&dir).unwrap(), Location::Folder(dir.clone()));
    assert!(!dir.join(KEYBINDINGS_FILE).exists());
}

#[test]
fn a_missing_folder_is_made_to_open_it() {
    let dir = dir("keybindings-location-no-dir").join("config");
    assert_eq!(location_in(&dir).unwrap(), Location::Folder(dir.clone()));
    assert!(dir.is_dir());
    assert!(!dir.join(KEYBINDINGS_FILE).exists());
}

#[test]
fn with_the_file_the_location_is_the_file() {
    let dir = dir("keybindings-location-present");
    fs::write(dir.join(KEYBINDINGS_FILE), "{}").unwrap();
    assert_eq!(
        location_in(&dir).unwrap(),
        Location::File(dir.join(KEYBINDINGS_FILE))
    );
}

#[test]
fn a_folder_named_like_the_file_is_not_the_file() {
    let dir = dir("keybindings-location-dir");
    fs::create_dir(dir.join(KEYBINDINGS_FILE)).unwrap();
    assert_eq!(location_in(&dir).unwrap(), Location::Folder(dir.clone()));
}

#[test]
fn the_entries_come_back_as_written() {
    let text = r#"{
  "version": 1,
  "keybindings": [
    { "command": "fileSearch.open", "key": "space f f" },
    { "command": "-fileSearch.open", "key": "shift shift", "when": "x" }
  ]
}"#;
    assert_eq!(
        load_text("keybindings-read", text),
        KeybindingsFile::Read {
            version: 1,
            entries: vec![
                json!({ "command": "fileSearch.open", "key": "space f f" }),
                json!({ "command": "-fileSearch.open", "key": "shift shift", "when": "x" }),
            ],
        }
    );
}

#[test]
fn empty_and_bare_files_are_read_as_version_one_with_no_entries() {
    let empty = KeybindingsFile::Read {
        version: 1,
        entries: Vec::new(),
    };
    assert_eq!(load_text("keybindings-empty", ""), empty);
    assert_eq!(load_text("keybindings-blank", " \n\t\n"), empty);
    assert_eq!(load_text("keybindings-bare", "{}"), empty);
    assert_eq!(load_text("keybindings-bom", "\u{FEFF}{}"), empty);
}

#[test]
fn invalid_json_reports_the_line_and_column_and_leaves_the_file() {
    let text = "{\n  \"keybindings\": [\n    { \"command\": \"x\" \"key\": \"y\" }\n  ]\n}";
    let dir = dir("keybindings-invalid");
    fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();

    assert_eq!(
        load_from(&dir),
        KeybindingsFile::InvalidJson {
            line: 3,
            column: 22
        }
    );
    assert_eq!(
        fs::read_to_string(dir.join(KEYBINDINGS_FILE)).unwrap(),
        text
    );
}

#[test]
fn the_column_counts_characters_not_bytes() {
    let text = "{ \"command\": \"前の手\" \"key\": 1 }";
    assert_eq!(
        load_text("keybindings-column", text),
        KeybindingsFile::InvalidJson {
            line: 1,
            column: 20
        }
    );
}

#[test]
fn the_shape_problems_are_told_apart() {
    let cases = [
        ("[]", ShapeProblem::NotAnObject),
        ("\"x\"", ShapeProblem::NotAnObject),
        (
            r#"{ "keybindings": {} }"#,
            ShapeProblem::KeybindingsNotAnArray,
        ),
        (
            r#"{ "keybindings": null }"#,
            ShapeProblem::KeybindingsNotAnArray,
        ),
        (
            r#"{ "version": 0, "keybindings": [] }"#,
            ShapeProblem::VersionNotAPositiveInteger,
        ),
        (
            r#"{ "version": 1.5 }"#,
            ShapeProblem::VersionNotAPositiveInteger,
        ),
        (
            r#"{ "version": "1" }"#,
            ShapeProblem::VersionNotAPositiveInteger,
        ),
        (
            r#"{ "version": -1 }"#,
            ShapeProblem::VersionNotAPositiveInteger,
        ),
    ];
    for (text, problem) in cases {
        assert_eq!(
            load_text("keybindings-shape", text),
            KeybindingsFile::WrongShape { problem },
            "{text}"
        );
    }
}

#[test]
fn a_newer_version_is_read_with_its_number() {
    let read = |text: &str| match load_text("keybindings-newer", text) {
        KeybindingsFile::Read { version, .. } => version,
        other => panic!("読めていない: {other:?}"),
    };
    assert_eq!(read(r#"{ "version": 2, "keybindings": [] }"#), 2);
    assert_eq!(read(r#"{ "version": 1.0 }"#), 1);
    assert_eq!(read(r#"{ "version": 1e30 }"#), u64::MAX);
}

#[test]
fn an_unreadable_file_is_not_treated_as_missing() {
    let dir = dir("keybindings-unreadable");
    fs::create_dir(dir.join(KEYBINDINGS_FILE)).unwrap();
    assert!(matches!(
        load_from(&dir),
        KeybindingsFile::Unreadable { .. }
    ));
}

#[test]
fn every_stage_goes_on_the_wire_in_camel_case() {
    let wire = |file: KeybindingsFile| serde_json::to_value(file).unwrap();
    assert_eq!(
        wire(KeybindingsFile::Missing),
        json!({ "stage": "missing" })
    );
    assert_eq!(
        wire(KeybindingsFile::Read {
            version: 1,
            entries: vec![]
        }),
        json!({ "stage": "read", "version": 1, "entries": [] })
    );
    assert_eq!(
        wire(KeybindingsFile::InvalidJson {
            line: 7,
            column: 12
        }),
        json!({ "stage": "invalidJson", "line": 7, "column": 12 })
    );
    assert_eq!(
        wire(KeybindingsFile::Unreadable { reason: "x".into() }),
        json!({ "stage": "unreadable", "reason": "x" })
    );
    for (problem, name) in [
        (ShapeProblem::NotAnObject, "notAnObject"),
        (ShapeProblem::KeybindingsNotAnArray, "keybindingsNotAnArray"),
        (
            ShapeProblem::VersionNotAPositiveInteger,
            "versionNotAPositiveInteger",
        ),
    ] {
        assert_eq!(
            wire(KeybindingsFile::WrongShape { problem }),
            json!({ "stage": "wrongShape", "problem": name })
        );
    }
}

fn edit(expected: Option<Vec<Value>>, remove: Vec<usize>, append: Vec<Value>) -> KeybindingsEdit {
    KeybindingsEdit {
        expected,
        remove,
        append,
    }
}

fn read_back(dir: &Path) -> String {
    fs::read_to_string(dir.join(KEYBINDINGS_FILE)).unwrap()
}

#[test]
fn the_first_save_creates_the_file() {
    let dir = dir("keybindings-save-create");
    let entry = json!({ "command": "kifu.next", "key": "mod+g" });
    let outcome = save_to(&dir, &edit(None, vec![], vec![entry.clone()])).unwrap();

    assert_eq!(
            read_back(&dir),
            "{\n  \"version\": 1,\n  \"keybindings\": [\n    {\n      \"command\": \"kifu.next\",\n      \"key\": \"mod+g\"\n    }\n  ]\n}\n"
        );
    assert_eq!(
        outcome,
        SaveOutcome::Saved {
            file: KeybindingsFile::Read {
                version: 1,
                entries: vec![entry]
            }
        }
    );
}

#[test]
fn a_save_keeps_what_it_does_not_touch_in_order() {
    let text = r#"{"zeta":true,"keybindings":[{"key":"META+N","command":"kifu.create","when":"x"},{"command":"x.y","key":"spcae"},{"command":"kifu.next","key":"end"}],"version":1,"alpha":[1,2]}"#;
    let dir = dir("keybindings-save-keep");
    fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
    let KeybindingsFile::Read { entries, .. } = load_from(&dir) else {
        panic!("読めていない");
    };

    let appended = json!({ "command": "-kifu.end", "key": "end" });
    save_to(&dir, &edit(Some(entries), vec![2], vec![appended])).unwrap();

    assert_eq!(
        read_back(&dir),
        r#"{
  "zeta": true,
  "keybindings": [
    {
      "key": "META+N",
      "command": "kifu.create",
      "when": "x"
    },
    {
      "command": "x.y",
      "key": "spcae"
    },
    {
      "command": "-kifu.end",
      "key": "end"
    }
  ],
  "version": 1,
  "alpha": [
    1,
    2
  ]
}
"#
    );
}

#[test]
fn numbers_seen_through_javascript_still_match() {
    let dir = dir("keybindings-save-numbers");
    let text = r#"{"version":1,"keybindings":[{"command":"x.y","key":"g","args":[1.0,1e2,12345678901234567890]}]}"#;
    fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
    let seen =
        vec![json!({ "command": "x.y", "key": "g", "args": [1, 100, 12345678901234567000u64] })];
    let append = vec![json!({ "command": "kifu.next", "key": "h" })];

    let outcome = save_to(&dir, &edit(Some(seen), vec![], append)).unwrap();
    assert!(matches!(outcome, SaveOutcome::Saved { .. }));
    let written = read_back(&dir);
    assert!(
        written.contains("1.0,") && written.contains("12345678901234567890"),
        "{written}"
    );

    let other = vec![
        json!({ "command": "x.y", "key": "g", "args": [2, 100, 12345678901234567000u64] }),
        json!({ "command": "kifu.next", "key": "h" }),
    ];
    let stale = save_to(&dir, &edit(Some(other), vec![], vec![])).unwrap();
    assert!(matches!(stale, SaveOutcome::Conflict { .. }));
}

#[test]
fn a_save_against_changed_contents_writes_nothing() {
    let dir = dir("keybindings-save-changed");
    let text = r#"{"keybindings":[{"command":"kifu.next","key":"h","args":[1,2]}]}"#;
    fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
    let seen_as = [
        json!({ "command": "kifu.next", "key": "g", "args": [1, 2] }),
        json!({ "command": "kifu.next", "key": "h", "args": [1, 2], "when": "x" }),
        json!({ "command": "kifu.next", "key": "h" }),
        json!({ "command": "kifu.next", "key": "h", "args": [1] }),
        json!({ "command": "kifu.next", "key": "h", "args": [1, 2, 3] }),
        json!({ "command": "kifu.next", "key": "h", "args": ["1", 2] }),
        json!({ "command": "kifu.next", "key": "h", "args": null }),
    ];
    for seen in seen_as {
        let outcome = save_to(&dir, &edit(Some(vec![seen.clone()]), vec![0], vec![])).unwrap();
        assert!(matches!(outcome, SaveOutcome::Conflict { .. }), "{seen}");
    }
    assert_eq!(read_back(&dir), text);
    let reordered = json!({ "args": [1, 2], "key": "h", "command": "kifu.next" });
    let outcome = save_to(&dir, &edit(Some(vec![reordered]), vec![], vec![])).unwrap();
    assert!(matches!(outcome, SaveOutcome::Saved { .. }));
}

#[test]
fn a_blank_file_gets_the_version_when_written() {
    let dir = dir("keybindings-save-blank");
    fs::write(dir.join(KEYBINDINGS_FILE), "  \n").unwrap();
    let entry = json!({ "command": "kifu.next", "key": "g" });
    save_to(&dir, &edit(Some(vec![]), vec![], vec![entry])).unwrap();
    assert!(read_back(&dir).starts_with("{\n  \"version\": 1,\n  \"keybindings\": ["));
}

#[test]
fn a_missing_keybindings_field_is_added_at_the_end() {
    let dir = dir("keybindings-save-bare");
    fs::write(dir.join(KEYBINDINGS_FILE), r#"{ "note": "x" }"#).unwrap();
    let entry = json!({ "command": "kifu.next", "key": "g" });
    save_to(&dir, &edit(Some(vec![]), vec![], vec![entry])).unwrap();
    assert!(read_back(&dir).starts_with("{\n  \"note\": \"x\",\n  \"keybindings\": ["));
}

#[test]
fn a_save_against_stale_entries_writes_nothing() {
    let dir = dir("keybindings-save-stale");
    let text = r#"{ "keybindings": [ { "command": "kifu.next", "key": "g" } ] }"#;
    fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
    let append = vec![json!({ "command": "kifu.end", "key": "h" })];

    let stale = save_to(&dir, &edit(Some(vec![]), vec![], append.clone())).unwrap();
    assert!(matches!(
        stale,
        SaveOutcome::Conflict {
            file: KeybindingsFile::Read { .. }
        }
    ));
    let missing_seen = save_to(&dir, &edit(None, vec![], append.clone())).unwrap();
    assert!(matches!(missing_seen, SaveOutcome::Conflict { .. }));
    let entries = vec![json!({ "command": "kifu.next", "key": "g" })];
    let outside = save_to(&dir, &edit(Some(entries), vec![1], append.clone())).unwrap();
    assert!(matches!(outside, SaveOutcome::Conflict { .. }));
    assert_eq!(read_back(&dir), text);

    let gone = test_support::dir::temp_dir("keybindings-save-gone");
    let seen = Some(vec![json!({ "command": "kifu.next", "key": "g" })]);
    assert_eq!(
        save_to(&gone, &edit(seen, vec![], append)).unwrap(),
        SaveOutcome::Conflict {
            file: KeybindingsFile::Missing
        }
    );
    assert!(!gone.join(KEYBINDINGS_FILE).exists());
}

#[test]
fn a_blocked_file_is_left_as_it_is() {
    for (tag, text) in [
        ("keybindings-save-invalid", "{ nope"),
        ("keybindings-save-shape", "[]"),
        (
            "keybindings-save-newer",
            r#"{ "version": 2, "keybindings": [] }"#,
        ),
    ] {
        let dir = dir(tag);
        fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
        let outcome = save_to(&dir, &edit(Some(vec![]), vec![], vec![json!({})])).unwrap();
        assert!(matches!(outcome, SaveOutcome::Blocked { .. }), "{text}");
        assert_eq!(read_back(&dir), text, "{text}");
    }
    let dir = dir("keybindings-save-unreadable");
    fs::create_dir(dir.join(KEYBINDINGS_FILE)).unwrap();
    let outcome = save_to(&dir, &edit(None, vec![], vec![])).unwrap();
    assert!(matches!(
        outcome,
        SaveOutcome::Blocked {
            file: KeybindingsFile::Unreadable { .. }
        }
    ));
}

#[test]
fn a_failed_write_leaves_the_old_file() {
    let dir = dir("keybindings-save-fail");
    let text = r#"{ "keybindings": [] }"#;
    fs::write(dir.join(KEYBINDINGS_FILE), text).unwrap();
    fs::create_dir(dir.join(format!("{KEYBINDINGS_FILE}.tmp"))).unwrap();
    let entry = json!({ "command": "kifu.next", "key": "g" });
    assert!(save_to(&dir, &edit(Some(vec![]), vec![], vec![entry])).is_err());
    assert_eq!(read_back(&dir), text);
}

#[test]
fn the_edit_and_the_outcome_go_on_the_wire_in_camel_case() {
    let edit: KeybindingsEdit = serde_json::from_value(
        json!({ "expected": null, "remove": [0], "append": [{ "command": "a", "key": "b" }] }),
    )
    .unwrap();
    assert_eq!(edit.expected, None);
    assert_eq!(edit.remove, vec![0]);
    let wire = |outcome: SaveOutcome| serde_json::to_value(outcome).unwrap();
    let missing = || KeybindingsFile::Missing;
    assert_eq!(
        wire(SaveOutcome::Saved { file: missing() }),
        json!({ "outcome": "saved", "file": { "stage": "missing" } })
    );
    assert_eq!(
        wire(SaveOutcome::Conflict { file: missing() }),
        json!({ "outcome": "conflict", "file": { "stage": "missing" } })
    );
    assert_eq!(
        wire(SaveOutcome::Blocked { file: missing() }),
        json!({ "outcome": "blocked", "file": { "stage": "missing" } })
    );
}
