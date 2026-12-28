import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO_ROOT } from "@/__tests__/walk";

const NOTICES = join(REPO_ROOT, "THIRD-PARTY-NOTICES.md");
const LOCKFILE = join(REPO_ROOT, "package-lock.json");

const ROW = /^\| (\S+) \| (\d\S*) \| /gm;

function listedPackages(): string[] {
  return [...readFileSync(NOTICES, "utf8").matchAll(ROW)].map((m) => `${m[1]}@${m[2]}`);
}

function hostDependentPackages(): Set<string> {
  const lock = JSON.parse(readFileSync(LOCKFILE, "utf8")) as {
    packages?: Record<string, { version?: string; os?: string[]; cpu?: string[]; libc?: string[] }>;
  };

  const keys = new Set<string>();
  for (const [location, entry] of Object.entries(lock.packages ?? {})) {
    if (!entry.os && !entry.cpu && !entry.libc) continue;
    const name = location.slice(location.lastIndexOf("node_modules/") + "node_modules/".length);
    keys.add(`${name}@${entry.version}`);
  }
  return keys;
}

describe("THIRD-PARTY-NOTICES.md はどの機械でも同じに生成できる", () => {
  test("表からパッケージを読めている", () => {
    expect(listedPackages().length).toBeGreaterThan(50);
  });

  test("条件付きのパッケージが lockfile に在る", () => {
    expect(hostDependentPackages().size).toBeGreaterThan(0);
  });

  test("機械で入るかが変わるパッケージが載っていない", () => {
    const hostDependent = hostDependentPackages();
    const listed = listedPackages().filter((pkg) => hostDependent.has(pkg));

    expect(
      listed,
      "生成した機械にしか入らないパッケージが載っている。生成器が落とすはずの行",
    ).toEqual([]);
  });
});
