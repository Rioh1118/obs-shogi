import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config } from './tokens.mjs';

export const SKILL_PATH = path.join(ROOT, 'SKILL.md');

export function expectedFrontmatter() {
  const description = config.skillDescriptionTemplate.replaceAll('{brandName}', config.brandName);
  return `---\nname: ${config.skillName}\ndescription: ${description}\n---\n`;
}

export function splitFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  return m ? { fm: m[0], body: text.slice(m[0].length) } : { fm: '', body: text };
}

/**
 * `SKILL.md` の frontmatter を、`lumen.config.json` から作成する。
 *
 * `write` が真の場合は、ファイルを書き換える。偽の場合は、書き換えないで、一致しているかどうかを返す。
 */
export function syncSkillMeta({ write }) {
  const text = fs.readFileSync(SKILL_PATH, 'utf8');
  const { fm, body } = splitFrontmatter(text);
  const want = expectedFrontmatter();
  if (fm === want) return true;
  if (write) {
    fs.writeFileSync(SKILL_PATH, want + body.replace(/^\n*/, '\n'));
    return true;
  }
  return false;
}
