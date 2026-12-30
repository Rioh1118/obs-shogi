//! プリセットのファイルの保存。読み取れなかった内容と、他のプログラムの変更を上書きしない判定を隠蔽する。

use std::{fs, io, path::Path};

use ::fs::write::atomic_write;

use super::contents::{revision_of, Contents, Document, CURRENT_VERSION, PRESETS_FILE};
use super::types::{EnginePreset, SaveFailure, SaveFailureKind};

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
    if let Some(bad) = presets.iter().find(|preset| !preset.has_id()) {
        return Err(SaveFailure::new(
            SaveFailureKind::Invalid,
            format!("a preset has an empty id (label: {:?})", bad.label),
        ));
    }

    let path = dir.join(PRESETS_FILE);
    let current = match fs::read(&path) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(read_only(e.to_string())),
    };
    if current.as_deref().map(revision_of).as_deref() != expected_revision {
        return Err(SaveFailure::new(
            SaveFailureKind::Conflict,
            "the presets file changed after it was read",
        ));
    }
    let kept = match current {
        Some(bytes) => writable_document(&bytes)?,
        None => Document::default(),
    };

    let next = Document { presets, ..kept };
    write(&path, &next).map_err(|e| SaveFailure::new(SaveFailureKind::Io, e.to_string()))
}

fn read_only(message: impl Into<String>) -> SaveFailure {
    SaveFailure::new(SaveFailureKind::ReadOnly, message)
}

fn writable_document(bytes: &[u8]) -> Result<Document, SaveFailure> {
    match Contents::parse(bytes) {
        Contents::Readable { version, document } if version == CURRENT_VERSION => Ok(document),
        Contents::Readable { version, .. } => Err(read_only(format!(
            "the presets file is version {version} and has not been migrated"
        ))),
        Contents::Newer { .. } => Err(read_only("the presets file was written by a newer version")),
        Contents::Broken => Err(read_only("the presets file is not readable JSON")),
    }
}

fn write(path: &Path, document: &Document) -> io::Result<String> {
    let bytes = document.to_bytes()?;
    atomic_write(path, &bytes)?;
    Ok(revision_of(&bytes))
}
