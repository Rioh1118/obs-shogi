import { readFileSync } from "node:fs";

/**
 * `file` の `pub enum <name>` の列挙子の名前を、宣言の順に返す。値を保持する列挙子を含む。
 *
 * 宣言がない場合は、例外を発生させる。
 */
export function rustEnumVariants(file: string, name: string): string[] {
  const source = readFileSync(file, "utf8");
  const start = source.indexOf(`pub enum ${name} {`);
  if (start < 0) throw new Error(`${file} に ${name} の宣言が無い`);
  const body = source.slice(start);
  const end = body.indexOf("\n}");
  if (end < 0) throw new Error(`${name} の宣言が閉じていない`);
  return body
    .slice(0, end)
    .split("\n")
    .map((line) => line.trim())
    .map((line) => /^([A-Z]\w*)(?: \{|,|\()/.exec(line)?.[1])
    .filter((variant): variant is string => variant !== undefined);
}

/**
 * `file` の `pub struct <name>` の `pub` のフィールドの名前を、宣言の順に返す。
 *
 * `r#` で開始する識別子のフィールドは含まない。構造体の宣言がない場合は、例外を発生させる。
 */
export function rustStructFields(file: string, name: string): string[] {
  const source = readFileSync(file, "utf8");
  const start = source.indexOf(`pub struct ${name} {`);
  if (start < 0) throw new Error(`${file} に ${name} の宣言が無い`);
  const body = source.slice(start);
  const end = body.indexOf("\n}");
  return [...body.slice(0, end).matchAll(/^\s*pub (\w+):/gm)].map((m) => m[1]);
}

/** 列挙子の名前を、serde の `rename_all = "camelCase"` が出力する名前に変換する */
export function camelWire(variant: string): string {
  return variant.charAt(0).toLowerCase() + variant.slice(1);
}

/** snake_case のフィールドの名前を、serde の `rename_all = "camelCase"` が出力する名前に変換する */
export function camelField(field: string): string {
  return field.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

/**
 * `rustStructFields` のフィールドを、serde が JSON に出力する名前で返す。
 *
 * 構造体に `rename_all = "camelCase"` がある場合だけ変換する。フィールドごとの `rename` は反映しない。
 * 構造体の宣言がない場合は、例外を発生させる。
 */
export function rustStructWireFields(file: string, name: string): string[] {
  const source = readFileSync(file, "utf8");
  const start = source.indexOf(`pub struct ${name} {`);
  if (start < 0) throw new Error(`${file} に ${name} の宣言が無い`);
  const head = source.slice(0, start);
  const itemStart = Math.max(head.lastIndexOf("\n}\n"), head.lastIndexOf("\n\n"));
  const attributes = head
    .slice(itemStart)
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
  const camel = attributes.includes('rename_all = "camelCase"');
  return rustStructFields(file, name).map((field) => (camel ? camelField(field) : field));
}
