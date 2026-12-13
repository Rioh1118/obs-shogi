//! 局面を索引で引くための鍵。
//!
//! 手法は Zobrist ハッシュ。局面を「手番」「盤上の各駒」「各駒種の持駒枚数」に
//! ばらし、項ごとに決まった乱数を XOR していく。
//!
//! **項を引くのは `zobrist.rs` の仕事。** こちらは XOR するだけで、表の添字を知らない。
//!
//! 局面から作る [`key_of`] と、検索の綴り（SFEN）から作る [`position_key_from_sfen`] の2つの入口がある。

use oxshogi::{Color, Position, Square};
use thiserror::Error;

use super::zobrist::{self, ZobristValue, MAX_REPRESENTABLE_HAND_COUNT};
use crate::search::message::for_screen;

/// 索引が局面を指すための鍵。**128ビットを `u64` 二本に割って持つ。**
///
/// `z` は Zobrist の z。`z0` が上位側で、[`bucket`](Self::bucket) はここから取る。
///
/// # なぜ二本に割るか
///
/// 索引の本体（`store/segment.rs` の `Segment`）が列ごとに `Vec<u64>` を持つ。
/// 二分探索が舐めるのは `z0` / `z1` の列だけなので、`u128` 一本では列に割れない。
///
/// # なぜ128ビット要るか
///
/// **衝突しても誰も気付かない。** 検索は鍵で引いた結果をそのまま hit にしていて、
/// 局面を作り直して照合する経路が無い（`search/query_service.rs`）。
/// 鍵がぶつかれば**別の局面の棋譜が黙って検索結果に混ざる**。
/// 幅を削るなら、先に照合を足すこと。
///
/// # 並び
///
/// **`z0` → `z1` の辞書順。** `derive` した `Ord` がその規約の唯一の持ち主で、
/// 索引を並べる側（`store/bucket.rs`）と探す側（`store/segment.rs` の二分探索）と
/// 束ねる側（`store/compaction.rs`）が全部これを通る。
///
/// **食い違うと二分探索が黙って外す** — 検索が0件になるか別の局面を返すかで、
/// エラーも警告も出ない。欄の宣言順を変えると並びが変わるので、
/// ディスクの索引が読めなくなる。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct PositionKey {
    pub z0: u64,
    pub z1: u64,
}

impl PositionKey {
    /// XOR の単位元。何も XOR していない状態で、ここから項を足していく。
    pub const ZERO: Self = Self { z0: 0, z1: 0 };

    /// この鍵が入る桶。
    ///
    /// `z0` の上位8ビットをそのまま使う。ハッシュの一部を索引の物理的な配置に
    /// 流用しているので、**戻りの型が桶の数を決めている**
    /// （`store/bucket.rs` の `BUCKET_COUNT`）。片方だけ動かすと索引が読めなくなる。
    #[inline]
    pub fn bucket(self) -> u8 {
        (self.z0 >> 56) as u8
    }

    /// 項を1つ XOR する。
    #[inline]
    fn xor_assign(&mut self, rhs: ZobristValue) {
        self.z0 ^= rhs.z0;
        self.z1 ^= rhs.z1;
    }
}

/// 局面を丸ごと舐めて鍵を作る。
///
/// **読むのは手番・盤・持駒だけ。手数は入らない。** 手数の違う同じ局面は同じ鍵になる
/// — 索引が「この局面が現れる場所」を集めるものなので、それでよい。
pub fn key_of(position: &Position) -> PositionKey {
    let mut key = PositionKey::ZERO;

    key.xor_assign(zobrist::side(position.color()));

    let board = position.board();
    for square in Square::ALL {
        if let Some(piece) = board.at(square) {
            key.xor_assign(zobrist::piece_on_square(piece, square));
        }
    }

    for color in [Color::Black, Color::White] {
        let hand = position.hand(color);
        // **7種すべてを引く。0枚も1つの項。** 飛ばすと「0枚」と「表に無い」が同じ値になる
        for kind in zobrist::hand_kinds() {
            let count = usize::try_from(hand.count(*kind)).unwrap_or(0);
            if let Some(v) = zobrist::hand_count(color, *kind, count) {
                key.xor_assign(v);
            }
        }
    }

    key
}

/// 検索の綴りを読めなかった理由。
///
/// **`Display` がそのまま画面に出る**（`query_service.rs` の `SearchErrorPayload`）。
/// 利用者の書いた綴りは `for_screen` で刈ってから入れる。
#[derive(Debug, Error)]
pub enum SfenParseError {
    #[error("empty sfen")]
    Empty,

    #[error("invalid sfen: {0}")]
    Invalid(String),

    #[error("too many pieces in hand (max {MAX_REPRESENTABLE_HAND_COUNT})")]
    TooManyInHand,
}

/// 検索の綴りから鍵を作る。
///
/// 受けるのは局面の SFEN（`盤 手番 持駒 [手数]`）で、前に `position` と `sfen` を置いてもよい。
/// `startpos` は平手の開始局面。読むのは oxshogi の `Position::from_sfen`。
///
/// **持駒は [`MAX_REPRESENTABLE_HAND_COUNT`] 枚までしか受けない。** 超えると鍵が末尾の bucket へ落ち、
/// 別の枚数の局面と同じ鍵になる。
pub fn position_key_from_sfen(input: &str) -> Result<PositionKey, SfenParseError> {
    let mut tokens: Vec<&str> = input.split_whitespace().collect();
    if tokens.is_empty() {
        return Err(SfenParseError::Empty);
    }
    if tokens.first() == Some(&"position") {
        tokens.remove(0);
    }
    // USI の `position` 行の `moves` から後ろは見ない（移行の前と同じ）
    if let Some(moves) = tokens.iter().position(|token| *token == "moves") {
        tokens.truncate(moves);
    }
    if tokens.first() == Some(&"startpos") {
        return Ok(key_of(&Position::new()));
    }
    let position = Position::from_sfen(&tokens.join(" ")).ok_or_else(|| {
        SfenParseError::Invalid(for_screen(&format_args!("{input:?}")).to_string())
    })?;
    let held = [Color::Black, Color::White]
        .into_iter()
        .flat_map(|color| position.hand(color).counts());
    if held
        .into_iter()
        .any(|(_, count)| count > MAX_REPRESENTABLE_HAND_COUNT as i32)
    {
        return Err(SfenParseError::TooManyInHand);
    }
    Ok(key_of(&position))
}

#[cfg(test)]
mod tests {
    use super::*;
    use test_support::kifu::{one_move_kif, CAPTURE_PROMOTE_DROP_KIF, HANDICAPS};

    fn record(text: &str) -> oxshogi::Record {
        oxshogi::import_kif(text)
            .expect("題材の KIF が読めること")
            .record
    }

    /// 本譜の局面を、開始局面から順に返す
    fn mainline_positions(record: &oxshogi::Record) -> Vec<Position> {
        let mut position = record.initial_position().clone();
        let mut positions = vec![position.clone()];
        let mut node = record.first().next();
        while let Some(current) = node {
            if let oxshogi::MoveOrSpecialMove::Move(played) = current.recorded_move() {
                assert!(
                    position.do_move(*played, oxshogi::DoMoveOption::default()),
                    "題材の手が指せない"
                );
                positions.push(position.clone());
            }
            node = current.next();
        }
        positions
    }

    /// 並びが `z0` → `z1` の辞書順である。
    ///
    /// **欄の宣言順がそのまま規約になっている**（`Ord` を derive しているため）。
    /// 入れ替えても他のテストは全部通る — 並べる側も探す側も同じ `Ord` を通るので、
    /// **両方が同時に反転して食い違わない**。
    ///
    /// 壊れるのはディスク側。`cache/format.rs` の版番号は並びの規約に
    /// 紐付いていないので、順を変えた版が古いキャッシュを読んでも版検査は通る。
    /// **そこから先は `decode_all` の並びの検査が受ける**（項目が2つ以上ある桶なら
    /// 最初の逆転で `Err` になり、全件作り直しへ落ちる）。
    #[test]
    fn keys_order_by_z0_then_z1() {
        assert!(
            PositionKey { z0: 0, z1: 1 } < PositionKey { z0: 1, z1: 0 },
            "並びが (z0, z1) の辞書順でなくなった"
        );
        assert!(
            PositionKey { z0: 1, z1: 0 } < PositionKey { z0: 1, z1: 1 },
            "z0 が同じときに z1 で決まっていない"
        );
    }

    /// USI の `position` 行は、`moves` から後ろを見ずに局面の SFEN だけで鍵を作る（移行の前と同じ）。
    #[test]
    fn a_usi_position_line_ignores_the_moves() {
        let sfen = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";
        let line = format!("position sfen {sfen} moves 3c3d");
        assert_eq!(
            position_key_from_sfen(&line).expect("USI の行"),
            position_key_from_sfen(sfen).expect("SFEN"),
        );
        assert_eq!(
            position_key_from_sfen("position startpos moves 7g7f").expect("平手の行"),
            key_of(&Position::new()),
        );
    }

    /// 決まった局面から、決まった鍵が出る。
    ///
    /// **この値はディスクの索引に書かれている。** 乱数表の種・作る順・添字の付け方・
    /// 持駒の枚数を bucket へ落とす位置、どれが動いてもここが落ちる。落ちたときに
    /// 「テストの期待値が古い」と読んで書き換えると、**既にある索引が全部
    /// 別の局面を指すようになる**。書き換える前に、索引を作り直す算段を付けること。
    ///
    /// 値は移行の前（`shogi_core` の局面から作っていたとき）に固定したもので、oxshogi の局面から作っても同じ。
    /// 平手と駒落ちを両方見るのは、盤だけの局面と持駒のある局面で通る項が違うため。
    #[test]
    fn the_same_position_always_yields_the_same_key() {
        let hirate = key_of(&Position::new());
        assert_eq!(
            (hirate.z0, hirate.z1),
            (0x32cc_4ccb_2c51_c541, 0x2049_872a_80d5_a95c),
            "平手の鍵が変わった"
        );

        let nimai = key_of(record(&one_move_kif("二枚落ち")).initial_position());
        assert_eq!(
            (nimai.z0, nimai.z1),
            (0x3a35_afbb_1668_d8c5, 0x7958_2b7f_482f_4368),
            "二枚落ちの鍵が変わった"
        );
    }

    /// **一手ごとに**、決まった鍵が出る。
    ///
    /// **最終局面だけでは足りない。** 3手目の成りは4手目に取られて消えるので、
    /// 成りを落としても7手目の局面は変わらない（`CAPTURE_PROMOTE_DROP_KIF` の doc）。
    #[test]
    fn every_move_always_yields_the_same_key() {
        let got: Vec<(u64, u64)> = mainline_positions(&record(CAPTURE_PROMOTE_DROP_KIF))
            .iter()
            .skip(1)
            .map(|position| {
                let k = key_of(position);
                (k.z0, k.z1)
            })
            .collect();

        assert_eq!(
            got,
            vec![
                (0x81f2_c215_dfa8_bc3a, 0xb8e1_e9ad_d6d2_6bb6),
                (0xe8c1_5903_ae81_863f, 0xc4d9_1aef_f082_e37d),
                (0x2eb1_41bd_f539_edb1, 0xa18f_3693_2163_8807),
                (0x08de_5e93_3e18_287d, 0xd6ee_1167_d628_2ff5),
                (0x78e4_52ce_7190_eebd, 0x8f2a_c1a6_2969_421b),
                (0xde97_7d5f_c8aa_5418, 0xc862_55cd_ab0a_db48),
                (0x4021_f0c9_0565_a4c0, 0xec7c_1f2d_d737_26b8),
            ],
            "手ごとの鍵が変わった"
        );
    }

    /// 移行の前（`shogi_core` の局面から作っていたとき）と、全部の局面で同じ鍵になる。
    ///
    /// 決まった値の2本は平手・二枚落ちと1本の手順しか見ない。ここは手合割15種と平手の1手目、
    /// 取る・成る・打つを含む手順の全部の局面（題材ごとに開始局面から順）を見る。
    /// 値は移行の前の版（`shogi_core` の局面から鍵を作っていた版）が出したもの。
    #[test]
    fn every_key_is_the_one_before_the_migration() {
        const BEFORE: [(u64, u64); 40] = [
            (0x83e4_ab78_01fa_8942, 0x94e4_f071_fdfc_1592),
            (0xead7_306e_70d3_b347, 0xe8dc_0333_dbac_9d59),
            (0xb652_7461_e47a_890f, 0xcc68_60cf_e65c_7135),
            (0xdf61_ef77_9553_b30a, 0xb050_938d_c00c_f9fe),
            (0xb7f2_eaff_40fb_4bb8, 0xade6_6458_754f_3f97),
            (0xdec1_71e9_31d2_71bd, 0xd1de_971a_531f_b75c),
            (0xfdbd_81fe_4c15_2a8d, 0x5227_7495_871a_c040),
            (0x948e_1ae8_3d3c_1088, 0x2e1f_87d7_a14a_488b),
            (0x0e23_ee3c_5769_1a3f, 0x405a_bf56_c09c_696d),
            (0x6710_752a_2640_203a, 0x3c62_4c14_e6cc_e1a6),
            (0x3a35_afbb_1668_d8c5, 0x7958_2b7f_482f_4368),
            (0x5306_34ad_6741_e2c0, 0x0560_d83d_6e7f_cba3),
            (0xc9ab_c079_0d14_e877, 0x6b25_e0bc_0fa9_ea45),
            (0xa098_5b6f_7c3d_d272, 0x171d_13fe_29f9_628e),
            (0x0f83_70a2_f3e8_d888, 0x21d4_bbc1_538f_27cf),
            (0x66b0_ebb4_82c1_e28d, 0x5dec_4883_75df_af04),
            (0x1ef9_45dc_2c42_fe06, 0xd705_beb0_a1cd_dc4b),
            (0x77ca_deca_5d6b_c403, 0xab3d_4df2_879d_5480),
            (0x78ba_5776_c8ac_dc27, 0x7af9_779f_b2aa_46e6),
            (0x1189_cc60_b985_e622, 0x06c1_84dd_94fa_ce2d),
            (0x69c0_6208_1706_faa9, 0x8c28_72ee_40e8_bd62),
            (0x00f3_f91e_662f_c0ac, 0xf010_81ac_66b8_35a9),
            (0x96e9_864d_095e_13be, 0xf824_f07e_e1fb_d07b),
            (0xffda_1d5b_7877_29bb, 0x841c_033c_c7ab_58b0),
            (0xc4c7_cb7e_580e_a250, 0x0a9d_6e2b_2f29_ee0a),
            (0xadf4_5068_2927_9855, 0x76a5_9d69_0979_66c1),
            (0x3bee_2f3b_4656_4b47, 0x7e91_ecbb_8e3a_8313),
            (0x52dd_b42d_377f_7142, 0x02a9_1ff9_a86a_0bd8),
            (0xd459_29ea_9198_9382, 0xfa27_e026_17a6_d30b),
            (0xbd6a_b2fc_e0b1_a987, 0x861f_1364_31f6_5bc0),
            (0x32cc_4ccb_2c51_c541, 0x2049_872a_80d5_a95c),
            (0x81f2_c215_dfa8_bc3a, 0xb8e1_e9ad_d6d2_6bb6),
            (0x32cc_4ccb_2c51_c541, 0x2049_872a_80d5_a95c),
            (0x81f2_c215_dfa8_bc3a, 0xb8e1_e9ad_d6d2_6bb6),
            (0xe8c1_5903_ae81_863f, 0xc4d9_1aef_f082_e37d),
            (0x2eb1_41bd_f539_edb1, 0xa18f_3693_2163_8807),
            (0x08de_5e93_3e18_287d, 0xd6ee_1167_d628_2ff5),
            (0x78e4_52ce_7190_eebd, 0x8f2a_c1a6_2969_421b),
            (0xde97_7d5f_c8aa_5418, 0xc862_55cd_ab0a_db48),
            (0x4021_f0c9_0565_a4c0, 0xec7c_1f2d_d737_26b8),
        ];
        let texts: Vec<String> = HANDICAPS
            .iter()
            .chain(std::iter::once(&"平手"))
            .map(|handicap| one_move_kif(handicap))
            .chain(std::iter::once(CAPTURE_PROMOTE_DROP_KIF.to_owned()))
            .collect();
        let got: Vec<(u64, u64)> = texts
            .iter()
            .flat_map(|text| mainline_positions(&record(text)))
            .map(|position| {
                let k = key_of(&position);
                (k.z0, k.z1)
            })
            .collect();
        assert_eq!(got, BEFORE, "移行の前と鍵が変わった");
    }

    /// 持駒の多い局面も、移行の前と同じ鍵になる（持駒の bucket の付け方を見る）。
    /// 値は移行の前の版で `position_key_from_sfen` が出したもの
    #[test]
    fn a_position_with_many_pieces_in_hand_keeps_its_key() {
        for (sfen, (z0, z1)) in [
            (
                "4k4/9/9/9/9/9/9/9/4K4 b 2R2B4G4S4N4L18P 1",
                (0x295a_7b9e_6598_1b11, 0x19ab_1047_34d8_3c81),
            ),
            (
                "4k4/9/9/9/9/9/9/9/4K4 w 2r2b4g4s4n4l18p 1",
                (0x37cf_7854_166c_c5b6, 0xe39e_b528_1e46_1bc2),
            ),
        ] {
            let key = position_key_from_sfen(sfen).expect("題材の SFEN が読めること");
            assert_eq!((key.z0, key.z1), (z0, z1), "{sfen}");
        }
    }

    const HIRATE: &str = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL";

    /// 検索の綴りの前置き（`position`・`sfen`・`startpos`）と手数の有無で鍵が変わらない
    #[test]
    fn the_search_spelling_reads_the_same_position_in_every_form() {
        let plain = position_key_from_sfen(&format!("{HIRATE} b - 1")).expect("読めること");
        for spelling in [
            format!("sfen {HIRATE} b - 1"),
            format!("position sfen {HIRATE} b - 1"),
            format!("  {HIRATE}   b - 1  "),
            format!("{HIRATE} b -"),
            "startpos".to_owned(),
            "position startpos".to_owned(),
        ] {
            assert_eq!(
                position_key_from_sfen(&spelling).expect("読めること"),
                plain,
                "{spelling}"
            );
        }
        assert_eq!(plain, key_of(&Position::new()));
    }

    /// 読めない綴りは、綴りを刈って名指す
    #[test]
    fn an_unreadable_spelling_is_named_without_its_whole_body() {
        let huge = format!("\0{}", "9".repeat(200_000));
        for input in [
            format!("{huge} b - 1"),
            format!("{HIRATE} {huge} - 1"),
            format!("{HIRATE} b \u{0} 1"),
        ] {
            let message = position_key_from_sfen(&input)
                .expect_err("読めない綴りが通った")
                .to_string();
            assert!(message.starts_with("invalid sfen: "), "{message}");
            assert!(message.chars().count() < 1000, "文言が刈られていない");
            assert!(!message.contains('\0'), "制御文字がそのまま入っている");
        }
        assert!(matches!(
            position_key_from_sfen("   "),
            Err(SfenParseError::Empty)
        ));
    }

    /// 持駒の上限を超える綴りを受けない（鍵が上限の bucket と同じになるため）
    #[test]
    fn a_hand_count_beyond_the_limit_is_rejected() {
        assert!(position_key_from_sfen(&format!("{HIRATE} b 18P 1")).is_ok());
        assert!(matches!(
            position_key_from_sfen(&format!("{HIRATE} b 19P 1")),
            Err(SfenParseError::TooManyInHand)
        ));
        assert!(position_key_from_sfen(&format!("{HIRATE} b 99999999999999999999P 1")).is_err());
    }
}
