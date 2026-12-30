//! キャッシュの形式の、数値と文字列の表現。整数はリトルエンディアンで表す。
//! 値の意味と順序は `format` が定義する。

/// キャッシュのバイト列を先頭から順に書き込む値。
#[derive(Debug, Default)]
pub(super) struct Writer(Vec<u8>);

impl Writer {
    pub(super) fn bytes(&mut self, bytes: &[u8]) {
        self.0.extend_from_slice(bytes);
    }

    pub(super) fn u8(&mut self, v: u8) {
        self.0.push(v);
    }

    pub(super) fn u16(&mut self, v: u16) {
        self.bytes(&v.to_le_bytes());
    }

    pub(super) fn u32(&mut self, v: u32) {
        self.bytes(&v.to_le_bytes());
    }

    pub(super) fn u64(&mut self, v: u64) {
        self.bytes(&v.to_le_bytes());
    }

    pub(super) fn len(&mut self, len: usize) {
        self.u32(len as u32);
    }

    pub(super) fn string(&mut self, s: &str) {
        self.len(s.len());
        self.bytes(s.as_bytes());
    }

    pub(super) fn finish(self) -> Vec<u8> {
        self.0
    }
}

/// キャッシュのバイト列を先頭から順に読み取る値。
///
/// 全部のメソッドは、残りのバイト数が不足している場合に、パニックしないで `Err` を返す。
pub(super) struct Reader<'a> {
    rest: &'a [u8],
}

impl<'a> Reader<'a> {
    pub(super) fn new(bytes: &'a [u8]) -> Self {
        Self { rest: bytes }
    }

    fn take(&mut self, len: usize) -> Result<&'a [u8], String> {
        let (taken, rest) = self.rest.split_at_checked(len).ok_or("unexpected eof")?;
        self.rest = rest;
        Ok(taken)
    }

    pub(super) fn array<const N: usize>(&mut self) -> Result<[u8; N], String> {
        let (taken, rest) = self.rest.split_first_chunk().ok_or("unexpected eof")?;
        self.rest = rest;
        Ok(*taken)
    }

    pub(super) fn u8(&mut self) -> Result<u8, String> {
        self.array().map(u8::from_le_bytes)
    }

    pub(super) fn u16(&mut self) -> Result<u16, String> {
        self.array().map(u16::from_le_bytes)
    }

    pub(super) fn u32(&mut self) -> Result<u32, String> {
        self.array().map(u32::from_le_bytes)
    }

    pub(super) fn u64(&mut self) -> Result<u64, String> {
        self.array().map(u64::from_le_bytes)
    }

    pub(super) fn str(&mut self) -> Result<&'a str, String> {
        let len = self.u32()? as usize;
        std::str::from_utf8(self.take(len)?).map_err(|e| e.to_string())
    }

    /// 要素の数を読み取る。`min_bytes_each` は、1つの要素が使用する最小のバイト数である。
    ///
    /// キャッシュの内容は破損している可能性があるので、メモリを確保する大きさには、`u32` ではなく、この戻り値を使用する。
    ///
    /// # エラー
    ///
    /// 残りのバイト数で表現できない数の場合に返す。
    pub(super) fn len(&mut self, min_bytes_each: usize) -> Result<usize, String> {
        let len = self.u32()? as usize;
        let remaining = self.rest.len();
        if len.saturating_mul(min_bytes_each) > remaining {
            return Err(format!("bad length: {len} (remaining {remaining} bytes)"));
        }
        Ok(len)
    }
}
