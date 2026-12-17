import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

// The skins' pages are served with a Content-Security-Policy allowing
// styles only from their own files (brain/src/sauron/skin.clj): a style
// attribute, or a <style>, in what they ship or write is ignored there.
// Styles set through the CSSOM (el.style) are fine.
const dirs = ["shared", "station", "desktop"];
const files = dirs.flatMap((dir) =>
  readdirSync(new URL(`../${dir}/`, import.meta.url))
    .filter((name) => /\.(js|html)$/.test(name))
    .map((name) => `${dir}/${name}`),
);

describe("the skins under their policy", () => {
  it("put no style attribute, nor style element, in their markup", () => {
    assert.ok(files.length > 10);
    for (const file of files) {
      const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(text, /\sstyle\s*=\s*["'`$]/, `${file} has a style attribute`);
      assert.doesNotMatch(text, /<style[\s>]/, `${file} has a style element`);
    }
  });
});
