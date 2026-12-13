//! Zobrist ハッシュの乱数表。**局面も索引も知らない。**
//!
//! 局面を「手番」「盤上の各駒」「各駒種の持駒枚数」にばらしたとき、その項1つに
//! 対応する乱数を返す。返るのは [`ZobristValue`] で、**鍵ではない**。
//! 鍵はこれを XOR した結果で、XOR する側は [`super::position_key`] にある。
//!
//! **添字の付け方はこのファイルの外に出さない。** 出すと同じ規約が2箇所に書かれ、
//! 片方だけ直したときに同じ局面から別の鍵が出る。
//!
//! 手番・駒種・升の添字は、移行の前に使っていた `shogi_core` の `array_index()` と同じに付ける
//! （[`color_index`]・[`kind_index`]・[`square_index`]）。変えると、ディスクにある索引の鍵が全部別の局面を指す。
//! 同じであることは、テストが `shogi_core`（dev-dependency）の添字と突き合わせて見る。
//! 外へ出すのは [`MAX_REPRESENTABLE_HAND_COUNT`] だけで、bucket の数と頭打ちの位置は
//! このファイルに閉じる。

use std::sync::OnceLock;

use oxshogi::{Color, Piece, PieceType, Square, HAND_PIECE_TYPES};

/// 手番の数
const COLORS: usize = 2;
/// 駒の種類の数（成った駒を含む）
const KINDS: usize = 14;
/// 盤の升の数
const SQUARES: usize = 81;

/// 手番の添字。先手が 0
#[inline]
fn color_index(color: Color) -> usize {
    match color {
        Color::Black => 0,
        Color::White => 1,
    }
}

/// 駒の種類の添字。歩・香・桂・銀・金・角・飛・玉・と・成香・成桂・成銀・馬・竜の順に 0 から
#[inline]
fn kind_index(kind: PieceType) -> usize {
    kind as usize
}

/// 升の添字。`(筋 - 1) * 9 + (段 - 1)` で、1一が 0、9九が 80。oxshogi の `Square::index`（9一が 0）とは違う
#[inline]
fn square_index(square: Square) -> usize {
    ((square.file() - 1) * 9 + (square.rank() - 1)) as usize
}

/// 表が持つ128ビットの乱数。
///
/// [`super::position_key::PositionKey`] と同じ形をしているが**別物**。
/// あちらは局面を指す鍵で、こちらはそれを組み立てる材料。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct ZobristValue {
    pub(super) z0: u64,
    pub(super) z1: u64,
}

impl ZobristValue {
    const ZERO: Self = Self { z0: 0, z1: 0 };
}

/// 持ち駒に出る7種（成駒は持てない）。並びが添字になる
const HAND_KINDS: [PieceType; 7] = HAND_PIECE_TYPES;

/// 持駒の**枚数**を添字にするので、枚数1つにつき1つ bucket が要る。
///
/// 一番多く持てるのは歩の18枚なので、`0..=18` の19個の bucket。他の駒種も同じ数の bucket で持つ。
/// **これは総数ではなく、駒種ごとの枚数の値域。**
const HAND_COUNT_SLOTS: usize = 19;

/// 鍵が枚数として区別できる上限。
///
/// これを超える枚数は末尾の bucket へ落ちるので（[`hand_count`]）、**受理する側は
/// ここまでに絞ること**。広げると、落ちた先が同じになって別の局面が同じ鍵になる。
pub(super) const MAX_REPRESENTABLE_HAND_COUNT: u32 = (HAND_COUNT_SLOTS - 1) as u32;

/// 局面の項ごとに引く乱数の表。
///
/// 添字の付け方がそのまま鍵の定義になる。**ここを変えると同じ局面から別の鍵が出る**
/// ので、既に書いた索引は読めなくなる。
struct ZobristTable {
    side: [ZobristValue; COLORS],
    // board[手番][駒種][升]
    board: [[[ZobristValue; SQUARES]; KINDS]; COLORS],
    // hand[手番][持駒の駒種][枚数]
    hand: [[[ZobristValue; HAND_COUNT_SLOTS]; HAND_KINDS.len()]; COLORS],
}

/// 表は起動ごとに一度だけ作る。
///
/// **乱数だが、毎回同じ値でなければならない。** 鍵はディスクの索引に書かれるので、
/// 次の起動で表が変われば、書いてある鍵が全部別の局面を指すことになる。
/// 乱数源に環境や時刻を混ぜず、固定の種から決まった手順で作るのはそのため。
///
/// `OnceLock` にするのは大きさのためではない（`COLORS * (1 + KINDS *
/// SQUARES) + COLORS * HAND_KINDS.len() * HAND_COUNT_SLOTS` = 2,536項、
/// 16バイト/項で約40 KB）。**どこから引いても同じ表でなければ鍵が変わる**から。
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

/// 表の1項ぶん、128ビットを取り出す。64ビットを2回引いて上下に充てる。
#[inline]
fn next128(seed: &mut u64) -> ZobristValue {
    ZobristValue {
        z0: splitmix64(seed),
        z1: splitmix64(seed),
    }
}

/// 種を1つ進めて64ビットを返す、決まった手順の乱数。
///
/// 状態が `u64` 1個だけで、同じ種からは必ず同じ列が出る。
/// 表を毎回同じに作るという要件（[`ZOBRIST`]）を満たすのに要るのはこれだけで、
/// 統計的な質は問わない。
#[inline]
fn splitmix64(x: &mut u64) -> u64 {
    *x = x.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = *x;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// 「手番がこの色である」ことの項。
#[inline]
pub(super) fn side(c: Color) -> ZobristValue {
    ZOBRIST.get_or_init(ZobristTable::new).side[color_index(c)]
}

/// 「この色のこの駒種が、この升にいる」ことの項。
///
/// 同じ駒でも升が違えば別の項になる。だから盤の配置がそのまま鍵に効く。
#[inline]
pub(super) fn piece_on_square(piece: Piece, sq: Square) -> ZobristValue {
    let tbl = ZOBRIST.get_or_init(ZobristTable::new);
    tbl.board[color_index(piece.color())][kind_index(piece.kind())][square_index(sq)]
}

/// 「この色がこの駒種を n 枚持っている」ことの項。
///
/// **持駒に出ない駒種（玉・成駒）では `None`。** 表に bucket が無い。
///
/// bucket に収まらない枚数は末尾の bucket へ落とす。頭打ちはここに1つだけ置く。
#[inline]
pub(super) fn hand_count(c: Color, kind: PieceType, n: usize) -> Option<ZobristValue> {
    let tbl = ZOBRIST.get_or_init(ZobristTable::new);
    let hk = HAND_KINDS.iter().position(|k| *k == kind)?;
    Some(tbl.hand[color_index(c)][hk][n.min(HAND_COUNT_SLOTS - 1)])
}

/// 持駒として数える7種。盤を舐める側が全種を引くために要る。
#[inline]
pub(super) fn hand_kinds() -> &'static [PieceType; 7] {
    &HAND_KINDS
}

#[cfg(test)]
mod tests {
    use super::*;

    /// bucket の境目を直に見る。
    ///
    /// 残るのは歩19枚が歩0枚と同じ鍵になる静かな衝突なので、ここで bucket を直に見る。
    /// 鍵の決まった値を見る `position_key.rs` のテストは、題材の持駒が高々1枚なので気付かない。
    #[test]
    fn the_hand_slots_clamp_at_the_last_one() {
        // bucket の範囲の中は1枚ごとに別の項
        assert_ne!(
            hand_count(Color::Black, PieceType::Pawn, 17),
            hand_count(Color::Black, PieceType::Pawn, 18),
            "bucket の中で項が重なっている"
        );

        // bucket の範囲の外は末尾へ落ちる。折り返さない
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

        // 手番と駒種で別の項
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

    /// 持駒に出ない駒種には bucket が無い。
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

    /// 添字が、移行の前に使っていた `shogi_core` の `array_index()` と同じ。
    ///
    /// 違えば、ディスクにある索引の鍵が全部別の局面を指す。升・駒種・手番の全部を突き合わせる。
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
