// sauron's answers, written in Markdown, as HTML for the desktop's panel:
// paragraphs, headings, lists, quotes, code (fenced and inline), tables,
// bold, italics, links (http and https only), rules. What the model wrote is
// escaped first: nothing of it becomes markup but these. Pure, tested with
// `node --test`.

/** `s` safe in HTML text and attributes. */
export function escape(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** One line's marks: code, links, bold, italics, on text escaped already. */
function inline(text) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(`<code>${code}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = s
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '$1<a href="$2">$2</a>')
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`)
    .replace(/(^|[^*\w])\*(?!\s)(.+?)(?<!\s)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_(?!\s)(.+?)(?<!\s)_(?![_\w])/g, "$1<em>$2</em>")
    .replace(/~~(.+?)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

/** A table's row: its cells, trimmed, without the outer pipes. */
function cells(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

const RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/** How each column of a table lines up, from its rule: left, center or right. */
function aligns(rule) {
  return cells(rule).map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left"));
}

/** `md` as HTML. */
export function markdown(md) {
  const lines = escape(md).replaceAll("\r\n", "\n").split("\n");
  const out = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flush();
      const code = [];
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre><code${fence[1] ? ` class="language-${fence[1]}"` : ""}>${code.join("\n")}</code></pre>`);
      continue;
    }
    if (/^\s*$/.test(line)) {
      flush();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      out.push("<hr>");
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && RULE.test(lines[i + 1])) {
      flush();
      const head = cells(line);
      const align = aligns(lines[i + 1]);
      const cls = (c) => (align[c] && align[c] !== "left" ? ` class="${align[c]}"` : "");
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes("|") && !/^\s*$/.test(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      const th = head.map((h, c) => `<th${cls(c)}>${inline(h)}</th>`).join("");
      const tb = rows.map((r) => `<tr>${head.map((_, c) => `<td${cls(c)}>${inline(r[c] ?? "")}</td>`).join("")}</tr>`).join("");
      out.push(`<table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table>`);
      continue;
    }
    const item = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (item) {
      flush();
      const ordered = Boolean(item[2]);
      const items = [];
      for (; i < lines.length; i++) {
        const m = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(lines[i]);
        if (m && Boolean(m[2]) === ordered) items.push(inline(m[3]));
        else if (items.length && /^\s{2,}\S/.test(lines[i])) items[items.length - 1] += `<br>${inline(lines[i].trim())}`;
        else break;
      }
      i--;
      const tag = ordered ? "ol" : "ul";
      const start = ordered && item[2] !== "1" ? ` start="${Number(item[2])}"` : "";
      out.push(`<${tag}${start}>${items.map((x) => `<li>${x}</li>`).join("")}</${tag}>`);
      continue;
    }
    const quote = /^\s*&gt;\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      const quoted = [];
      for (; i < lines.length; i++) {
        const q = /^\s*&gt;\s?(.*)$/.exec(lines[i]);
        if (!q) break;
        quoted.push(inline(q[1]));
      }
      i--;
      out.push(`<blockquote>${quoted.join("<br>")}</blockquote>`);
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return out.join("");
}
