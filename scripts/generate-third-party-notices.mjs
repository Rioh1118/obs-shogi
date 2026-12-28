#!/usr/bin/env node

// 使用方法:
//   node scripts/generate-third-party-notices.mjs           `THIRD-PARTY-NOTICES.md` を生成する
//   node scripts/generate-third-party-notices.mjs --check   生成した内容とファイルが異なる場合に、終了コード1で終了する
// OFL-1.1、MIT、BSD、ISC のライセンスは、配布物に、著作権表示とライセンスの本文を含めることを要求する。
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const noticesPath = join(repoRoot, "THIRD-PARTY-NOTICES.md");
const licenseTextsDir = join(repoRoot, "scripts", "license-texts");

const LICENSE_FILE_PATTERN = /^(licen[cs]e|copying|notice)(\..*)?$/i;

// SPDX の式の `OR` は、配布する側が、1つのライセンスを選択できることを示す。
const LICENSE_PREFERENCE = [
  "MIT",
  "Apache-2.0",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Zlib",
  "0BSD",
  "MIT-0",
  "Unlicense",
  "CC0-1.0",
];

function licenseAtomsOf(expression) {
  return expression
    .split(/[()\s/]+|\bOR\b|\bAND\b|\bWITH\b/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

function licenseIdsOf(expression) {
  if (!expression) return [];
  const atoms = licenseAtomsOf(expression);
  if (/\bAND\b|[()]/.test(expression)) return atoms;

  for (const preferred of LICENSE_PREFERENCE) {
    if (atoms.includes(preferred)) return [preferred];
  }
  return atoms.length > 0 ? [[...atoms].sort()[0]] : [];
}

// `@fontsource/lato` の `LICENSE` は、書体のファイルごとの同じ著作権表示を、1行に記載している。
function copyrightNoticesOf(text) {
  const notices = [];
  for (const chunk of text.split(/\r?\n|(?=\bCopyright\b)/i)) {
    const at = chunk.search(/\bcopyright\b/i);
    if (at < 0) continue;
    const notice = chunk
      .slice(at)
      .trim()
      .replace(/\s*\S+:\s*$/, "");
    if (!/\(c\)|©|\b(19|20)\d{2}\b/i.test(notice)) continue;
    if (!notices.includes(notice)) notices.push(notice);
    if (notices.length >= 3) break;
  }
  return notices;
}

function copyrightLinesFrom(packageDir) {
  const cached = copyrightCache.get(packageDir);
  if (cached) return cached;
  const notices = readCopyrightLinesFrom(packageDir);
  copyrightCache.set(packageDir, notices);
  return notices;
}

const copyrightCache = new Map();

function readCopyrightLinesFrom(packageDir) {
  if (!existsSync(packageDir)) return [];
  let entries;
  try {
    entries = readdirSync(packageDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const candidates = entries
    .filter((entry) => entry.isFile() && LICENSE_FILE_PATTERN.test(entry.name))
    .map((entry) => entry.name)
    .sort();

  for (const name of candidates) {
    let text;
    try {
      text = readFileSync(join(packageDir, name), "utf8");
    } catch {
      continue;
    }
    const notices = copyrightNoticesOf(text);
    if (notices.length > 0) return notices;
  }
  return [];
}

// npm は、OS と CPU ごとに別のパッケージに分かれた実行ファイルのうち、`npm ci` を実行した環境に対応するものだけを
// インストールする。`package-lock.json` には、全部の環境のパッケージが、`os`、`cpu`、`libc` と一緒に記載されている。
function hostDependentPackages() {
  const lock = JSON.parse(readFileSync(join(repoRoot, "package-lock.json"), "utf8"));
  const keys = new Set();
  for (const [location, entry] of Object.entries(lock.packages ?? {})) {
    if (!entry.os && !entry.cpu && !entry.libc) continue;
    const name = location.slice(location.lastIndexOf("node_modules/") + "node_modules/".length);
    keys.add(`${name}@${entry.version}`);
  }
  return keys;
}

function collectNpmPackages() {
  const raw = execFileSync("npm", ["query", ".prod", "--json"], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const nodes = JSON.parse(raw);
  const hostDependent = hostDependentPackages();

  const packages = [];
  for (const node of nodes) {
    if (!node.location) continue;
    if (hostDependent.has(`${node.name}@${node.version}`)) continue;
    packages.push({
      name: node.name,
      version: node.version,
      license: normalizeLicenseField(node.license),
      copyright: copyrightLinesFrom(node.path),
      author: authorNameOf(node.author),
      bundledNotices: bundledNoticesOf(node.path),
    });
  }
  return sortByNameVersion(packages);
}

// npm のパッケージ `oxshogi` は、`.wasm` に含まれる crate の表示を、このファイルに記載している。
const BUNDLED_NOTICES_FILE = "THIRD-PARTY-NOTICES.md";

function bundledNoticesOf(packageDir) {
  const path = join(packageDir, BUNDLED_NOTICES_FILE);
  return existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n").trimEnd() : "";
}

function demoteHeadings(markdown, levels) {
  let inFence = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (/^(```|~~~)/.test(line)) inFence = !inFence;
      if (inFence || !/^#{1,6} /.test(line)) return line;
      return "#".repeat(levels) + line;
    })
    .join("\n");
}

function renderBundledNotices(npmPackages) {
  const bundling = npmPackages.filter((pkg) => pkg.bundledNotices);
  if (bundling.length === 0) return "";
  const sections = bundling.map((pkg) =>
    [
      `### ${pkg.name} ${pkg.version} の \`${BUNDLED_NOTICES_FILE}\``,
      "",
      demoteHeadings(pkg.bundledNotices, 3),
    ].join("\n"),
  );
  return [
    "## npm のパッケージが中に持つ表示",
    "",
    `次のパッケージは、中に組み込んだソフトウェアの表示を \`${BUNDLED_NOTICES_FILE}\` として持つ。`,
    "そのまま載せる。",
    "",
    sections.join("\n\n"),
    "",
  ].join("\n");
}

// 古い形式の `package.json` の `license` は、`type` のプロパティがあるオブジェクトである。
function normalizeLicenseField(license) {
  if (typeof license === "string") return license;
  if (license && typeof license.type === "string") return license.type;
  return "";
}

function authorNameOf(author) {
  if (typeof author === "string") return author;
  if (author && typeof author.name === "string") return author.name;
  return "";
}

const SHIPPED_TARGETS = [
  "aarch64-apple-darwin",
  "x86_64-apple-darwin",
  "x86_64-pc-windows-msvc",
  "x86_64-unknown-linux-gnu",
];

function collectCargoPackages() {
  const found = new Map();
  for (const target of SHIPPED_TARGETS) {
    for (const pkg of cargoPackagesFor(target)) {
      found.set(`${pkg.name}@${pkg.version}`, pkg);
    }
  }
  return sortByNameVersion([...found.values()]);
}

function cargoPackagesFor(target) {
  const raw = execFileSync(
    "cargo",
    ["metadata", "--format-version", "1", "--locked", "--filter-platform", target],
    {
      cwd: join(repoRoot, "src-tauri"),
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  const metadata = JSON.parse(raw);

  const byId = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const nodesById = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const workspace = new Set(metadata.workspace_members);

  const reachable = new Set();
  const queue = [...workspace];
  while (queue.length > 0) {
    const id = queue.pop();
    const node = nodesById.get(id);
    if (!node) continue;
    for (const dep of node.deps) {
      const kinds = dep.dep_kinds ?? [];
      const shipped = kinds.length === 0 || kinds.some((k) => k.kind !== "dev");
      if (!shipped || reachable.has(dep.pkg)) continue;
      reachable.add(dep.pkg);
      queue.push(dep.pkg);
    }
  }

  const packages = [];
  for (const id of reachable) {
    if (workspace.has(id)) continue;
    const pkg = byId.get(id);
    if (!pkg) continue;
    packages.push({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license ?? "",
      copyright: copyrightLinesFrom(dirname(pkg.manifest_path)),
      author: (pkg.authors ?? []).join(", "),
    });
  }
  return packages;
}

function sortByNameVersion(packages) {
  return packages.sort((a, b) => {
    if (a.name !== b.name) return a.name < b.name ? -1 : 1;
    if (a.version !== b.version) return a.version < b.version ? -1 : 1;
    return 0;
  });
}

function escapeCell(text) {
  return text.replaceAll("\\", "\\\\").replaceAll("|", "\\|");
}

function attributionOf(pkg) {
  if (pkg.copyright.length > 0) return pkg.copyright.map(escapeCell).join("<br>");
  if (pkg.author) return escapeCell(pkg.author);
  return "—";
}

function renderTable(packages) {
  const rows = packages.map(
    (pkg) =>
      `| ${escapeCell(pkg.name)} | ${escapeCell(pkg.version)} | ${
        escapeCell(pkg.license) || "—"
      } | ${attributionOf(pkg)} |`,
  );
  return [
    "| パッケージ | 版 | ライセンス | 著作権表示 |",
    "| --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

function renderFonts(npmPackages) {
  const fonts = npmPackages.filter((pkg) => pkg.name.startsWith("@fontsource/"));
  const lines = [];
  for (const font of fonts) {
    const attribution =
      font.copyright.length > 0 ? font.copyright : ["（著作権表示が見つからない）"];
    lines.push(`- **${font.name}** ${font.version} — ${font.license || "—"}`);
    for (const line of attribution) lines.push(`  - ${line}`);
  }
  return lines.join("\n");
}

function renderLicenseTexts(ids) {
  const sections = [];
  const missing = [];
  for (const id of ids) {
    const path = join(licenseTextsDir, `${id}.txt`);
    if (!existsSync(path)) {
      missing.push(id);
      continue;
    }
    sections.push(`### ${id}\n\n\`\`\`\n${readFileSync(path, "utf8").trimEnd()}\n\`\`\``);
  }
  if (missing.length > 0) {
    throw new Error(
      `ライセンス本文が無い識別子がある: ${missing.join(", ")}\n` +
        `本文を scripts/license-texts/<識別子>.txt に置くこと。`,
    );
  }

  const stale = readdirSync(licenseTextsDir)
    .filter((name) => name.endsWith(".txt"))
    .map((name) => name.slice(0, -".txt".length))
    .filter((id) => !ids.includes(id));
  if (stale.length > 0) {
    throw new Error(
      `どの依存も使っていないライセンス本文がある: ${stale.join(", ")}\n` +
        `scripts/license-texts/ から消すこと。`,
    );
  }
  return sections.join("\n\n");
}

function render(npmPackages, cargoPackages) {
  const ids = new Set();
  for (const pkg of [...npmPackages, ...cargoPackages]) {
    for (const id of licenseIdsOf(pkg.license)) ids.add(id);
  }
  const sortedIds = [...ids].sort();

  return `${[
    "# サードパーティのライセンス表示",
    "",
    "**このファイルは生成物。手で編集しない。**",
    "`node scripts/generate-third-party-notices.mjs` が作り、`npm run check:notices` が差分で落とす。",
    "",
    "ObsShogi 自身のライセンスは [LICENSE.md](LICENSE.md)（MIT）。",
    "配布しているバイナリには、以下のソフトウェアが含まれる。",
    "",
    "## 同梱している書体",
    "",
    "次の書体は `.woff2` の実体が配布物に載る。",
    "",
    renderFonts(npmPackages),
    "",
    `## npm の依存（${npmPackages.length} 件）`,
    "",
    "`npm query .prod` が返す、配布物に載る依存。開発だけで使うものは含まない。",
    "`os` / `cpu` / `libc` で入るかが変わるパッケージ（ネイティブの prebuilt）も含まない ——",
    "入る1つが生成した機械で変わるうえ、配布物に載る npm のコードは `dist` に取り込まれた",
    "JS / CSS / 書体だけで、prebuilt はビルドする機械で走るだけだから。",
    "",
    renderTable(npmPackages),
    "",
    `## Rust の依存（${cargoPackages.length} 件）`,
    "",
    "`cargo metadata` の解決結果のうち、dev-dependencies を除いたもの。",
    `配っている ${SHIPPED_TARGETS.length} ターゲット分の和なので、1つの OS のバイナリには載らないものも含む。`,
    "",
    renderTable(cargoPackages),
    "",
    renderBundledNotices(npmPackages),
    "## ライセンス本文",
    "",
    "`OR` で複数から選べる依存は、次の優先順で1つを選び、選んだものの本文だけを載せている:",
    `${LICENSE_PREFERENCE.join(" > ")}。`,
    "`AND` や括弧を含む式は解釈せず、出てくる識別子の本文を全部載せている。",
    "本文が言う「上記の著作権表示」は、上の表の「著作権表示」欄を指す。",
    "",
    renderLicenseTexts(sortedIds),
  ].join("\n")}\n`;
}

function renderMismatch(actual, expected) {
  const actualLines = actual.split("\n");
  const expectedLines = expected.split("\n");
  const lines = [`行数: 現物 ${actualLines.length} / 生成物 ${expectedLines.length}`];

  const limit = Math.max(actualLines.length, expectedLines.length);
  let shown = 0;
  for (let i = 0; i < limit && shown < MISMATCH_LINES; i += 1) {
    if (actualLines[i] === expectedLines[i]) continue;
    lines.push(
      `${i + 1} 行目:`,
      `  現物  : ${actualLines[i] ?? "（無し）"}`,
      `  生成物: ${expectedLines[i] ?? "（無し）"}`,
    );
    shown += 1;
  }
  if (shown === MISMATCH_LINES) lines.push("（食い違う行はまだある。ここまで）");
  return lines.join("\n");
}

const MISMATCH_LINES = 5;

const check = process.argv.includes("--check");
const generated = render(collectNpmPackages(), collectCargoPackages());

if (!check) {
  writeFileSync(noticesPath, generated);
  process.stdout.write(`THIRD-PARTY-NOTICES.md を書き出した\n`);
} else if (!existsSync(noticesPath)) {
  process.stderr.write(
    "THIRD-PARTY-NOTICES.md が無い。\n" +
      "`node scripts/generate-third-party-notices.mjs` を走らせてコミットすること。\n",
  );
  process.exit(1);
} else {
  const actual = readFileSync(noticesPath, "utf8");
  if (actual === generated) {
    process.stdout.write("THIRD-PARTY-NOTICES.md は依存と一致している\n");
  } else {
    process.stderr.write(
      "THIRD-PARTY-NOTICES.md が依存と一致しない。\n" +
        "`node scripts/generate-third-party-notices.mjs` を走らせて差分をコミットすること。\n\n" +
        `${renderMismatch(actual, generated)}\n`,
    );
    process.exit(1);
  }
}
