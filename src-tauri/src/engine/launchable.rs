//! OS がファイルをエンジンとして起動できるかどうかを、起動する前に判定する。実行ファイルの形式、CPU、
//! 権限、macOS の隔離属性の読み取り方を隠蔽する。

use std::fs;
use std::path::Path;

use serde::Serialize;

/// 実行ファイルを起動できる見込み。起動できない理由が2つ以上ある場合は、`Unreadable`、
/// `WrongPlatform`、`NotExecutable`、`Quarantined` の順で、最初に該当した1つになる
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
pub enum Launchability {
    /// 起動する前に判定できる範囲では、起動できない理由がない
    Ready,
    /// 実行の権限がない。Unix の権限を記録していない zip を展開した場合に該当する
    NotExecutable,
    /// macOS の隔離属性があり、利用者が開くことを許可していない。許可した後に属性が残っている場合は該当しない
    Quarantined,
    /// 読み取れない。リンク先がない場合と、パスが存在しない場合を含む
    Unreadable,
    /// 別の OS 向け、またはこのコンピューターの CPU で動作しない実行ファイル。Windows では発生しない
    WrongPlatform,
}

/// 1つのファイルが実行ファイルであるかどうかと、起動できる見込み
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Inspection {
    /// 実行ファイルではない。共有ライブラリを含む
    NotAProgram,
    Program(Launchability),
}

/// 1つのファイルを検査する。シンボリックリンクの場合は、リンク先を検査する。
///
/// ファイルを同期で読み取るので、非同期の処理からは `spawn_blocking` で呼び出す。
pub fn inspect(path: &Path) -> Inspection {
    match fs::canonicalize(path) {
        Err(_) => Inspection::Program(Launchability::Unreadable),
        Ok(resolved) if is_shared_library(&resolved) => Inspection::NotAProgram,
        Ok(resolved) => inspect_resolved(&resolved),
    }
}

// 共有ライブラリの先頭のバイトは、実行ファイルと同じ形式（Mach-O、ELF）である。
fn is_shared_library(path: &Path) -> bool {
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    name.ends_with(".dylib") || name.ends_with(".so") || name.contains(".so.")
}

// Windows では、`.exe` と `.dll` の両方の先頭が `MZ` なので、先頭のバイトでは区別できない。
#[cfg(windows)]
fn inspect_resolved(path: &Path) -> Inspection {
    let is_exe = path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("exe"));
    if is_exe {
        Inspection::Program(Launchability::Ready)
    } else {
        Inspection::NotAProgram
    }
}

#[cfg(unix)]
fn inspect_resolved(path: &Path) -> Inspection {
    use std::os::unix::fs::PermissionsExt;

    let Ok(head) = read_head(path) else {
        return Inspection::Program(Launchability::Unreadable);
    };
    let Some(format) = header::parse(&head) else {
        return Inspection::NotAProgram;
    };
    Inspection::Program(if !header::Host::this_machine().runs(&format) {
        Launchability::WrongPlatform
    } else {
        match fs::metadata(path) {
            Err(_) => Launchability::Unreadable,
            Ok(meta) if meta.permissions().mode() & 0o111 == 0 => Launchability::NotExecutable,
            Ok(_) if is_quarantined(path) => Launchability::Quarantined,
            Ok(_) => Launchability::Ready,
        }
    })
}

#[cfg(unix)]
fn read_head(path: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read;

    // universal の Mach-O の CPU の表（16個まで）を含む長さ
    const HEAD_LEN: u64 = 512;
    let mut head = Vec::new();
    fs::File::open(path)?
        .take(HEAD_LEN)
        .read_to_end(&mut head)?;
    Ok(head)
}

/// ファイルの先頭のバイト列から、実行ファイルの形式と CPU を読み取る。
#[cfg(unix)]
mod header {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Cpu {
        X86_64,
        Arm64,
    }

    /// 実行ファイルの形式。CPU の `None` は、この2種類ではない CPU、または読み取れない CPU を示す
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Format {
        Script,
        /// universal の場合は、CPU が2つ以上ある
        MachO(Vec<Option<Cpu>>),
        Elf(Option<Cpu>),
        WindowsExe,
    }

    /// 起動するコンピューター
    #[derive(Debug, Clone, Copy)]
    pub struct Host {
        pub is_mac: bool,
        /// `None` の場合は、CPU を理由に拒否しない
        pub cpu: Option<Cpu>,
        /// Rosetta 2 が、Intel 用の実行ファイルを変換して実行できる
        pub has_rosetta: bool,
    }

    impl Host {
        pub fn this_machine() -> Self {
            let is_mac = cfg!(target_os = "macos");
            let cpu = if cfg!(target_arch = "aarch64") {
                Some(Cpu::Arm64)
            } else if cfg!(target_arch = "x86_64") && !is_mac {
                Some(Cpu::X86_64)
            } else {
                // Intel 用にビルドしたアプリは、Rosetta 2 で、Apple silicon の Mac でも動作する。
                None
            };
            Self {
                is_mac,
                cpu,
                has_rosetta: is_mac && rosetta_is_installed(),
            }
        }

        pub fn runs(&self, format: &Format) -> bool {
            match format {
                Format::Script => true,
                Format::WindowsExe => false,
                Format::MachO(cpus) => self.is_mac && cpus.iter().any(|cpu| self.runs_cpu(*cpu)),
                Format::Elf(cpu) => !self.is_mac && self.runs_cpu(*cpu),
            }
        }

        fn runs_cpu(&self, cpu: Option<Cpu>) -> bool {
            let (Some(host), Some(cpu)) = (self.cpu, cpu) else {
                return true;
            };
            cpu == host || (cpu == Cpu::X86_64 && self.has_rosetta)
        }
    }

    // macOS に Rosetta 2 をインストールすると、2つのファイルのどちらかが存在する。
    fn rosetta_is_installed() -> bool {
        [
            "/Library/Apple/usr/libexec/oah/libRosettaRuntime",
            "/Library/Apple/usr/share/rosetta/rosetta",
        ]
        .iter()
        .any(|marker| std::path::Path::new(marker).exists())
    }

    /// 実行ファイルの形式ではない場合は `None` を返す。
    pub fn parse(head: &[u8]) -> Option<Format> {
        match head.first_chunk::<4>()? {
            [b'#', b'!', ..] => Some(Format::Script),
            [b'M', b'Z', ..] => Some(Format::WindowsExe),
            [0x7f, b'E', b'L', b'F'] => Some(Format::Elf(elf_cpu(head))),
            // 32ビットと64ビットの Mach-O は、ビッグエンディアンとリトルエンディアンの2種類がある。
            [0xfe, 0xed, 0xfa, 0xce | 0xcf] => {
                Some(Format::MachO(vec![mach_o_cpu(be_u32(head, 4))]))
            }
            [0xce | 0xcf, 0xfa, 0xed, 0xfe] => Some(Format::MachO(vec![mach_o_cpu(
                be_u32(head, 4).map(u32::swap_bytes),
            )])),
            [0xca, 0xfe, 0xba, 0xbe] => Some(Format::MachO(universal_cpus(head))),
            _ => None,
        }
    }

    // universal の Mach-O の CPU の表（`mach-o/fat.h`）は、常にビッグエンディアンである。Java のクラス
    // ファイルも、同じ4バイトで開始する。
    fn universal_cpus(head: &[u8]) -> Vec<Option<Cpu>> {
        const MAX_CPUS: u32 = 16;
        const ENTRY_LEN: usize = 20;
        match be_u32(head, 4) {
            Some(count @ 1..=MAX_CPUS) => (0..count as usize)
                .map(|i| mach_o_cpu(be_u32(head, 8 + i * ENTRY_LEN)))
                .collect(),
            _ => vec![None],
        }
    }

    fn mach_o_cpu(cpu_type: Option<u32>) -> Option<Cpu> {
        match cpu_type? {
            0x0100_0007 => Some(Cpu::X86_64),
            0x0100_000c => Some(Cpu::Arm64),
            _ => None,
        }
    }

    // ELF の CPU の番号（`e_machine`）は、オフセット18の2バイトで、エンディアンは、オフセット5の値で決定する。
    fn elf_cpu(head: &[u8]) -> Option<Cpu> {
        const BIG_ENDIAN: u8 = 2;
        let bytes = *head.get(18..)?.first_chunk::<2>()?;
        let machine = if head[5] == BIG_ENDIAN {
            u16::from_be_bytes(bytes)
        } else {
            u16::from_le_bytes(bytes)
        };
        match machine {
            62 => Some(Cpu::X86_64),
            183 => Some(Cpu::Arm64),
            _ => None,
        }
    }

    fn be_u32(head: &[u8], at: usize) -> Option<u32> {
        head.get(at..)?
            .first_chunk()
            .copied()
            .map(u32::from_be_bytes)
    }
}

#[cfg(target_os = "macos")]
fn is_quarantined(path: &Path) -> bool {
    // `xattr::get` は、シンボリックリンクのリンク先ではなく、リンクそのものの属性を読み取る。
    match xattr::get(path, "com.apple.quarantine") {
        Ok(Some(value)) => !quarantine_is_approved(&String::from_utf8_lossy(&value)),
        Ok(None) | Err(_) => false,
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
fn is_quarantined(_path: &Path) -> bool {
    false
}

// macOS の隔離属性の値は、`<フラグ(16進数)>;<時刻>;<アプリ>;<UUID>` の形式である。利用者が開くことを
// 許可すると、フラグの 0x0040 のビットが 1 になる。
#[cfg(target_os = "macos")]
fn quarantine_is_approved(value: &str) -> bool {
    const USER_APPROVED: u16 = 0x0040;
    let flags = value.split(';').next().unwrap_or(value);
    u16::from_str_radix(flags, 16).is_ok_and(|flags| flags & USER_APPROVED != 0)
}

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use std::os::unix::fs::{symlink, PermissionsExt};
    use std::path::PathBuf;

    use test_support::dir::temp_dir;

    use super::header::{parse, Cpu, Format, Host};
    use super::*;

    const APPLE_SILICON: Host = Host {
        is_mac: true,
        cpu: Some(Cpu::Arm64),
        has_rosetta: false,
    };
    const INTEL_MAC: Host = Host {
        cpu: Some(Cpu::X86_64),
        ..APPLE_SILICON
    };
    const LINUX: Host = Host {
        is_mac: false,
        ..INTEL_MAC
    };

    fn mach_o(magic: [u8; 4], cpu_type: [u8; 4]) -> Vec<u8> {
        [magic, cpu_type].concat()
    }

    fn universal(cpu_types: &[u32]) -> Vec<u8> {
        let mut head = vec![0xca, 0xfe, 0xba, 0xbe];
        head.extend((cpu_types.len() as u32).to_be_bytes());
        for cpu_type in cpu_types {
            head.extend(cpu_type.to_be_bytes());
            head.extend([0; 16]);
        }
        head
    }

    fn elf(endian: u8, machine: [u8; 2]) -> Vec<u8> {
        let mut head = vec![0; 20];
        head[..4].copy_from_slice(b"\x7fELF");
        head[5] = endian;
        head[18..].copy_from_slice(&machine);
        head
    }

    fn write(dir: &Path, name: &str, contents: &[u8], mode: u32) -> PathBuf {
        let path = dir.join(name);
        fs::write(&path, contents).expect("書けない");
        fs::set_permissions(&path, fs::Permissions::from_mode(mode)).expect("権限を変えられない");
        path
    }

    #[test]
    fn every_mach_o_header_runs_only_on_a_mac_with_the_cpu() {
        const ARM: [u8; 4] = [1, 0, 0, 12];
        const ARM_LE: [u8; 4] = [12, 0, 0, 1];
        for head in [
            mach_o([0xfe, 0xed, 0xfa, 0xce], ARM),
            mach_o([0xfe, 0xed, 0xfa, 0xcf], ARM),
            mach_o([0xce, 0xfa, 0xed, 0xfe], ARM_LE),
            mach_o([0xcf, 0xfa, 0xed, 0xfe], ARM_LE),
            universal(&[0x0100_000c]),
        ] {
            let format = parse(&head).expect("Mach-O");
            assert_eq!(format, Format::MachO(vec![Some(Cpu::Arm64)]), "{head:x?}");
            assert!(APPLE_SILICON.runs(&format));
            assert!(!INTEL_MAC.runs(&format));
            assert!(!LINUX.runs(&format));
        }
    }

    #[test]
    fn an_intel_program_runs_on_apple_silicon_only_with_rosetta() {
        let intel = Format::MachO(vec![Some(Cpu::X86_64)]);
        let with_rosetta = Host {
            has_rosetta: true,
            ..APPLE_SILICON
        };
        assert!(!APPLE_SILICON.runs(&intel));
        assert!(with_rosetta.runs(&intel));
        assert!(INTEL_MAC.runs(&intel));
    }

    #[test]
    fn one_matching_cpu_of_a_universal_program_is_enough() {
        let both = parse(&universal(&[0x0100_0007, 0x0100_000c])).expect("universal");
        assert!(APPLE_SILICON.runs(&both) && INTEL_MAC.runs(&both));
        let intel = parse(&universal(&[0x0100_0007])).expect("universal");
        assert_eq!(intel, Format::MachO(vec![Some(Cpu::X86_64)]));
    }

    #[test]
    fn an_unknown_cpu_is_not_refused() {
        let unknown_host = Host {
            cpu: None,
            ..APPLE_SILICON
        };
        assert!(unknown_host.runs(&Format::MachO(vec![Some(Cpu::Arm64)])));
        for head in [
            universal(&[7]),
            universal(&[]),
            universal(&[1; 17]),
            vec![0xfe, 0xed, 0xfa, 0xcf],
        ] {
            assert!(
                APPLE_SILICON.runs(&parse(&head).expect("Mach-O")),
                "{head:x?}"
            );
        }
        assert!(LINUX.runs(&Format::Elf(None)));
    }

    #[test]
    fn the_elf_cpu_is_read_in_the_byte_order_of_the_file() {
        assert_eq!(
            parse(&elf(1, [62, 0])),
            Some(Format::Elf(Some(Cpu::X86_64)))
        );
        assert_eq!(
            parse(&elf(2, [0, 183])),
            Some(Format::Elf(Some(Cpu::Arm64)))
        );
        assert_eq!(parse(&elf(1, [0, 62])), Some(Format::Elf(None)));
        assert!(LINUX.runs(&Format::Elf(Some(Cpu::X86_64))));
        assert!(!LINUX.runs(&Format::Elf(Some(Cpu::Arm64))));
        assert!(!INTEL_MAC.runs(&Format::Elf(Some(Cpu::X86_64))));
    }

    #[test]
    fn files_are_judged_by_their_contents_and_shared_libraries_by_name() {
        let dir = temp_dir("launchable-contents");
        let folder = dir.join("v1.so.2");
        fs::create_dir(&folder).expect("作れない");
        let script = b"#!/bin/sh\n";
        for (path, expected) in [
            (
                write(&dir, "engine", script, 0o755),
                Inspection::Program(Launchability::Ready),
            ),
            (
                write(&folder, "engine", script, 0o755),
                Inspection::Program(Launchability::Ready),
            ),
            (
                write(&dir, "noexec", script, 0o644),
                Inspection::Program(Launchability::NotExecutable),
            ),
            (
                write(&dir, "a.exe", b"MZ\x90\x00", 0o755),
                Inspection::Program(Launchability::WrongPlatform),
            ),
            (
                write(&dir, "b.exe", b"MZ\x90\x00", 0o644),
                Inspection::Program(Launchability::WrongPlatform),
            ),
            (
                write(&dir, "nn.bin", b"data", 0o755),
                Inspection::NotAProgram,
            ),
            (write(&dir, "short", b"#!", 0o755), Inspection::NotAProgram),
            (
                write(&dir, "a.dylib", script, 0o755),
                Inspection::NotAProgram,
            ),
            (write(&dir, "a.SO", script, 0o755), Inspection::NotAProgram),
            (
                write(&dir, "a.so.1", script, 0o755),
                Inspection::NotAProgram,
            ),
        ] {
            assert_eq!(inspect(&path), expected, "{}", path.display());
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_link_is_judged_by_its_target_and_an_unreadable_path_is_reported() {
        let dir = temp_dir("launchable-links");
        let unreadable = Inspection::Program(Launchability::Unreadable);
        write(&dir, "real", b"#!/bin/sh\n", 0o755);
        symlink(dir.join("real"), dir.join("link.dylib")).expect("リンク");
        symlink(dir.join("gone"), dir.join("dangling")).expect("リンク");
        assert_eq!(
            inspect(&dir.join("link.dylib")),
            Inspection::Program(Launchability::Ready)
        );
        assert_eq!(inspect(&dir.join("dangling")), unreadable);
        assert_eq!(inspect(&dir.join("missing")), unreadable);
        let locked = write(&dir, "locked", b"#!/bin/sh\n", 0o000);
        if fs::read(&locked).is_err() {
            assert_eq!(inspect(&locked), unreadable);
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_quarantine_flag_decides_the_approval() {
        assert!(quarantine_is_approved("00c1;5f;Safari;UUID"));
        for refused in ["0081;5f;Safari;", "0083;;;", "", "zz;5f"] {
            assert!(!quarantine_is_approved(refused), "{refused}");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn an_unapproved_quarantine_is_reported_even_through_a_link() {
        let dir = temp_dir("launchable-quarantine");
        let engine = write(&dir, "engine", b"#!/bin/sh\n", 0o755);
        let link = dir.join("link");
        symlink(&engine, &link).expect("リンク");
        for (value, expected) in [
            ("0081;5f;Safari;", Launchability::Quarantined),
            ("00c1;5f;Safari;", Launchability::Ready),
        ] {
            xattr::set(&engine, "com.apple.quarantine", value.as_bytes()).expect("属性");
            for path in [&engine, &link] {
                assert_eq!(inspect(path), Inspection::Program(expected), "{value}");
            }
        }
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(windows)]
#[cfg(test)]
mod on_windows {
    use test_support::dir::temp_dir;

    use super::*;

    #[test]
    fn only_exe_files_are_programs_on_windows() {
        let dir = temp_dir("launchable-windows");
        let ready = Inspection::Program(Launchability::Ready);
        for (name, expected) in [
            ("YaneuraOu.exe", ready),
            ("ENGINE.EXE", ready),
            ("engine.dll", Inspection::NotAProgram),
            ("nn.bin", Inspection::NotAProgram),
            ("engine", Inspection::NotAProgram),
        ] {
            let path = dir.join(name);
            fs::write(&path, b"MZ\x90\x00rest of the file").expect("書けない");
            assert_eq!(inspect(&path), expected, "{name}");
        }
        assert_eq!(
            inspect(&dir.join("missing.exe")),
            Inspection::Program(Launchability::Unreadable)
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
