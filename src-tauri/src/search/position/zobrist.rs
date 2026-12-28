//! 局面のハッシュ（Zobrist ハッシュ）の計算に使用する乱数の表。乱数の生成と、表の添字を隠蔽する。
//!
//! 表の値は、アプリを起動するたびに同じになる。局面のキーを、索引のキャッシュに保存するためである。

use std::sync::OnceLock;

use oxshogi::{Color, Piece, PieceType, Square, HAND_PIECE_TYPES};

const COLORS: usize = 2;
const KINDS: usize = 14;
const SQUARES: usize = 81;

#[inline]
fn color_index(color: Color) -> usize {
    match color {
        Color::Black => 0,
        Color::White => 1,
    }
}

#[inline]
fn kind_index(kind: PieceType) -> usize {
    kind as usize
}

#[inline]
fn square_index(square: Square) -> usize {
    ((square.file() - 1) * 9 + (square.rank() - 1)) as usize
}

/// 局面の1つの要素（手番、升にある駒、持ち駒の枚数）に対応する、128ビットの乱数。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct ZobristValue {
    pub(super) z0: u64,
    pub(super) z1: u64,
}

impl ZobristValue {
    const ZERO: Self = Self { z0: 0, z1: 0 };
}

const HAND_KINDS: [PieceType; 7] = HAND_PIECE_TYPES;

const HAND_COUNT_SLOTS: usize = 19;

/// `hand_count` が区別できる、1種類の持ち駒の枚数の上限。歩の枚数の最大値である。
pub(super) const MAX_REPRESENTABLE_HAND_COUNT: u32 = (HAND_COUNT_SLOTS - 1) as u32;

struct ZobristTable {
    side: [ZobristValue; COLORS],
    board: [[[ZobristValue; SQUARES]; KINDS]; COLORS],
    hand: [[[ZobristValue; HAND_COUNT_SLOTS]; HAND_KINDS.len()]; COLORS],
}

static ZOBRIST: OnceLock<ZobristTable> = OnceLock::new();

impl ZobristTable {
    fn new() -> Self {
        let mut seed: u64 = 0x9E37_79B9_7F4A_7C15;
        let mut side = [ZobristValue::ZERO; COLORS];
        let mut board = [[[ZobristValue::ZERO; SQUARES]; KINDS]; COLORS];
        let mut hand = [[[ZobristValue::ZERO; HAND_COUNT_SLOTS]; HAND_KINDS.len()]; COLORS];

        for c in 0..COLORS {
            side[c] = next128(&mut seed);
            for pk_row in board[c].iter_mut() {
                for cell in pk_row.iter_mut() {
                    *cell = next128(&mut seed);
                }
            }
            for hk_row in hand[c].iter_mut() {
                for cell in hk_row.iter_mut() {
                    *cell = next128(&mut seed);
                }
            }
        }

        Self { side, board, hand }
    }
}

#[inline]
fn next128(seed: &mut u64) -> ZobristValue {
    ZobristValue {
        z0: splitmix64(seed),
        z1: splitmix64(seed),
    }
}

#[inline]
fn splitmix64(x: &mut u64) -> u64 {
    *x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = *x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

#[inline]
pub(super) fn side(c: Color) -> ZobristValue {
    ZOBRIST.get_or_init(ZobristTable::new).side[color_index(c)]
}

#[inline]
pub(super) fn piece_on_square(piece: Piece, sq: Square) -> ZobristValue {
    let tbl = ZOBRIST.get_or_init(ZobristTable::new);
    tbl.board[color_index(piece.color())][kind_index(piece.kind())][square_index(sq)]
}

/// `c` の対局者が、`kind` の持ち駒を `n` 枚保持していることに対応する値を返す。
///
/// 持ち駒にならない種類（玉と成駒）の場合は `None` を返す。
/// `n` が `MAX_REPRESENTABLE_HAND_COUNT` を超える場合は、`MAX_REPRESENTABLE_HAND_COUNT` 枚の値を返す。
#[inline]
pub(super) fn hand_count(c: Color, kind: PieceType, n: usize) -> Option<ZobristValue> {
    let tbl = ZOBRIST.get_or_init(ZobristTable::new);
    let hk = HAND_KINDS.iter().position(|k| *k == kind)?;
    Some(tbl.hand[color_index(c)][hk][n.min(HAND_COUNT_SLOTS - 1)])
}

#[inline]
pub(super) fn hand_kinds() -> &'static [PieceType; 7] {
    &HAND_KINDS
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hand_slots_clamp_at_the_last_one() {
        assert_ne!(
            hand_count(Color::Black, PieceType::Pawn, 17),
            hand_count(Color::Black, PieceType::Pawn, 18),
            "bucket の中で項が重なっている"
        );

        let last = hand_count(Color::Black, PieceType::Pawn, HAND_COUNT_SLOTS - 1);
        assert_eq!(
            hand_count(Color::Black, PieceType::Pawn, HAND_COUNT_SLOTS),
            last,
            "bucket の外が末尾へ落ちていない"
        );
        assert_eq!(
            hand_count(Color::Black, PieceType::Pawn, 255),
            last,
            "u8 の上限で添字が飛んでいる"
        );

        assert_ne!(
            hand_count(Color::Black, PieceType::Pawn, 3),
            hand_count(Color::White, PieceType::Pawn, 3),
            "手番が項に効いていない"
        );
        assert_ne!(
            hand_count(Color::Black, PieceType::Pawn, 3),
            hand_count(Color::Black, PieceType::Lance, 3),
            "駒種が項に効いていない"
        );
    }

    #[test]
    fn kinds_that_never_reach_a_hand_have_no_slot() {
        assert!(
            hand_count(Color::Black, PieceType::King, 0).is_none(),
            "玉に bucket がある"
        );
        assert!(
            hand_count(Color::Black, PieceType::PromPawn, 0).is_none(),
            "成駒に bucket がある"
        );
    }

    #[test]
    fn the_indices_are_the_ones_shogi_core_gave() {
        for square in Square::ALL {
            let core = shogi_core::Square::new(square.file() as u8, square.rank() as u8)
                .expect("盤の升は shogi_core でも作れる");
            assert_eq!(
                square_index(square),
                core.array_index(),
                "{}筋{}段の升の添字",
                square.file(),
                square.rank()
            );
        }
        let core_kinds = [
            shogi_core::PieceKind::Pawn,
            shogi_core::PieceKind::Lance,
            shogi_core::PieceKind::Knight,
            shogi_core::PieceKind::Silver,
            shogi_core::PieceKind::Gold,
            shogi_core::PieceKind::Bishop,
            shogi_core::PieceKind::Rook,
            shogi_core::PieceKind::King,
            shogi_core::PieceKind::ProPawn,
            shogi_core::PieceKind::ProLance,
            shogi_core::PieceKind::ProKnight,
            shogi_core::PieceKind::ProSilver,
            shogi_core::PieceKind::ProBishop,
            shogi_core::PieceKind::ProRook,
        ];
        let kinds = [
            PieceType::Pawn,
            PieceType::Lance,
            PieceType::Knight,
            PieceType::Silver,
            PieceType::Gold,
            PieceType::Bishop,
            PieceType::Rook,
            PieceType::King,
            PieceType::PromPawn,
            PieceType::PromLance,
            PieceType::PromKnight,
            PieceType::PromSilver,
            PieceType::Horse,
            PieceType::Dragon,
        ];
        for (kind, core) in kinds.into_iter().zip(core_kinds) {
            assert_eq!(kind_index(kind), core.array_index(), "{kind:?} の添字");
        }
        assert_eq!(
            color_index(Color::Black),
            shogi_core::Color::Black.array_index()
        );
        assert_eq!(
            color_index(Color::White),
            shogi_core::Color::White.array_index()
        );
    }
}
