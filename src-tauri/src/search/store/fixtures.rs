use crate::search::position::position_key::PositionKey;
use crate::search::store::contents::IndexedFile;
use crate::search::store::file_table::{FileEntry, FileTable};
use crate::search::store::positions::FilePositions;
use crate::search::types::{FileId, NodeId, Occurrence};

pub fn key_of(z0: u64) -> PositionKey {
    PositionKey { z0, z1: 0 }
}

pub fn occ_of(file_id: FileId, node_id: NodeId) -> Occurrence {
    Occurrence {
        file_id,
        r#gen: 1,
        node_id,
    }
}

/// `keys` の添字が `NodeId` になる棋譜を返す。
pub fn file_with(file_id: FileId, keys: &[PositionKey]) -> IndexedFile {
    let mut positions = FilePositions::default();
    for (key, tesuu) in keys.iter().zip(0..) {
        positions.push(tesuu, &[], *key);
    }
    IndexedFile {
        file_id,
        path: format!("{file_id}.kif").into(),
        indexed: true,
        positions,
    }
}

pub fn one_file(file_id: FileId, key: PositionKey) -> IndexedFile {
    file_with(file_id, &[key])
}

pub fn live_files(ids: &[FileId]) -> FileTable {
    let mut files = FileTable::default();
    for id in ids {
        files.insert(
            *id,
            FileEntry {
                path: format!("{id}.kif").into(),
                generation: 1,
                deleted: false,
                indexed: true,
                nodes: Default::default(),
            },
        );
    }
    files
}
