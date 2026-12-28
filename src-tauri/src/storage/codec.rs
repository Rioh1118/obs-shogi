//! 値とバイト列の変換。圧縮の形式と、展開の前に確保する大きさの判定を隠蔽する。

use super::{BlobStore, StoreError};

/// 1つの値とバイト列の変換。`decode` は、`encode` に渡した値と同じ意味の値を返す。
pub trait Codec {
    /// `encode` に渡す値。借用した値を指定できる
    type Input<'a>;
    /// `decode` が返す値
    type Output;

    fn encode(&self, value: Self::Input<'_>) -> Result<Vec<u8>, String>;
    fn decode(&self, bytes: Vec<u8>) -> Result<Self::Output, String>;
}

/// 内側の [`Codec`] が変換したバイト列を、zstd で圧縮する [`Codec`]。
pub struct Zstd<C>(pub C);

pub const MAX_RATIO: usize = 16;

impl<C: Codec> Codec for Zstd<C> {
    type Input<'a> = C::Input<'a>;
    type Output = C::Output;

    fn encode(&self, value: Self::Input<'_>) -> Result<Vec<u8>, String> {
        let body = self.0.encode(value)?;
        zstd::bulk::compress(&body, 1).map_err(|e| format!("zstd encode: {e}"))
    }

    fn decode(&self, bytes: Vec<u8>) -> Result<Self::Output, String> {
        let body = unzstd(&bytes).map_err(|e| format!("zstd decode: {e}"))?;
        drop(bytes);
        self.0.decode(body)
    }
}

fn unzstd(bytes: &[u8]) -> std::io::Result<Vec<u8>> {
    let limit = bytes.len().saturating_mul(MAX_RATIO);
    match zstd::zstd_safe::get_frame_content_size(bytes) {
        Ok(Some(size)) if size as usize <= limit => zstd::bulk::decompress(bytes, size as usize),
        _ => zstd::stream::decode_all(bytes),
    }
}

/// `value` を `codec` で変換して、`store` の `key` に保存する。
///
/// # エラー
///
/// 変換または保存に失敗した場合に、ログに出力する英語の文を返す。
pub fn save<C: Codec>(
    store: &dyn BlobStore,
    codec: &C,
    key: &str,
    value: C::Input<'_>,
) -> Result<(), String> {
    let bytes = codec.encode(value)?;
    store.save(key, &bytes).map_err(|e| format!("save: {e}"))
}

/// `store` の `key` の値を読み取って、`codec` で変換して返す。
///
/// # エラー
///
/// 値が保存されていない場合、読み取りに失敗した場合、変換に失敗した場合に、ログに出力する英語の文を返す。
pub fn load<C: Codec>(store: &dyn BlobStore, codec: &C, key: &str) -> Result<C::Output, String> {
    let bytes = match store.load(key) {
        Ok(v) => v,
        Err(StoreError::NotFound) => return Err("not found".to_owned()),
        Err(e) => return Err(format!("load: {e}")),
    };
    codec.decode(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::InMemory;

    struct U32Codec;

    impl Codec for U32Codec {
        type Input<'a> = &'a u32;
        type Output = u32;

        fn encode(&self, value: &u32) -> Result<Vec<u8>, String> {
            Ok(value.to_le_bytes().to_vec())
        }

        fn decode(&self, bytes: Vec<u8>) -> Result<u32, String> {
            let b: [u8; 4] = bytes
                .as_slice()
                .try_into()
                .map_err(|_| "4バイトでない".to_owned())?;
            Ok(u32::from_le_bytes(b))
        }
    }

    #[test]
    fn a_value_survives_a_round_trip() {
        let store = InMemory::new();
        save(&store, &U32Codec, "k", &42).expect("置けない");
        assert_eq!(load(&store, &U32Codec, "k").expect("読めない"), 42);
    }

    #[test]
    fn wrapping_in_zstd_does_not_change_the_value() {
        let store = InMemory::new();
        let codec = Zstd(U32Codec);
        save(&store, &codec, "k", &42).expect("置けない");
        assert_eq!(load(&store, &codec, "k").expect("読めない"), 42);
    }

    #[test]
    fn a_compressed_blob_is_not_readable_by_the_inner_codec() {
        let store = InMemory::new();
        save(&store, &Zstd(U32Codec), "k", &42).expect("置けない");
        assert!(load(&store, &U32Codec, "k").is_err());
    }

    #[test]
    fn loading_something_never_saved_fails() {
        let store = InMemory::new();
        assert!(load(&store, &U32Codec, "k").is_err());
    }

    #[test]
    fn a_failing_store_makes_the_save_fail() {
        assert!(save(&InMemory::failing(), &U32Codec, "k", &42).is_err());
    }

    #[test]
    fn a_wrapped_value_records_its_size() {
        let body: Vec<u8> = (0..1u32 << 20)
            .map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8)
            .collect();
        let wrapped = Zstd(Bytes).encode(&body[..]).expect("包めない");
        assert_eq!(
            zstd::zstd_safe::get_frame_content_size(&wrapped).expect("フレームでない"),
            Some(body.len() as u64),
        );
    }

    #[test]
    fn a_frame_without_its_size_is_still_read() {
        let mut enc = zstd::stream::Encoder::new(Vec::new(), 1).expect("包めない");
        enc.include_contentsize(false).expect("設定できない");
        std::io::Write::write_all(&mut enc, &[7u8; 1000]).expect("書けない");
        let old = enc.finish().expect("包めない");
        assert_eq!(
            zstd::zstd_safe::get_frame_content_size(&old).expect("フレームでない"),
            None,
            "題材が大きさを書いている"
        );
        assert_eq!(Zstd(Bytes).decode(old).expect("読めない"), vec![7u8; 1000]);
    }

    #[test]
    fn a_frame_beyond_the_ratio_is_still_read() {
        let n = 4096 * MAX_RATIO;
        let dense = Zstd(Bytes).encode(&vec![0u8; n][..]).expect("包めない");
        assert!(
            dense.len() * MAX_RATIO < n,
            "題材が上限倍率の内に収まっている"
        );
        assert_eq!(Zstd(Bytes).decode(dense).expect("読めない"), vec![0u8; n]);
    }

    struct Bytes;

    impl Codec for Bytes {
        type Input<'a> = &'a [u8];
        type Output = Vec<u8>;

        fn encode(&self, value: &[u8]) -> Result<Vec<u8>, String> {
            Ok(value.to_vec())
        }

        fn decode(&self, bytes: Vec<u8>) -> Result<Vec<u8>, String> {
            Ok(bytes)
        }
    }
}
