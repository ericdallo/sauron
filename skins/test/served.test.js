import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// What sauron serves of the skins is only what their package copies for the
// pages (body/packages/sauron-skins.nix): a module a page imports and the
// package leaves out isn't there, and the whole page fails to load. Checked
// here in the source tree, and by the package in what it installed
// (SERVED, its share/sauron-skins), where the styles' fonts are too.
const root = process.env.SERVED ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const PAGES = ["station/index.html", "desktop/index.html"];

/** The files `file` (a page, a script or, served, a style) loads, from the root. */
function loads(file) {
  const text = readFileSync(join(root, file), "utf8");
  const refs = file.endsWith(".html")
    ? [...text.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)].map((m) => m[1])
    : file.endsWith(".js")
      ? [...text.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s*"([^"]+)"|^\s*import\s*"([^"]+)"/gm)].map((m) => m[1] ?? m[2])
      : process.env.SERVED
        ? [...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1])
        : [];
  return refs.filter((ref) => !/^[a-z]+:/i.test(ref)).map((ref) => normalize(join(dirname(file), ref.replace(/[?#].*$/, ""))));
}

/** Everything `page` loads, and what that loads in turn. */
function needs(page) {
  const seen = new Set();
  const todo = [page];
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (existsSync(join(root, file))) todo.push(...loads(file));
  }
  return [...seen];
}

describe("the skins' pages, as served", () => {
  for (const page of PAGES) {
    it(`have all ${page} loads`, () => {
      const files = needs(page);
      assert.ok(files.some((f) => f.endsWith(".js")) && files.some((f) => f.endsWith(".css")), files.join(" "));
      assert.deepEqual(
        files.filter((f) => !existsSync(join(root, f))),
        [],
        `missing in ${root}: add them to what the package serves`,
      );
    });
  }
});
