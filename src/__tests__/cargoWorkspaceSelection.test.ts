import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, workflowFiles } from "@/__tests__/walk";

const PACKAGE_JSON = join(REPO_ROOT, "package.json");
const CARGO_TOML = join(REPO_ROOT, "src-tauri", "Cargo.toml");
const CRATES = join(REPO_ROOT, "src-tauri", "crates");

const CARGO_CALL = /\bcargo\s+(?:test|clippy)\b/;
const SELECTS_WORKSPACE = /\s--workspace\b/;
const NAMES_TESTS = /\s--lib\s+[A-Za-z_]\w*/;
const NAMES_PACKAGE = /\s(?:-p|--package)\s+[A-Za-z_][\w-]*/;

type Call = { where: string; text: string };

function packageCalls(): Call[] {
  const scripts = JSON.parse(readFileSync(PACKAGE_JSON, "utf8")).scripts as Record<string, string>;
  return Object.entries(scripts).flatMap(([name, body]) =>
    body
      .split(/&&|;/)
      .map((part) => part.trim())
      .filter((part) => CARGO_CALL.test(part))
      .map((text) => ({ where: `package.json の ${name}`, text })),
  );
}

function workflowCalls(): Call[] {
  return workflowFiles().flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line: line.trim(), index }))
      .filter(({ line }) => !line.startsWith("#") && CARGO_CALL.test(line))
      .map(({ line, index }) => ({
        where: `${relative(REPO_ROOT, file)}:${index + 1}`,
        text: line,
      })),
  );
}

function workspaceMembers(): string[] {
  const toml = readFileSync(CARGO_TOML, "utf8");
  const section = /^\[workspace\]\n([\s\S]*?)(?=^\[)/m.exec(toml);
  expect(section, "src-tauri/Cargo.toml に [workspace] の節が無い").not.toBeNull();
  const members = /^members\s*=\s*\[([^\]]*)\]/m.exec(section![1]);
  expect(members, "[workspace] に members が無い").not.toBeNull();
  return [...members![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

function matchesMember(path: string, member: string): boolean {
  if (member.endsWith("/*")) {
    const parent = member.slice(0, -2);
    return path.startsWith(`${parent}/`) && !path.slice(parent.length + 1).includes("/");
  }
  return path === member;
}

describe("crate のテストが実行から漏れない", () => {
  it("cargo test と cargo clippy の呼び出しは --workspace を持つか、テストか crate を名指しする", () => {
    const fromPackage = packageCalls();
    const fromWorkflows = workflowCalls();

    expect(
      fromPackage.length,
      "package.json に cargo の呼び出しが見つからない",
    ).toBeGreaterThanOrEqual(2);
    expect(
      fromWorkflows.length,
      "ワークフローに cargo の呼び出しが見つからない",
    ).toBeGreaterThanOrEqual(2);

    const leaking = [...fromPackage, ...fromWorkflows]
      .filter(
        ({ text }) =>
          !SELECTS_WORKSPACE.test(text) && !NAMES_TESTS.test(text) && !NAMES_PACKAGE.test(text),
      )
      .map(({ where, text }) => `${where}: ${text}`);

    expect(leaking, "--workspace が無いと app のテストしか選ばない").toEqual([]);
  });

  it("crates/ の下の crate は全部 workspace の members に当たる", () => {
    expect(
      existsSync(CRATES),
      "src-tauri/crates が無い。動かしたなら、この検査の指す先も直すこと",
    ).toBe(true);
    const members = workspaceMembers();
    const crates = readdirSync(CRATES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(CRATES, entry.name, "Cargo.toml")))
      .map((entry) => `crates/${entry.name}`);

    expect(crates.length, "crates/ の下に crate が見つからない").toBeGreaterThan(0);
    const outside = crates.filter((path) => !members.some((member) => matchesMember(path, member)));
    expect(
      outside,
      "members に当たらない crate は、誰も読んでいないと --workspace でも選ばれない",
    ).toEqual([]);
  });
});
