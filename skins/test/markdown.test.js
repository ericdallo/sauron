import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { escape, markdown } from "../desktop/markdown.js";

describe("markdown", () => {
  it("escapes what was written: nothing of it becomes markup", () => {
    assert.equal(markdown('<img src=x onerror="alert(1)">'), "<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>");
    assert.equal(escape(`a&'"`), "a&amp;&#39;&quot;");
  });

  it("makes paragraphs, line breaks and headings", () => {
    assert.equal(markdown("one\ntwo\n\nthree"), "<p>one<br>two</p><p>three</p>");
    assert.equal(markdown("## Memory ##"), "<h2>Memory</h2>");
  });

  it("marks bold, italics, code and links, but not inside code", () => {
    assert.equal(
      markdown("**Chrome** uses _most_ of it: `top -o %MEM` or *ps*"),
      "<p><strong>Chrome</strong> uses <em>most</em> of it: <code>top -o %MEM</code> or <em>ps</em></p>",
    );
    assert.equal(markdown("`**x**`"), "<p><code>**x**</code></p>");
    assert.equal(
      markdown("see [the docs](https://example.com/a?b=1) or https://x.dev/y."),
      '<p>see <a href="https://example.com/a?b=1" title="https://example.com/a?b=1">the docs</a> or <a href="https://x.dev/y" title="https://x.dev/y">https://x.dev/y</a>.</p>',
    );
    assert.equal(markdown("[no](javascript:alert(1))"), "<p>[no](javascript:alert(1))</p>");
    assert.equal(markdown("snake_case_name and 2*3*4"), "<p>snake_case_name and 2*3*4</p>");
  });

  it("leaves links as they are: no marks inside, parentheses balanced, where they go on hover", () => {
    const init = "https://docs.python.org/3/reference/datamodel.html#object.__init__";
    assert.equal(markdown(`See ${init} now`), `<p>See <a href="${init}" title="${init}">${init}</a> now</p>`);
    const wiki = "https://en.wikipedia.org/wiki/Foo_(bar)";
    assert.equal(markdown(`[wiki](${wiki}) end`), `<p><a href="${wiki}" title="${wiki}">wiki</a> end</p>`);
    assert.equal(markdown(`(see ${wiki})`), `<p>(see <a href="${wiki}" title="${wiki}">${wiki}</a>)</p>`);
    assert.equal(
      markdown("(see https://example.com/a_b_c), **then** [`ls` *now*](https://x.dev/*y*)"),
      '<p>(see <a href="https://example.com/a_b_c" title="https://example.com/a_b_c">https://example.com/a_b_c</a>), <strong>then</strong> <a href="https://x.dev/*y*" title="https://x.dev/*y*"><code>ls</code> <em>now</em></a></p>',
    );
  });

  it("makes lists, ordered or not, and quotes", () => {
    assert.equal(markdown("- a\n- b\n  more\n\n1. x\n2. y"), "<ul><li>a</li><li>b<br>more</li></ul><ol><li>x</li><li>y</li></ol>");
    assert.equal(markdown("3. c\n4. d"), '<ol start="3"><li>c</li><li>d</li></ol>');
    assert.equal(markdown("> careful\n> now"), "<blockquote>careful<br>now</blockquote>");
  });

  it("keeps fenced code as it is", () => {
    assert.equal(markdown("```sh\nfree -h\n  ls *.txt\n```"), '<pre><code class="language-sh">free -h\n  ls *.txt</code></pre>');
    assert.equal(
      markdown('```python title="x.py"\nprint(1)\n```\nafter'),
      '<pre><code class="language-python">print(1)</code></pre><p>after</p>',
      "whatever its info string says after the language",
    );
  });

  it("makes tables, lined up as their rule says", () => {
    const md = "| App | Memory |\n|:----|-------:|\n| Chrome | 4.0 GB |\n| Ferdium | 3.5 GB |";
    assert.equal(
      markdown(md),
      '<table><thead><tr><th>App</th><th class="right">Memory</th></tr></thead><tbody><tr><td>Chrome</td><td class="right">4.0 GB</td></tr><tr><td>Ferdium</td><td class="right">3.5 GB</td></tr></tbody></table>',
    );
  });

  it("makes rules", () => {
    assert.equal(markdown("a\n\n---\n\nb"), "<p>a</p><hr><p>b</p>");
  });
});
