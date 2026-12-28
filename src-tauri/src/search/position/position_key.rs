//! 索引で局面を検索するためのキー。局面と、検索する局面の文字列から、キーを計算する方法を隠蔽する。

use oxshogi::{Color, Position, Square};
use thiserror::Error;

use super::zobrist::{self, ZobristValue, MAX_REPRESENTABLE_HAND_COUNT};
use crate::search::message::for_screen;

/// 1つの局面を表す128ビットのハッシュ。手番、盤、持ち駒が等しい局面は、手数が異なっても、同じ値になる。
///
/// 検索は、キーが一致した局面を、実際の局面と比較しないでヒットにする。
///
/// 順序は `z0`、`z1` の順の比較である。値と順序は、索引のキャッシュに保存する形式の一部である。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct PositionKey {
    pub z0: u64,
    pub z1: u64,
}

impl PositionKey {
    pub const ZERO: Self = Self { z0: 0, z1: 0 };

    /// キーを格納するバケットの番号を返す。`z0` の上位8ビットである。
    #[inline]
    pub fn bucket(self) -> u8 {
        (self.z0 >> 56) as u8
    }

    #[inline]
    fn xor_assign(&mut self, rhs: ZobristValue) {
        self.z0 ^= rhs.z0;
        self.z1 ^= rhs.z1;
    }
}

/// 局面のキーを返す。手数は使用しない。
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
        for kind in zobrist::hand_kinds() {
            let count = usize::try_from(hand.count(*kind)).unwrap_or(0);
            if let Some(v) = zobrist::hand_count(color, *kind, count) {
                key.xor_assign(v);
            }
        }
    }

    key
}

/// 検索する局面の文字列を読み取れない理由。`Display` の文を、画面に表示する。
#[derive(Debug, Error)]
pub enum SfenParseError {
    #[error("empty sfen")]
    Empty,

    /// 局面として読み取れない。値は、`for_screen` で変換した入力の文字列である
    #[error("invalid sfen: {0}")]
    Invalid(String),

    /// 1種類の持ち駒の枚数が、`MAX_REPRESENTABLE_HAND_COUNT` を超えている
    #[error("too many pieces in hand (max {MAX_REPRESENTABLE_HAND_COUNT})")]
    TooManyInHand,
}

/// 検索する局面の文字列から、キーを計算する。
///
/// 受け付ける形式は、SFEN の局面、USI の `position` コマンドの `sfen` または `startpos` の形式である。
/// 先頭の `position` と `sfen` は省略できる。`moves` より後の手は適用しないで、指定された局面のキーを返す。
///
/// # エラー
///
/// 空の文字列の場合、局面として読み取れない場合、1種類の持ち駒が `MAX_REPRESENTABLE_HAND_COUNT` 枚を超える場合に返す。
pub fn position_key_from_sfen(input: &str) -> Result<PositionKey, SfenParseError> {
    let mut tokens: Vec<&str> = input.split_whitespace().collect();
    if tokens.is_empty() {
        return Err(SfenParseError::Empty);
    }
    if tokens.first() == Some(&"position") {
        tokens.remove(0);
    }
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
