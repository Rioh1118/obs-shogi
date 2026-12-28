//! OS がファイルをエンジンとして起動できるかどうかを、起動する前に判定する。実行ファイルの形式、CPU、
//! 権限、macOS の隔離属性の読み取り方を隠蔽する。

use serde::Serialize;
use std::fs;
use std::path::Path;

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
    #[cfg(not(windows))]
    return inspect_on(path, &Host::this_machine());
    #[cfg(windows)]
    return inspect_with(path, program_kind);
}

#[cfg(not(windows))]
fn inspect_on(path: &Path, host: &Host) -> Inspection {
    inspect_with(path, |resolved| program_kind(resolved, host))
}

fn inspect_with(path: &Path, program_kind: impl Fn(&Path) -> Kind) -> Inspection {
    let Ok(resolved) = fs::canonicalize(path) else {
        return Inspection::Program(Launchability::Unreadable);
    };
    let file_name = resolved
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    if is_shared_library(&file_name) {
        return Inspection::NotAProgram;
    }

    match program_kind(&resolved) {
        Kind::NotAProgram => Inspection::NotAProgram,
        Kind::Unreadable => Inspection::Program(Launchability::Unreadable),
        Kind::OtherPlatform => Inspection::Program(Launchability::WrongPlatform),
        Kind::Native => Inspection::Program(launchability(&resolved)),
    }
}

enum Kind {
    Native,
    // Windows の `program_kind` は、この列挙子を作成しない。
    #[cfg_attr(windows, allow(dead_code))]
    OtherPlatform,
    NotAProgram,
    Unreadable,
}

// 共有ライブラリの先頭のバイトは、実行ファイルと同じ形式（Mach-O、ELF）である。
fn is_shared_library(file_name: &str) -> bool {
    let lower = file_name.to_ascii_lowercase();
    lower.ends_with(".dylib") || lower.ends_with(".so") || lower.contains(".so.")
}

#[cfg(not(windows))]
const HEAD_LEN: u64 = 512;

#[cfg(not(windows))]
fn program_kind(path: &Path, host: &Host) -> Kind {
    use std::io::Read;

    let mut head = Vec::new();
    let read = fs::File::open(path).and_then(|file| file.take(HEAD_LEN).read_to_end(&mut head));
    match read {
        Ok(_) if head.len() < 4 => Kind::NotAProgram,
        Ok(_) => header_kind(&head, host),
        Err(_) => Kind::Unreadable,
    }
}

// Windows では、`.exe` と `.dll` の両方の先頭が `MZ` なので、先頭のバイトでは区別できない。
#[cfg(windows)]
fn program_kind(path: &Path) -> Kind {
    let is_exe = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
    if is_exe {
        Kind::Native
    } else {
        Kind::NotAProgram
    }
}

#[cfg(not(windows))]
fn header_kind(head: &[u8], host: &Host) -> Kind {
    // Mach-O の識別子は5つある。32ビットと64ビットの、それぞれ2つのエンディアンと、universal である。
    const MACH_O: [[u8; 4]; 5] = [
        [0xfe, 0xed, 0xfa, 0xce],
        [0xfe, 0xed, 0xfa, 0xcf],
        [0xce, 0xfa, 0xed, 0xfe],
        [0xcf, 0xfa, 0xed, 0xfe],
        [0xca, 0xfe, 0xba, 0xbe],
    ];
    const ELF: [u8; 4] = [0x7f, b'E', b'L', b'F'];

    let magic = [head[0], head[1], head[2], head[3]];
    let format = if MACH_O.contains(&magic) {
        Format::MachO
    } else if magic == ELF {
        Format::Elf
    } else if magic.starts_with(b"#!") {
        return Kind::Native;
    } else if magic.starts_with(b"MZ") {
        return Kind::OtherPlatform;
    } else {
        return Kind::NotAProgram;
    };
    if Some(format) != native_format() {
        return Kind::OtherPlatform;
    }
    let cpus = match format {
        Format::MachO => mach_o_cpus(head),
        Format::Elf => vec![elf_cpu(head)],
    };
    if host.runs_any(&cpus) {
        Kind::Native
    } else {
        Kind::OtherPlatform
    }
}

#[cfg(not(windows))]
#[derive(Clone, Copy, PartialEq, Eq)]
enum Format {
    MachO,
    Elf,
}

#[cfg(not(windows))]
fn native_format() -> Option<Format> {
    if cfg!(target_os = "macos") {
        Some(Format::MachO)
    } else if cfg!(unix) {
        Some(Format::Elf)
    } else {
        None
    }
}

#[cfg(not(windows))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Cpu {
    X86_64,
    Arm64,
}

#[cfg(not(windows))]
#[derive(Debug, Clone, Copy)]
struct Host {
    cpu: Option<Cpu>,
    translates_x86_64: bool,
}

#[cfg(not(windows))]
impl Host {
    #[cfg(target_os = "macos")]
    fn this_machine() -> Self {
        if cfg!(target_arch = "aarch64") {
            Host {
                cpu: Some(Cpu::Arm64),
                translates_x86_64: rosetta_is_installed(),
            }
        } else {
            Host {
                cpu: None,
                translates_x86_64: false,
            }
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    fn this_machine() -> Self {
        let cpu = if cfg!(target_arch = "x86_64") {
            Some(Cpu::X86_64)
        } else if cfg!(target_arch = "aarch64") {
            Some(Cpu::Arm64)
        } else {
            None
        };
        Host {
            cpu,
            translates_x86_64: false,
        }
    }

    fn runs_any(&self, cpus: &[Option<Cpu>]) -> bool {
        let Some(host) = self.cpu else {
            return true;
        };
        cpus.is_empty()
            || cpus.iter().any(|cpu| match cpu {
                None => true,
                Some(cpu) if *cpu == host => true,
                Some(Cpu::X86_64) => self.translates_x86_64,
                Some(Cpu::Arm64) => false,
            })
    }
}

// macOS に Rosetta 2 をインストールすると、2つのファイルのどちらかが存在する。
#[cfg(target_os = "macos")]
fn rosetta_is_installed() -> bool {
    [
        "/Library/Apple/usr/libexec/oah/libRosettaRuntime",
        "/Library/Apple/usr/share/rosetta/rosetta",
    ]
    .iter()
    .any(|marker| Path::new(marker).exists())
}

#[cfg(not(windows))]
fn cpu_of_mach_o(cputype: u32) -> Option<Cpu> {
    const CPU_TYPE_X86_64: u32 = 0x0100_0007;
    const CPU_TYPE_ARM64: u32 = 0x0100_000c;
    match cputype {
        CPU_TYPE_X86_64 => Some(Cpu::X86_64),
        CPU_TYPE_ARM64 => Some(Cpu::Arm64),
        _ => None,
    }
}

#[cfg(not(windows))]
fn u32_at(head: &[u8], at: usize, big_endian: bool) -> Option<u32> {
    let bytes: [u8; 4] = head.get(at..at + 4)?.try_into().ok()?;
    Some(if big_endian {
        u32::from_be_bytes(bytes)
    } else {
        u32::from_le_bytes(bytes)
    })
}

// universal の Mach-O の CPU の表（`mach-o/fat.h`）は、常にビッグエンディアンである。Java のクラス
// ファイルも、同じ4バイトで開始する。
#[cfg(not(windows))]
fn mach_o_cpus(head: &[u8]) -> Vec<Option<Cpu>> {
    const MAX_FAT_ARCHS: u32 = 16;
    const FAT_ARCH_LEN: usize = 20;
    match head[..4] {
        [0xca, 0xfe, 0xba, 0xbe] => {
            let count = u32_at(head, 4, true).unwrap_or(0);
            if count == 0 || count > MAX_FAT_ARCHS {
                return vec![None];
            }
            (0..count as usize)
                .map(|i| u32_at(head, 8 + i * FAT_ARCH_LEN, true).and_then(cpu_of_mach_o))
                .collect()
        }
        [0xfe, 0xed, 0xfa, _] => vec![u32_at(head, 4, true).and_then(cpu_of_mach_o)],
        _ => vec![u32_at(head, 4, false).and_then(cpu_of_mach_o)],
    }
}

// ELF の CPU の番号（`e_machine`）は、オフセット18の2バイトで、エンディアンは、オフセット5の値で決定する。
#[cfg(not(windows))]
fn elf_cpu(head: &[u8]) -> Option<Cpu> {
    const EM_X86_64: u16 = 62;
    const EM_AARCH64: u16 = 183;
    let bytes: [u8; 2] = head.get(18..20)?.try_into().ok()?;
    let machine = match head.get(5) {
        Some(2) => u16::from_be_bytes(bytes),
        _ => u16::from_le_bytes(bytes),
    };
    match machine {
        EM_X86_64 => Some(Cpu::X86_64),
        EM_AARCH64 => Some(Cpu::Arm64),
        _ => None,
    }
}

#[cfg(unix)]
fn launchability(path: &Path) -> Launchability {
    use std::os::unix::fs::PermissionsExt;
    let Ok(meta) = fs::metadata(path) else {
        return Launchability::Unreadable;
    };
    if meta.permissions().mode() & 0o111 == 0 {
        return Launchability::NotExecutable;
    }
    if quarantine_blocks(path) {
        return Launchability::Quarantined;
    }
    Launchability::Ready
}

#[cfg(not(unix))]
fn launchability(_path: &Path) -> Launchability {
    Launchability::Ready
}

#[cfg(target_os = "macos")]
fn quarantine_blocks(path: &Path) -> bool {
    // `xattr::get` は、シンボリックリンクのリンク先ではなく、リンクそのものの属性を読み取る。
    let Ok(Some(value)) = xattr::get(path, "com.apple.quarantine") else {
        return false;
    };
    !quarantine_is_approved(&String::from_utf8_lossy(&value))
}

#[cfg(all(unix, not(target_os = "macos")))]
fn quarantine_blocks(_path: &Path) -> bool {
    false
}

// macOS を除く OS では、テストだけがこの関数を呼び出す。
// macOS の隔離属性の値は、`<フラグ(16進数)>;<時刻>;<アプリ>;<UUID>` の形式である。利用者が開くことを
// 許可すると、フラグの 0x0040 のビットが 1 になる。
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn quarantine_is_approved(value: &str) -> bool {
    const USER_APPROVED: u16 = 0x0040;
    value
        .split(';')
        .next()
        .and_then(|flags| u16::from_str_radix(flags, 16).ok())
        .is_some_and(|flags| flags & USER_APPROVED != 0)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};
    use test_support::dir::temp_dir;

    const MACH_O_64: [u8; 4] = [0xcf, 0xfa, 0xed, 0xfe];
    const ELF: [u8; 4] = [0x7f, b'E', b'L', b'F'];
    const NATIVE: [u8; 4] = if cfg!(target_os = "macos") {
        MACH_O_64
    } else {
        ELF
    };
    const FOREIGN: [u8; 4] = if cfg!(target_os = "macos") {
        ELF
    } else {
        MACH_O_64
    };

    fn write(path: &Path, head: &[u8], mode: u32) {
        let mut bytes = head.to_vec();
        bytes.extend_from_slice(b"rest of the file");
        fs::write(path, bytes).expect("書けない");
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).expect("権限を変えられない");
    }

    fn program(launch: Launchability) -> Inspection {
        Inspection::Program(launch)
    }

    #[test]
    fn native_formats_are_programs_and_others_are_not() {
        let dir = temp_dir("launchable-formats");
        write(&dir.join("native"), &NATIVE, 0o755);
        write(&dir.join("run.sh"), b"#!/bin/sh\n", 0o755);
        write(&dir.join("nn.bin"), b"\x00\x01\x02\x03", 0o755);
        fs::write(dir.join("tiny"), b"#").expect("書けない");

        assert_eq!(inspect(&dir.join("native")), program(Launchability::Ready));
        assert_eq!(inspect(&dir.join("run.sh")), program(Launchability::Ready));
        assert_eq!(inspect(&dir.join("nn.bin")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("tiny")), Inspection::NotAProgram);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn executables_for_another_os_are_reported_as_the_wrong_platform() {
        let dir = temp_dir("launchable-foreign");
        write(&dir.join("YaneuraOu_AVX2.exe"), b"MZ\x90\x00", 0o644);
        write(&dir.join("foreign"), &FOREIGN, 0o755);

        assert_eq!(
            inspect(&dir.join("YaneuraOu_AVX2.exe")),
            program(Launchability::WrongPlatform)
        );
        assert_eq!(
            inspect(&dir.join("foreign")),
            program(Launchability::WrongPlatform)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn shared_libraries_are_not_programs() {
        let dir = temp_dir("launchable-libs");
        fs::create_dir_all(dir.join("v1.so.2")).expect("作れない");
        write(&dir.join("libomp.dylib"), &MACH_O_64, 0o755);
        write(&dir.join("libfoo.so.1"), &ELF, 0o755);
        write(&dir.join("libbar.so"), &ELF, 0o755);
        write(&dir.join("LIBBAZ.DYLIB"), &MACH_O_64, 0o755);
        write(&dir.join("v1.so.2/engine"), &NATIVE, 0o755);

        assert_eq!(inspect(&dir.join("libomp.dylib")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("libfoo.so.1")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("libbar.so")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("LIBBAZ.DYLIB")), Inspection::NotAProgram);
        assert_eq!(
            inspect(&dir.join("v1.so.2/engine")),
            program(Launchability::Ready)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn every_mach_o_header_is_judged_alike() {
        let expected = if cfg!(target_os = "macos") {
            program(Launchability::Ready)
        } else {
            program(Launchability::WrongPlatform)
        };
        let dir = temp_dir("launchable-mach-o");
        for (i, head) in [
            [0xfe, 0xed, 0xfa, 0xce],
            [0xfe, 0xed, 0xfa, 0xcf],
            [0xce, 0xfa, 0xed, 0xfe],
            [0xcf, 0xfa, 0xed, 0xfe],
            [0xca, 0xfe, 0xba, 0xbe],
        ]
        .iter()
        .enumerate()
        {
            let path = dir.join(format!("engine{i}"));
            write(&path, head, 0o755);
            assert_eq!(inspect(&path), expected, "{head:02x?}");
        }
        let _ = fs::remove_dir_all(&dir);
    }

    fn native_for(cpu: Cpu) -> Vec<u8> {
        if cfg!(target_os = "macos") {
            let cputype: u32 = match cpu {
                Cpu::X86_64 => 0x0100_0007,
                Cpu::Arm64 => 0x0100_000c,
            };
            let mut head = MACH_O_64.to_vec();
            head.extend_from_slice(&cputype.to_le_bytes());
            head
        } else {
            let machine: u16 = match cpu {
                Cpu::X86_64 => 62,
                Cpu::Arm64 => 183,
            };
            let mut head = vec![0x7f, b'E', b'L', b'F', 2, 1, 1, 0];
            head.resize(18, 0);
            head.extend_from_slice(&machine.to_le_bytes());
            head
        }
    }

    const INTEL: Host = Host {
        cpu: Some(Cpu::X86_64),
        translates_x86_64: false,
    };
    const APPLE_SILICON_WITHOUT_ROSETTA: Host = Host {
        cpu: Some(Cpu::Arm64),
        translates_x86_64: false,
    };
    const APPLE_SILICON_WITH_ROSETTA: Host = Host {
        cpu: Some(Cpu::Arm64),
        translates_x86_64: true,
    };

    #[test]
    fn an_executable_for_another_cpu_is_reported_as_the_wrong_platform() {
        let dir = temp_dir("launchable-cpu");
        write(&dir.join("for_intel"), &native_for(Cpu::X86_64), 0o755);
        write(&dir.join("for_arm"), &native_for(Cpu::Arm64), 0o755);
        let judged = |name: &str, host: &Host| inspect_on(&dir.join(name), host);

        assert_eq!(judged("for_intel", &INTEL), program(Launchability::Ready));
        assert_eq!(
            judged("for_arm", &INTEL),
            program(Launchability::WrongPlatform)
        );
        assert_eq!(
            judged("for_arm", &APPLE_SILICON_WITHOUT_ROSETTA),
            program(Launchability::Ready)
        );
        assert_eq!(
            judged("for_intel", &APPLE_SILICON_WITHOUT_ROSETTA),
            program(Launchability::WrongPlatform)
        );
        assert_eq!(
            judged("for_intel", &APPLE_SILICON_WITH_ROSETTA),
            program(Launchability::Ready)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_universal_mach_o_runs_if_any_slice_runs() {
        fn fat(cputypes: &[u32]) -> Vec<u8> {
            let mut head = vec![0xca, 0xfe, 0xba, 0xbe];
            head.extend_from_slice(&(cputypes.len() as u32).to_be_bytes());
            for cputype in cputypes {
                head.extend_from_slice(&cputype.to_be_bytes());
                head.extend_from_slice(&[0; 16]);
            }
            head
        }
        let both = mach_o_cpus(&fat(&[0x0100_0007, 0x0100_000c]));
        assert_eq!(both, vec![Some(Cpu::X86_64), Some(Cpu::Arm64)]);
        assert!(INTEL.runs_any(&both));
        assert!(APPLE_SILICON_WITHOUT_ROSETTA.runs_any(&both));

        let intel_only = mach_o_cpus(&fat(&[0x0100_0007]));
        assert!(!APPLE_SILICON_WITHOUT_ROSETTA.runs_any(&intel_only));
    }

    #[test]
    fn an_unknown_cpu_is_not_refused() {
        assert!(INTEL.runs_any(&mach_o_cpus(&[0xcf, 0xfa, 0xed, 0xfe])));
        assert!(INTEL.runs_any(&mach_o_cpus(&[0xcf, 0xfa, 0xed, 0xfe, 0x12, 0, 0, 0])));
        assert!(INTEL.runs_any(&mach_o_cpus(&[0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 0x41])));
        assert!(INTEL.runs_any(&[elf_cpu(&[0x7f, b'E', b'L', b'F'])]));
        let unknown_machine = Host {
            cpu: None,
            translates_x86_64: false,
        };
        assert!(unknown_machine.runs_any(&[Some(Cpu::Arm64)]));
    }

    #[test]
    fn elf_machines_are_read_in_the_file_byte_order() {
        let mut little = vec![0x7f, b'E', b'L', b'F', 2, 1];
        little.resize(18, 0);
        little.extend_from_slice(&183u16.to_le_bytes());
        assert_eq!(elf_cpu(&little), Some(Cpu::Arm64));

        let mut big = vec![0x7f, b'E', b'L', b'F', 2, 2];
        big.resize(18, 0);
        big.extend_from_slice(&62u16.to_be_bytes());
        assert_eq!(elf_cpu(&big), Some(Cpu::X86_64));
    }

    #[test]
    fn a_path_that_cannot_be_followed_is_unreadable() {
        let dir = temp_dir("launchable-dangling");
        symlink(dir.join("gone"), dir.join("link")).expect("リンクを作れない");

        assert_eq!(
            inspect(&dir.join("link")),
            program(Launchability::Unreadable)
        );
        assert_eq!(
            inspect(&dir.join("missing")),
            program(Launchability::Unreadable)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_program_without_the_execute_bit_is_not_executable() {
        let dir = temp_dir("launchable-noexec");
        write(&dir.join("engine"), &NATIVE, 0o644);

        assert_eq!(
            inspect(&dir.join("engine")),
            program(Launchability::NotExecutable)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_unreadable_file_is_reported_as_unreadable() {
        let dir = temp_dir("launchable-unreadable");
        write(&dir.join("engine"), &NATIVE, 0o000);
        if fs::File::open(dir.join("engine")).is_ok() {
            let _ = fs::remove_dir_all(&dir);
            return;
        }

        assert_eq!(
            inspect(&dir.join("engine")),
            program(Launchability::Unreadable)
        );
        let _ = fs::set_permissions(dir.join("engine"), fs::Permissions::from_mode(0o644));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_symlink_is_judged_by_its_target() {
        let dir = temp_dir("launchable-link");
        write(&dir.join("real"), &NATIVE, 0o644);
        symlink(dir.join("real"), dir.join("link")).expect("リンクを作れない");

        assert_eq!(
            inspect(&dir.join("link")),
            program(Launchability::NotExecutable)
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_quarantine_flag_decides_approval() {
        assert!(quarantine_is_approved(
            "00c1;6720a1b0;Chrome;D7E1A0F3-0000-0000-0000-000000000000"
        ));
        assert!(!quarantine_is_approved("0081;6720a1b0;Chrome;"));
        assert!(!quarantine_is_approved("0083;6720a1b0;Safari;"));
        assert!(!quarantine_is_approved(""));
        assert!(!quarantine_is_approved("zz;1;x;"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn an_unapproved_quarantine_is_reported_even_through_a_symlink() {
        fn set_quarantine(path: &Path, value: &str) {
            xattr::set(path, "com.apple.quarantine", value.as_bytes()).expect("属性を付けられない");
        }

        let dir = temp_dir("launchable-quarantine");
        write(&dir.join("engine"), &MACH_O_64, 0o755);
        symlink(dir.join("engine"), dir.join("link")).expect("リンクを作れない");

        set_quarantine(&dir.join("engine"), "0081;6720a1b0;Chrome;");
        assert_eq!(
            inspect(&dir.join("engine")),
            program(Launchability::Quarantined)
        );
        assert_eq!(
            inspect(&dir.join("link")),
            program(Launchability::Quarantined)
        );

        set_quarantine(&dir.join("engine"), "00c1;6720a1b0;Chrome;");
        assert_eq!(inspect(&dir.join("engine")), program(Launchability::Ready));
        assert_eq!(inspect(&dir.join("link")), program(Launchability::Ready));
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(all(test, windows))]
mod on_windows {
    use super::*;
    use test_support::dir::temp_dir;

    #[test]
    fn only_exe_files_are_programs_on_windows() {
        let dir = temp_dir("launchable-windows");
        for name in [
            "YaneuraOu.exe",
            "ENGINE.EXE",
            "engine.dll",
            "nn.bin",
            "engine",
        ] {
            fs::write(dir.join(name), b"MZ\x90\x00rest of the file").expect("書けない");
        }

        assert_eq!(
            inspect(&dir.join("YaneuraOu.exe")),
            Inspection::Program(Launchability::Ready)
        );
        assert_eq!(
            inspect(&dir.join("ENGINE.EXE")),
            Inspection::Program(Launchability::Ready)
        );
        assert_eq!(inspect(&dir.join("engine.dll")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("nn.bin")), Inspection::NotAProgram);
        assert_eq!(inspect(&dir.join("engine")), Inspection::NotAProgram);
        assert_eq!(
            inspect(&dir.join("missing.exe")),
            Inspection::Program(Launchability::Unreadable)
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
