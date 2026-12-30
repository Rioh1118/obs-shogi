//! プリセットのファイルの読み込み。旧いバージョンの形式の変換と、読み取れないファイルの移動の手順を隠蔽する。

use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use ::fs::write::atomic_write;

use super::contents::{revision_of, Contents, Document, CURRENT_VERSION, PRESETS_FILE};
use super::types::{LoadedPresets, PresetsLoadNotice};

/// `dir` のプリセットのファイルを読み込む。ファイルがない場合は0件を返す。
///
/// 旧いバージョンの形式の場合は、バックアップを作成してから、ファイルを現在の形式に変換する。
/// プリセットの形式として読み取れない場合は、ファイルの名前を変更する。
/// `now` は、この2つの処理が作成するファイルの名前に使用する。
///
/// ファイルを読み取れない場合は、`LoadedPresets::load_notice` で返す。
pub fn load_from(dir: &Path, now: SystemTime) -> LoadedPresets {
    let bytes = match fs::read(dir.join(PRESETS_FILE)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return empty(None),
        Err(e) => {
            let reason = e.to_string();
            return LoadedPresets {
                writable: false,
                ..empty(Some(PresetsLoadNotice::Unreadable { reason }))
            };
        }
    };
    match Contents::parse(&bytes) {
        Contents::Broken => move_aside(dir, &bytes, now),
        Contents::Newer { version, presets } => LoadedPresets {
            presets,
            revision: Some(revision_of(&bytes)),
            writable: false,
            ..empty(Some(PresetsLoadNotice::NewerVersion { version }))
        },
        Contents::Readable { version, document } if version == CURRENT_VERSION => {
            loaded(document, &bytes, None)
        }
        Contents::Readable { version, document } => migrate(dir, version, document, &bytes, now),
    }
}

fn empty(load_notice: Option<PresetsLoadNotice>) -> LoadedPresets {
    LoadedPresets {
        presets: Vec::new(),
        revision: None,
        writable: true,
        unreadable_count: 0,
        load_notice,
    }
}

/// `bytes` は、`revision` を計算する内容である。読み込んだ内容か、移行で書き込んだ内容を渡す。
fn loaded(
    document: Document,
    bytes: &[u8],
    load_notice: Option<PresetsLoadNotice>,
) -> LoadedPresets {
    LoadedPresets {
        presets: document.presets,
        revision: Some(revision_of(bytes)),
        writable: true,
        unreadable_count: document.unreadable.len(),
        load_notice,
    }
}

fn move_aside(dir: &Path, bytes: &[u8], now: SystemTime) -> LoadedPresets {
    let destination = unused_path(dir, "engine_presets.unreadable", ".json", now);
    match fs::rename(dir.join(PRESETS_FILE), &destination) {
        Ok(()) => empty(Some(PresetsLoadNotice::Recovered {
            destination: destination.to_string_lossy().into_owned(),
        })),
        Err(e) => LoadedPresets {
            revision: Some(revision_of(bytes)),
            writable: false,
            ..empty(Some(PresetsLoadNotice::NotRecovered {
                reason: e.to_string(),
            }))
        },
    }
}

fn migrate(
    dir: &Path,
    from: u64,
    document: Document,
    original: &[u8],
    now: SystemTime,
) -> LoadedPresets {
    let not_migrated = |document, notice| LoadedPresets {
        writable: false,
        ..loaded(document, original, Some(notice))
    };
    let backup = match back_up_original(dir, from, original, now) {
        Ok(backup) => backup.to_string_lossy().into_owned(),
        Err(e) => {
            let reason = e.to_string();
            return not_migrated(document, PresetsLoadNotice::BackupFailed { reason });
        }
    };
    match replace_original(&dir.join(PRESETS_FILE), original, &document) {
        Ok(migrated) => {
            let notice = PresetsLoadNotice::Migrated { from, backup };
            loaded(document, &migrated, Some(notice))
        }
        Err(e) => {
            let reason = e.to_string();
            not_migrated(document, PresetsLoadNotice::MigrationFailed { reason })
        }
    }
}

fn back_up_original(
    dir: &Path,
    from: u64,
    original: &[u8],
    now: SystemTime,
) -> io::Result<PathBuf> {
    let name = format!("engine_presets.v{from}.bak");
    let usual = dir.join(&name);
    let backup = match fs::read(&usual) {
        Ok(existing) if existing == original => return Ok(usual),
        Ok(_) => unused_path(dir, &name, "", now),
        Err(e) if e.kind() == io::ErrorKind::NotFound => usual,
        Err(e) => return Err(e),
    };
    atomic_write(&backup, original)?;
    Ok(backup)
}

/// ファイルが `original` から変わっていない場合だけ、`document` に置き換えて、書き込んだ内容を返す。
pub(super) fn replace_original(
    path: &Path,
    original: &[u8],
    document: &Document,
) -> io::Result<Vec<u8>> {
    let next = document.to_bytes()?;
    if fs::read(path)? != original {
        return Err(io::Error::other(
            "the presets file changed while it was being migrated",
        ));
    }
    atomic_write(path, &next)?;
    Ok(next)
}

fn unused_path(dir: &Path, stem: &str, suffix: &str, now: SystemTime) -> PathBuf {
    let seconds = now
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs());
    let mut candidate = dir.join(format!("{stem}-{seconds}{suffix}"));
    let mut n = 1;
    while candidate.exists() {
        candidate = dir.join(format!("{stem}-{seconds}-{n}{suffix}"));
        n += 1;
    }
    candidate
}
