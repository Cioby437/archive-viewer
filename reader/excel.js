/* Draws Excel sheets (.xlsx) with their colours, number formats, merged cells, pictures and bar charts. Uses the values saved in the file. */
import JSZip from "./jszip.js";

const all = (node, name) => node ? [...node.getElementsByTagNameNS("*", name)] : [];
const one = (node, name) => node ? node.getElementsByTagNameNS("*", name)[0] : undefined;
const kids = (node, name) => node ? [...node.children].filter(c => !name || c.localName === name) : [];
const kid = (node, name) => kids(node, name)[0];
const num = (node, name, or = 0) => { const v = node?.getAttribute(name); return v === null || v === undefined || v === "" ? or : +v; };
const yes = (node, name) => { const n = kid(node, name); return !!n && !["0", "false", "none"].includes(n.getAttribute("val")); };
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };

const letters = c => { let s = ""; for (; c; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };
const column = s => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const cellAt = ref => { const [, c, r] = /^\$?([A-Z]+)\$?(\d+)$/.exec(ref); return [+r, column(c)]; };
const area = ref => { const [a, b = a] = ref.split(":"); const [r1, c1] = cellAt(a), [r2, c2] = cellAt(b); return { r1, c1, r2, c2 }; };

/* Colours */
const INDEXED = "000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333".split(" ");
function tinted(hex, tint) {
  if (!tint) return `#${hex}`;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let l = (max + min) / 2, h = 0;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (d) h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  return `hsl(${h.toFixed(1)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%)`;
}

/* Number formats */
const BUILTIN = { 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 14: "LOCALDATE", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "LOCALDATE h:mm", 37: "#,##0;(#,##0)", 38: "#,##0;(#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;(#,##0.00)", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss", 49: "@" };
const MONTHS = "January February March April May June July August September October November December".split(" ");
const DAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
const pad = (n, w = 2) => String(n).padStart(w, "0");
const toDate = serial => new Date(Math.round((serial - 25569) * 86400) * 1000);
const toSerial = date => date / 864e5 + 25569;
const general = n => Number.isInteger(n) && Math.abs(n) < 1e15 ? String(n) : String(+n.toPrecision(10));

function dated(n, code) {
  const d = toDate(n), half = /AM\/PM|A\/P/i.test(code), parts = code.match(/LOCALDATE|\[h+\]|AM\/PM|A\/P|y+|m+|d+|h+|s+(?:\.0+)?|"[^"]*"|\\.|\[[^\]]*\]|./gi) || [];
  const nearTime = i => {
    const before = parts.slice(0, i).reverse().find(p => /^[ymdhs\[]/i.test(p)), after = parts.slice(i + 1).find(p => /^[ymdhs]/i.test(p));
    return /^\[?h/i.test(before || "") || /^s/i.test(after || "");
  };
  return parts.map((p, i) => {
    const t = p.toLowerCase(), y = d.getUTCFullYear(), m = d.getUTCMonth(), h = d.getUTCHours();
    if (p === "LOCALDATE") return d.toLocaleDateString(undefined, { timeZone: "UTC" });
    if (/^\[h+\]$/.test(t)) return Math.floor(n * 24 + 1e-9);
    if (/^(am\/pm|a\/p)$/.test(t)) return h < 12 ? "AM" : "PM";
    if (t[0] === "y") return t.length > 2 ? y : pad(y % 100);
    if (t[0] === "m") return nearTime(i) && t.length < 3 ? (t.length > 1 ? pad(d.getUTCMinutes()) : d.getUTCMinutes())
      : [m + 1, pad(m + 1), MONTHS[m].slice(0, 3), MONTHS[m], MONTHS[m][0]][Math.min(t.length, 5) - 1];
    if (t[0] === "d") return [d.getUTCDate(), pad(d.getUTCDate()), DAYS[d.getUTCDay()].slice(0, 3), DAYS[d.getUTCDay()]][Math.min(t.length, 4) - 1];
    if (t[0] === "h") { const v = half ? h % 12 || 12 : h; return t.length > 1 ? pad(v) : v; }
    if (t[0] === "s") return t.length > 1 ? pad(d.getUTCSeconds()) : d.getUTCSeconds();
    if (p[0] === '"') return p.slice(1, -1);
    if (p[0] === "\\") return p[1];
    return p[0] === "[" || p === "_" || p === "*" || p === "@" || p === ";" ? "" : p;
  }).join("");
}
function formatted(n, code) {
  if (!code || /^general$/i.test(code)) return general(n);
  const sections = code.match(/(?:"[^"]*"|\\.|[^;"\\])+/g) || [code];
  let part = sections[n < 0 && sections[1] ? 1 : n === 0 && sections[2] ? 2 : 0];
  const signed = n < 0 && !sections[1];
  if (part === "@" || /^(\[[^\]]*\])*general$/i.test(part)) return general(n);
  const bare = part.replace(/"[^"]*"|\\.|_.|\*.|\[(?!h+\])[^\]]*\]/gi, "");
  if (/[ymdhs]/i.test(bare) && !/[#?]/.test(bare)) return dated(n, part);
  part = part.replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\[[^\]]*\]/g, "").replace(/_./g, " ").replace(/\*./g, "");
  const literals = [];
  part = part.replace(/"([^"]*)"|\\(.)/g, (_, a, b) => { literals.push(a ?? b); return `\u0001${literals.length - 1}\u0002`; });
  const restore = s => s.replace(/\u0001(\d+)\u0002/g, (_, i) => literals[i]);
  const slot = /[#0?][#0?,]*(?:\.[#0?]*)?(?:E[+-]0+)?(?:\s?[#?]+\/[#?\d]+)?/i;
  const held = part.replace(/\u0001\d+\u0002/g, s => "\u0003".repeat(s.length)), match = slot.exec(held);
  if (!match) return restore(part).trim();
  const pattern = match[0];
  let v = Math.abs(n) * (/%/.test(held) ? 100 : 1), text;
  if (/E/i.test(pattern)) text = v.toExponential((pattern.split(".")[1] || "").replace(/E.*/i, "").length).replace(/e([+-])(\d)$/, "E$10$2").toUpperCase();
  else {
    const [whole, rest = ""] = pattern.split("."), least = (rest.match(/0/g) || []).length;
    text = v.toFixed(Math.min(20, rest.length));
    for (let i = rest.length; i > least && /0$/.test(text); i--) text = text.slice(0, -1);
    let [a, b] = text.replace(/\.$/, "").split(".");
    a = a.padStart((whole.match(/0/g) || []).length, "0");
    if (whole.includes(",")) a = a.replace(/\B(?=(\d{3})+$)/g, ",");
    if (!/0/.test(whole) && a === "0" && /[1-9]/.test(b || "")) a = "";
    text = b ? `${a}.${b}` : a;
  }
  return (signed && /[1-9]/.test(text) ? "-" : "") + restore(part.slice(0, match.index) + text + part.slice(match.index + pattern.length)).trim();
}

/* The few formulas that colour rules use, such as AND($C10="On Track",I$7>=$F10). Throws on anything else. */
function formula(text) {
  const tokens = text.match(/"(?:[^"]|"")*"|<=|>=|<>|[-+*/&=<>(),:%]|\$?[A-Z]{1,3}\$?\d+(?![A-Z(\d])|\d+(?:\.\d+)?|[A-Z][A-Z.]*(?=\()|TRUE|FALSE|\S/gi) || [];
  let at = 0;
  const take = t => { if (tokens[at] !== t) throw new Error(`formula: ${text}`); at++; };
  const value = x => x === "" || x === undefined || x === null ? 0 : typeof x === "boolean" ? +x : typeof x === "number" ? x : Number.isNaN(+x) ? (() => { throw new Error("value"); })() : +x;
  const same = x => typeof x === "string" ? x.toLowerCase() : x;
  const FN = {
    AND: a => a.every(x => value(x)), OR: a => a.some(x => value(x)), NOT: a => !value(a[0]), IF: a => value(a[0]) ? a[1] : a[2] ?? false,
    LEN: a => String(a[0] ?? "").length, TRIM: a => String(a[0] ?? "").trim(), MOD: a => ((value(a[0]) % value(a[1])) + value(a[1])) % value(a[1]),
    TODAY: () => { const d = new Date(); return toSerial(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); }, ISBLANK: a => a[0] === undefined || a[0] === "",
    EOMONTH: a => { const d = toDate(value(a[0])); return toSerial(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + value(a[1]) + 1, 0)); },
    WEEKDAY: a => { const day = toDate(value(a[0])).getUTCDay(); return value(a[1] ?? 1) === 2 ? day || 7 : day + 1; },
  };
  function atom() {
    const t = tokens[at++];
    if (t === undefined) throw new Error("formula");
    if (t === "(") { const x = compare(); take(")"); return x; }
    if (t === "-") { const x = atom(); return e => -value(x(e)); }
    if (t === "+") return atom();
    if (t[0] === '"') { const s = t.slice(1, -1).replace(/""/g, '"'); return () => s; }
    if (/^\d/.test(t)) return () => +t;
    if (/^(true|false)$/i.test(t)) return () => /^t/i.test(t);
    const ref = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/i.exec(t);
    if (ref) { const c = column(ref[2].toUpperCase()), r = +ref[4]; return e => e.get(ref[3] ? r : r + e.dr, ref[1] ? c : c + e.dc); }
    const name = t.toUpperCase();
    take("(");
    const args = [];
    if (tokens[at] !== ")") do args.push(compare()); while (tokens[at] === "," && ++at);
    take(")");
    if (name === "ROW" && !args.length) return e => e.r;
    if (name === "COLUMN" && !args.length) return e => e.c;
    if (!FN[name]) throw new Error(`formula: ${name}`);
    return name === "IF" ? e => value(args[0](e)) ? args[1](e) : args[2] ? args[2](e) : false : e => FN[name](args.map(a => a(e)));
  }
  const level = (next, ops) => () => { let a = next(); while (ops[tokens[at]]) { const f = ops[tokens[at++]], x = a, b = next(); a = e => f(x(e), b(e)); } return a; };
  const product = level(atom, { "*": (a, b) => value(a) * value(b), "/": (a, b) => value(a) / value(b) });
  const sum = level(product, { "+": (a, b) => value(a) + value(b), "-": (a, b) => value(a) - value(b) });
  const joined = level(sum, { "&": (a, b) => `${a ?? ""}${b ?? ""}` });
  const rankOf = x => typeof x === "boolean" ? 2 : typeof x === "string" ? 1 : 0;
  const order = (a, b) => {
    if (a === undefined) a = typeof b === "string" ? "" : 0;
    if (b === undefined) b = typeof a === "string" ? "" : 0;
    if (rankOf(a) !== rankOf(b)) return rankOf(a) - rankOf(b);
    return same(a) < same(b) ? -1 : same(a) > same(b) ? 1 : 0;
  };
  const compare = level(joined, { "=": (a, b) => order(a, b) === 0, "<>": (a, b) => order(a, b) !== 0, "<": (a, b) => order(a, b) < 0, ">": (a, b) => order(a, b) > 0, "<=": (a, b) => order(a, b) <= 0, ">=": (a, b) => order(a, b) >= 0 });
  const result = compare();
  if (at !== tokens.length) throw new Error(`formula: ${text}`);
  return e => !!value(result(e));
}

const LINES = { thin: "1px solid", hair: "1px dotted", dotted: "1px dotted", dashed: "1px dashed", dashDot: "1px dashed", dashDotDot: "1px dashed", medium: "2px solid", mediumDashed: "2px dashed", mediumDashDot: "2px dashed", mediumDashDotDot: "2px dashed", slantDashDot: "2px dashed", thick: "3px solid", double: "3px double" };
const SIDES = { left: "Left", right: "Right", top: "Top", bottom: "Bottom" };

export async function openWorkbook(data) {
  const zip = await JSZip.loadAsync(data);
  const read = async path => { const f = zip.file(path); return f ? new DOMParser().parseFromString(await f.async("string"), "text/xml") : null; };
  const links = async path => {
    const cut = path.lastIndexOf("/") + 1, dir = path.slice(0, cut), map = {};
    for (const r of all(await read(`${dir}_rels/${path.slice(cut)}.rels`), "Relationship")) {
      const target = r.getAttribute("Target"), external = r.getAttribute("TargetMode") === "External";
      map[r.getAttribute("Id")] = { type: r.getAttribute("Type").split("/").pop(), target: external ? target : decodeURIComponent(new URL(target, `http://x/${dir}`).pathname.slice(1)) };
    }
    return map;
  };
  const main = Object.values(await links("")).find(l => l.type === "officeDocument")?.target || "xl/workbook.xml";
  const book = await read(main), bookLinks = await links(main), part = type => Object.values(bookLinks).find(l => l.type === type)?.target;
  const [styles, theme, strings] = await Promise.all(["styles", "theme", "sharedStrings"].map(t => part(t) ? read(part(t)) : null));
  const shift = ["1", "true"].includes(one(book, "workbookPr")?.getAttribute("date1904")) ? 1462 : 0;

  const scheme = Object.fromEntries(kids(one(theme, "clrScheme")).map(c => [c.localName, (c.firstElementChild.getAttribute("lastClr") || c.firstElementChild.getAttribute("val")).slice(-6)]));
  const THEME = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
  const colour = node => {
    if (!node) return "";
    const tint = num(node, "tint");
    if (node.hasAttribute("rgb")) return tinted(node.getAttribute("rgb").slice(-6), tint);
    if (node.hasAttribute("theme")) return tinted(scheme[THEME[num(node, "theme")]] || "000000", tint);
    return node.hasAttribute("indexed") && INDEXED[num(node, "indexed")] ? tinted(INDEXED[num(node, "indexed")], tint) : "";
  };
  function fontOf(node) {
    if (!node) return {};
    const css = {}, name = (kid(node, "name") || kid(node, "rFont"))?.getAttribute("val"), size = num(kid(node, "sz"), "val");
    if (name) css.fontFamily = `"${name.replace(/["\\]/g, "")}", ${/calibri|aptos/i.test(name) ? "Carlito, " : ""}Arial, sans-serif`;
    if (size) css.fontSize = `${size}pt`;
    if (kid(node, "b")) css.fontWeight = yes(node, "b") ? "700" : "400";
    if (kid(node, "i")) css.fontStyle = yes(node, "i") ? "italic" : "normal";
    const u = kid(node, "u") && kid(node, "u").getAttribute("val") !== "none";
    const lines = [u && "underline", yes(node, "strike") && "line-through"].filter(Boolean).join(" ");
    if (lines) css.textDecoration = lines;
    const c = colour(kid(node, "color"));
    if (c) css.color = c;
    const script = kid(node, "vertAlign")?.getAttribute("val");
    if (script === "superscript" || script === "subscript") css.verticalAlign = script.slice(0, script.length - 6);
    return css;
  }
  function fillOf(node, rule) {
    const pattern = kid(node, "patternFill"), gradient = kid(node, "gradientFill");
    if (gradient) return { background: `linear-gradient(${num(gradient, "degree") + 90}deg, ${all(gradient, "stop").map(s => `${colour(kid(s, "color"))} ${num(s, "position") * 100}%`).join(", ")})` };
    const kind = pattern?.getAttribute("patternType");
    if (!pattern || kind === "none" || (!kind && !rule)) return {};
    // Colour rules keep their fill in bgColor, ordinary cells in fgColor.
    const c = rule ? colour(kid(pattern, "bgColor")) || colour(kid(pattern, "fgColor")) : colour(kid(pattern, "fgColor"));
    return c ? { background: c } : {};
  }
  const borderOf = node => Object.fromEntries(kids(node).map(side => {
    const name = { start: "left", end: "right" }[side.localName] || side.localName, line = LINES[side.getAttribute("style")];
    return SIDES[name] && line ? [name, `${line} ${colour(kid(side, "color")) || "#000"}`] : null;
  }).filter(Boolean));

  const list = name => kids(kid(styles?.documentElement, name));
  const fonts = list("fonts").map(fontOf), fills = list("fills").map(f => fillOf(f)), borders = list("borders").map(borderOf);
  const codes = { ...BUILTIN, ...Object.fromEntries(list("numFmts").map(f => [f.getAttribute("numFmtId"), f.getAttribute("formatCode")])) };
  const formats = list("cellXfs").map(x => {
    const a = kid(x, "alignment");
    return { font: fonts[num(x, "fontId")] || {}, fill: fills[num(x, "fillId")] || {}, border: borders[num(x, "borderId")] || {}, code: codes[num(x, "numFmtId")],
      across: a?.getAttribute("horizontal"), down: a?.getAttribute("vertical") || "bottom", wrap: ["1", "true"].includes(a?.getAttribute("wrapText")), indent: num(a, "indent"), turn: num(a, "textRotation") };
  });
  const rules = list("dxfs").map(d => ({ css: { ...fontOf(kid(d, "font")), ...fillOf(kid(d, "fill"), true) }, border: borderOf(kid(d, "border")) }));
  const tableStyles = new Map(all(styles, "tableStyle").map(t => [t.getAttribute("name"), Object.fromEntries(kids(t).map(e => [e.getAttribute("type"), rules[num(e, "dxfId", -1)]]))]));
  const plain = formats[0] || { font: {}, fill: {}, border: {}, down: "bottom" };

  const rich = node => {
    const runs = kids(node, "r");
    if (!runs.length) return { text: kids(node, "t").map(t => t.textContent).join("") };
    return { text: runs.map(r => kid(r, "t")?.textContent || "").join(""), runs: runs.map(r => ({ text: kid(r, "t")?.textContent || "", css: fontOf(kid(r, "rPr")) })) };
  };
  const shared = kids(strings?.documentElement, "si").map(rich);

  const listed = all(book, "sheet").filter(s => !["hidden", "veryHidden"].includes(s.getAttribute("state")));
  const relation = node => [...node.attributes].find(a => a.localName === "id" && a.name !== "id")?.value;
  const active = num(one(book, "workbookView"), "activeTab"), wanted = listed.indexOf(all(book, "sheet")[active]);

  /* Pictures, shapes and charts that float over the cells */
  const px = emu => emu / 9525;
  const paint = node => {
    const c = node?.firstElementChild;
    if (!c) return "";
    const base = c.localName === "srgbClr" ? c.getAttribute("val") : c.localName === "sysClr" ? c.getAttribute("lastClr") : scheme[{ bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" }[c.getAttribute("val")] || c.getAttribute("val")];
    if (!base) return "";
    const mod = num(kid(c, "lumMod"), "val", 1e5) / 1e5, off = num(kid(c, "lumOff"), "val") / 1e5;
    return mod === 1 && !off ? `#${base}` : `hsl(from #${base} h s calc(l * ${mod} + ${off * 100}))`;
  };
  async function picture(path) {
    const type = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", bmp: "image/bmp" }[path.split(".").pop().toLowerCase()];
    const file = type && zip.file(path);
    return file ? el("img", { src: `data:${type};base64,${await file.async("base64")}`, alt: "" }) : null;
  }
  function shape(node) {
    const box = el("div", { className: "shape" }), props = kid(node, "spPr"), style = kid(node, "style"), body = kid(node, "txBody");
    const fill = kid(props, "solidFill") ? paint(kid(props, "solidFill")) : kid(props, "noFill") ? "" : paint(kid(style, "fillRef"));
    if (fill) box.style.background = fill;
    const line = kid(props, "ln");
    if (kid(line, "solidFill")) box.style.border = `1px solid ${paint(kid(line, "solidFill"))}`;
    if (/ellipse/.test(kid(props, "prstGeom")?.getAttribute("prst") || "")) box.style.borderRadius = "50%";
    const colourOfText = paint(kid(style, "fontRef"));
    if (colourOfText) box.style.color = colourOfText;
    const anchor = kid(body, "bodyPr")?.getAttribute("anchor");
    box.style.justifyContent = { ctr: "center", b: "flex-end" }[anchor] || "flex-start";
    for (const p of kids(body, "p")) {
      const line = el("p"), align = kid(p, "pPr")?.getAttribute("algn");
      if (align) line.style.textAlign = { ctr: "center", r: "right" }[align] || "left";
      for (const r of kids(p, "r")) {
        const span = el("span", { textContent: kid(r, "t")?.textContent || "" }), look = kid(r, "rPr");
        span.style.fontSize = `${num(look, "sz", 1100) / 100}pt`;
        if (look?.getAttribute("b") === "1") span.style.fontWeight = "700";
        if (look?.getAttribute("i") === "1") span.style.fontStyle = "italic";
        const c = paint(kid(look, "solidFill"));
        if (c) span.style.color = c;
        line.append(span);
      }
      box.append(line.childNodes.length ? line : el("p", { textContent: "\u00a0" }));
    }
    return box;
  }
  function chart(doc, w, h) {
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), bars = one(doc, "barChart");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("role", "img");
    const draw = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text !== undefined) n.textContent = text; svg.append(n); return n; };
    const words = (x, y, text, more = {}) => draw("text", { x, y, "font-size": 11, fill: "#444", "font-family": "Calibri, Carlito, sans-serif", ...more }, text);
    draw("rect", { width: w, height: h, fill: "#fff", stroke: "#d0d7dc" });
    const heading = all(kid(one(doc, "chart"), "title"), "t").map(t => t.textContent).join("");
    words(w / 2, 22, heading, { "font-size": 15, "text-anchor": "middle" });
    svg.setAttribute("aria-label", `Chart: ${heading}`);
    if (!bars) { words(w / 2, h / 2, "This kind of chart isn't shown here. Download the file to see it.", { "text-anchor": "middle" }); return svg; }
    const points = node => { const out = []; for (const p of all(node, "pt")) out[num(p, "idx")] = kid(p, "v").textContent; return out; };
    const series = kids(bars, "ser").map((s, i) => ({ name: one(kid(s, "tx"), "v")?.textContent || "", labels: points(kid(s, "cat")), values: points(kid(s, "val")).map(Number), code: one(kid(s, "val"), "formatCode")?.textContent, fill: paint(kid(kid(s, "spPr"), "solidFill")) || `#${scheme[`accent${i % 6 + 1}`]}` }));
    const lying = kid(bars, "barDir")?.getAttribute("val") === "bar", grouping = kid(bars, "grouping")?.getAttribute("val"), stacked = /stacked/i.test(grouping || ""), whole = grouping === "percentStacked";
    const count = Math.max(...series.map(s => s.values.length)), labels = series[0].labels, totals = Array.from({ length: count }, (_, i) => series.reduce((t, s) => t + (s.values[i] || 0), 0));
    const scaling = all(doc, "valAx").map(a => kid(a, "scaling"))[0], low = num(kid(scaling, "min"), "val");
    const peak = whole ? 1 : num(kid(scaling, "max"), "val") || Math.max(...(stacked ? totals : series.flatMap(s => s.values))) * 1.05, unit = 10 ** Math.floor(Math.log10(peak - low || 1));
    const step = [.1, .2, .25, .5, 1, 2].map(s => s * unit).find(s => (peak - low) / s <= 6) || unit;
    const name = i => String(labels[i] ?? i + 1), legend = series.length > 1 ? 26 : 8;
    const left = lying ? Math.min(w * .42, Math.max(...labels.map(l => String(l ?? "").length)) * 5.6 + 14) : 44, top = 36, right = w - 18, bottom = h - legend - (lying ? 20 : 34);
    const along = v => (Math.min(v, peak) - low) / (peak - low), slot = (lying ? bottom - top : right - left) / count;
    for (let v = low; v <= peak + 1e-9; v += step) {
      const text = whole ? `${Math.round(v * 100)}%` : general(+v.toFixed(4));
      if (lying) { const x = left + along(v) * (right - left); draw("line", { x1: x, x2: x, y1: top, y2: bottom, stroke: "#e3e8eb" }); words(x, bottom + 14, text, { "text-anchor": "middle" }); }
      else { const y = bottom - along(v) * (bottom - top); draw("line", { x1: left, x2: right, y1: y, y2: y, stroke: "#e3e8eb" }); words(left - 5, y + 4, text, { "text-anchor": "end" }); }
    }
    for (let i = 0; i < count; i++) {
      const start = (lying ? top : left) + i * slot + slot * .15, room = slot * .7, fits = Math.max(3, Math.floor((lying ? left - 10 : slot) / 5.4));
      const label = name(i).length > fits ? `${name(i).slice(0, fits - 1)}…` : name(i);
      if (lying) words(left - 6, start + room / 2 + 4, label, { "text-anchor": "end" }); else words(start + room / 2, bottom + 15, label, { "text-anchor": "middle" });
      let run = 0;
      series.forEach((s, j) => {
        const raw = s.values[i] || 0, v = whole ? raw / (totals[i] || 1) : raw, from = stacked ? run : low, to = stacked ? run + v : v, thick = stacked ? room : room / series.length, side = stacked ? start : start + j * thick;
        run += v;
        const a = along(from), b = along(to);
        const bar = lying ? draw("rect", { x: left + a * (right - left), y: side, width: Math.max(0, (b - a) * (right - left)), height: thick, fill: s.fill }) : draw("rect", { x: side, y: bottom - b * (bottom - top), width: thick, height: Math.max(0, (b - a) * (bottom - top)), fill: s.fill });
        const tip = document.createElementNS(NS, "title");
        tip.textContent = `${name(i)}${s.name ? `, ${s.name}` : ""}: ${formatted(raw, s.code)}`;
        bar.append(tip);
      });
    }
    if (series.length > 1) {
      let x = left;
      for (const s of series) { draw("rect", { x, y: h - 18, width: 10, height: 10, fill: s.fill }); words(x + 14, h - 9, s.name); x += 24 + s.name.length * 6.5; }
    }
    return svg;
  }
  async function floating(path) {
    const doc = await read(path), rel = await links(path), out = [];
    const build = async (node, w, h) => {
      if (node.localName === "pic") return rel[one(node, "blip")?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "embed")] ? picture(rel[one(node, "blip").getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "embed")].target) : null;
      if (node.localName === "sp") return shape(node);
      if (node.localName === "graphicFrame") { const c = one(node, "chart"), target = c && rel[relation(c)]; return target ? chart(await read(target.target), Math.max(260, w), Math.max(160, h)) : null; }
      if (node.localName !== "grpSp") return null;
      const frame = one(kid(node, "grpSpPr"), "xfrm"), from = kid(frame, "chOff"), span = kid(frame, "chExt"), group = el("div");
      for (const child of kids(node)) {
        const place = kid(kid(child, "spPr") || kid(child, "grpSpPr"), "xfrm");
        if (!place || child.localName === "grpSpPr") continue;
        const off = kid(place, "off"), ext = kid(place, "ext"), inner = await build(child, px(num(ext, "cx")), px(num(ext, "cy")));
        if (!inner) continue;
        const holder = inner.tagName === "IMG" ? el("div", {}, inner) : inner;
        Object.assign(holder.style, { position: "absolute", overflow: "hidden", left: `${(num(off, "x") - num(from, "x")) / num(span, "cx", 1) * 100}%`, top: `${(num(off, "y") - num(from, "y")) / num(span, "cy", 1) * 100}%`, width: `${num(ext, "cx") / num(span, "cx", 1) * 100}%`, height: `${num(ext, "cy") / num(span, "cy", 1) * 100}%` });
        group.append(holder);
      }
      return group;
    };
    const point = n => ({ c: num({ getAttribute: () => kid(n, "col").textContent }, "") + 1, r: num({ getAttribute: () => kid(n, "row").textContent }, "") + 1, x: px(+kid(n, "colOff").textContent), y: px(+kid(n, "rowOff").textContent) });
    for (const anchor of kids(doc?.documentElement)) {
      const choice = kids(anchor).flatMap(n => n.localName === "AlternateContent" ? kids(kid(n, "Choice")) : [n]);
      const thing = choice.find(n => ["pic", "sp", "graphicFrame", "grpSp"].includes(n.localName));
      if (!thing || !kid(anchor, "from")) continue;
      const ext = kid(anchor, "ext"), size = ext ? { w: px(num(ext, "cx")), h: px(num(ext, "cy")) } : null;
      out.push({ from: point(kid(anchor, "from")), to: kid(anchor, "to") && point(kid(anchor, "to")), size, build: (w, h) => build(thing, w, h) });
    }
    return out;
  }

  async function sheet(index) {
    const path = bookLinks[relation(listed[index])].target, doc = await read(path), rel = await links(path), root = doc.documentElement;
    const cells = new Map(), rows = new Map(), key = (r, c) => r * 16384 + c;
    let lastRow = 1, lastCol = 1, r = 0;
    for (const row of all(kid(root, "sheetData"), "row")) {
      r = num(row, "r", r + 1);
      rows.set(r, { height: num(row, "ht"), hidden: row.getAttribute("hidden") === "1" });
      let c = 0;
      for (const node of kids(row, "c")) {
        c = node.hasAttribute("r") ? cellAt(node.getAttribute("r"))[1] : c + 1;
        const kind = node.getAttribute("t"), v = kid(node, "v")?.textContent, cell = { style: formats[num(node, "s")] || plain };
        if (kind === "s" && v !== undefined) Object.assign(cell, shared[+v]), cell.value = cell.text;
        else if (kind === "inlineStr") Object.assign(cell, rich(kid(node, "is"))), cell.value = cell.text;
        else if (kind === "str") cell.value = cell.text = v ?? "";
        else if (kind === "b") { cell.value = v === "1"; cell.text = cell.value ? "TRUE" : "FALSE"; }
        else if (kind === "e") cell.value = cell.text = v ?? "";
        else if (kind === "d" && v) { cell.value = toSerial(Date.parse(/Z|T.*[+-]/.test(v) ? v : `${v}${v.includes("T") ? "" : "T00:00:00"}Z`)); cell.text = formatted(cell.value, cell.style.code); }
        else if (v !== undefined) { cell.value = +v; const dates = /[ymdhs]/i.test((cell.style.code || "").replace(/"[^"]*"|\\.|\[[^\]]*\]|general/gi, "")); cell.text = formatted(cell.value + (dates ? shift : 0), cell.style.code); cell.number = true; }
        cells.set(key(r, c), cell);
        if (cell.text) { lastRow = Math.max(lastRow, r); lastCol = Math.max(lastCol, c); }
      }
    }
    const get = (r, c) => cells.get(key(r, c));
    const merges = all(kid(root, "mergeCells"), "mergeCell").map(m => area(m.getAttribute("ref")));
    for (const m of merges) if (get(m.r1, m.c1)?.text) { lastRow = Math.max(lastRow, m.r2); if (m.c2 < 500) lastCol = Math.max(lastCol, m.c2); }
    const drawing = kid(root, "drawing"), things = drawing && rel[relation(drawing)] ? await floating(rel[relation(drawing)].target) : [];
    for (const t of things) { lastCol = Math.max(lastCol, t.to?.c || t.from.c); lastRow = Math.max(lastRow, t.to?.r || t.from.r); }
    const covered = new Map();
    for (const m of merges) {
      m.r2 = Math.min(m.r2, lastRow); m.c2 = Math.min(m.c2, lastCol);
      for (let y = m.r1; y <= m.r2; y++) for (let x = m.c1; x <= m.c2; x++) covered.set(key(y, x), m);
    }

    const base = kid(root, "sheetFormatPr"), usual = num(base, "defaultColWidth") || num(base, "baseColWidth", 8) + .71, widths = [0];
    const pixels = chars => Math.max(0, Math.round(chars * 7 + (chars % 1 ? 0 : 5)));
    for (let c = 1; c <= lastCol; c++) widths[c] = pixels(usual);
    for (const c of all(kid(root, "cols"), "col")) for (let i = num(c, "min"); i <= Math.min(lastCol, num(c, "max")); i++) widths[i] = c.getAttribute("hidden") === "1" ? 0 : c.hasAttribute("width") ? pixels(num(c, "width")) : widths[i];

    /* Tables with a style of their own colour the cells underneath everything else */
    const tableLooks = new Map();
    for (const link of Object.values(rel).filter(l => l.type === "table")) {
      const table = (await read(link.target))?.documentElement, info = kid(table, "tableStyleInfo"), look = tableStyles.get(info?.getAttribute("name"));
      if (!look) continue;
      const a = area(table.getAttribute("ref")), head = num(table, "headerRowCount", 1), striped = info.getAttribute("showRowStripes") === "1";
      for (let y = a.r1; y <= Math.min(a.r2, lastRow); y++) for (let x = a.c1; x <= Math.min(a.c2, lastCol); x++) {
        const parts = [look.wholeTable, y < a.r1 + head ? look.headerRow : striped && look[(y - a.r1 - head) % 2 ? "secondRowStripe" : "firstRowStripe"]].filter(Boolean);
        tableLooks.set(key(y, x), Object.assign({}, ...parts.map(p => p.css)));
      }
    }

    /* Colour rules */
    const looks = new Map(), bars = new Map(), conditions = [];
    for (const block of kids(root, "conditionalFormatting")) {
      const areas = block.getAttribute("sqref").split(" ").map(area);
      for (const rule of kids(block, "cfRule")) conditions.push({ areas, rule, rank: num(rule, "priority") });
    }
    conditions.sort((a, b) => a.rank - b.rank);
    const OPS = { equal: "=", notEqual: "<>", greaterThan: ">", lessThan: "<", greaterThanOrEqual: ">=", lessThanOrEqual: "<=" };
    const halted = new Set();
    for (const { areas, rule } of conditions) {
      const kind = rule.getAttribute("type"), texts = kids(rule, "formula").map(f => f.textContent), look = rules[num(rule, "dxfId", -1)], { r1, c1 } = areas[0];
      let test;
      if (kind === "dataBar") {
        const [low, high] = all(rule, "cfvo"), fixed = n => n?.getAttribute("type") === "num" ? num(n, "val") : null, fill = colour(one(rule, "color"));
        const seen = areas.flatMap(a => { const v = []; for (let y = a.r1; y <= Math.min(a.r2, lastRow); y++) for (let x = a.c1; x <= Math.min(a.c2, lastCol); x++) if (get(y, x)?.number) v.push([key(y, x), get(y, x).value]); return v; });
        const min = fixed(low) ?? Math.min(0, ...seen.map(s => s[1])), max = fixed(high) ?? Math.max(...seen.map(s => s[1]));
        for (const [k, v] of seen) bars.set(k, `linear-gradient(90deg, ${fill} ${Math.max(0, Math.min(1, (v - min) / (max - min || 1))) * 100}%, transparent 0)`);
        continue;
      }
      if (!look) continue;
      try {
        const op = OPS[rule.getAttribute("operator")];
        if (texts[0] && kind !== "cellIs") test = formula(texts[0]);
        else if (kind === "cellIs" && op) test = formula(`${letters(c1)}${r1}${op}${texts[0]}`);
        else if (kind === "cellIs" && texts[1]) { const inside = formula(`AND(${letters(c1)}${r1}>=${texts[0]},${letters(c1)}${r1}<=${texts[1]})`); test = rule.getAttribute("operator") === "between" ? inside : e => !inside(e); }
      } catch { /* a rule this page can't work out leaves the cell as it is */ }
      if (!test) continue;
      for (const a of areas) for (let y = a.r1; y <= Math.min(a.r2, lastRow); y++) for (let x = a.c1; x <= Math.min(a.c2, lastCol); x++) {
        const k = key(y, x);
        if (halted.has(k)) continue;
        let hit = false;
        try { hit = test({ r: y, c: x, dr: y - r1, dc: x - c1, get: (r, c) => get(r, c)?.value }); } catch { /* same */ }
        if (!hit) continue;
        const before = looks.get(k);
        looks.set(k, { css: { ...look.css, ...before?.css }, border: { ...look.border, ...before?.border } });
        if (rule.getAttribute("stopIfTrue") === "1") halted.add(k);
      }
    }
    /* Rules that hide a number behind a symbol, such as the flags in a Gantt chart */
    const symbols = new Map();
    for (const block of all(kid(root, "extLst"), "conditionalFormatting")) for (const rule of kids(block, "cfRule")) {
      const set = kid(rule, "iconSet");
      if (!set || set.getAttribute("showValue") !== "0") continue;
      const steps = kids(set, "cfvo").map(v => v.getAttribute("type") === "num" ? +v.textContent : -Infinity), icons = kids(set, "cfIcon").map(i => i.getAttribute("iconSet"));
      for (const a of kid(block, "sqref").textContent.split(" ").map(area)) for (let y = a.r1; y <= Math.min(a.r2, lastRow); y++) for (let x = a.c1; x <= Math.min(a.c2, lastCol); x++) {
        const cell = get(y, x);
        if (!cell?.number) { if (cell) symbols.set(key(y, x), cell.text); continue; }
        const which = steps.findLastIndex(s => cell.value >= s);
        symbols.set(key(y, x), /Flag/.test(icons[which] || "") ? "⚑" : /Sign/.test(icons[which] || "") ? "◆" : "");
      }
    }

    const hyper = new Map();
    for (const h of all(kid(root, "hyperlinks"), "hyperlink")) { const to = rel[relation(h)]?.target; if (/^(https?|mailto):/i.test(to || "")) { const a = area(h.getAttribute("ref")); hyper.set(key(a.r1, a.c1), to); } }

    const body = el("tbody"), heads = el("tr", {}, el("th"));
    for (let c = 1; c <= lastCol; c++) heads.append(el("th", { textContent: widths[c] ? letters(c) : "" }));
    const usualHeight = num(base, "defaultRowHeight", 15);
    for (let r = 1; r <= lastRow; r++) {
      const info = rows.get(r), line = el("tr", {}, el("th", { textContent: r }));
      if (info?.hidden) line.hidden = true;
      line.style.height = `${(info?.height || usualHeight) * 4 / 3}px`;
      for (let c = 1; c <= lastCol; c++) {
        const k = key(r, c), merged = covered.get(k);
        if (merged && (merged.r1 !== r || merged.c1 !== c)) continue;
        const cell = get(r, c), td = el("td");
        if (merged) { td.colSpan = merged.c2 - merged.c1 + 1; td.rowSpan = merged.r2 - merged.r1 + 1; }
        line.append(td);
        const look = looks.get(k), s = cell?.style;
        Object.assign(td.style, tableLooks.get(k), s?.fill);
        // Each line between two cells is drawn once, by the cell above or to the left of it.
        const er = merged ? merged.r2 : r, ec = merged ? merged.c2 : c;
        const borderAt = (y, x, side) => looks.get(key(y, x))?.border[side] || get(y, x)?.style.border[side];
        const rightLine = borderAt(er, ec, "right") || borderAt(r, ec + 1, "left"), bottomLine = borderAt(er, ec, "bottom") || borderAt(er + 1, c, "top");
        if (rightLine) td.style.borderRight = rightLine; else if (td.style.background) td.style.borderRightColor = "transparent";
        if (bottomLine) td.style.borderBottom = bottomLine; else if (td.style.background) td.style.borderBottomColor = "transparent";
        if (r === 1 && borderAt(1, c, "top")) td.style.borderTop = borderAt(1, c, "top");
        if (c === 1 && borderAt(r, 1, "left")) td.style.borderLeft = borderAt(r, 1, "left");
        if (look) Object.assign(td.style, look.css);
        if (bars.has(k)) Object.assign(td.style, { backgroundImage: bars.get(k), backgroundRepeat: "no-repeat" });
        const text = symbols.has(k) ? symbols.get(k) : cell?.text;
        if (!text || (!merged && !widths[c])) continue;
        const inner = el("div", { className: "cell" });
        Object.assign(td.style, s.font, look?.css.color ? { color: look.css.color } : {}, look?.css.fontWeight ? { fontWeight: look.css.fontWeight } : {});
        td.style.verticalAlign = { top: "top", center: "middle", justify: "top" }[s.down] || "bottom";
        const across = { left: "left", center: "center", centerContinuous: "center", right: "right", justify: "left", fill: "left" }[s.across] || (cell.number ? "right" : typeof cell.value === "boolean" ? "center" : "left");
        inner.style.textAlign = across;
        if (s.indent) inner.style[across === "right" ? "paddingRight" : "paddingLeft"] = `${3 + s.indent * 9}px`;
        const href = hyper.get(k), into = href ? el("a", { href, target: "_blank", rel: "noopener noreferrer" }) : inner;
        if (href) inner.append(into);
        if (cell.runs && text === cell.text) for (const run of cell.runs) { const span = el("span", { textContent: run.text }); Object.assign(span.style, run.css); into.append(span); } else into.append(text);
        if (s.turn) inner.classList.add("turned"), s.turn <= 90 && inner.classList.add("up");
        else if (s.wrap || s.across === "justify" || text.includes("\n") && s.wrap) inner.classList.add("wrap");
        else if (!merged && !cell.number) {
          // Long text runs on over empty neighbours, as it does in Excel.
          let w = widths[c];
          const free = x => x >= 1 && x <= lastCol && !get(r, x)?.text && !covered.has(key(r, x));
          if (across === "left") { for (let x = c + 1; free(x); x++) w += widths[x]; inner.style.width = `${c === lastCol || !free(c + 1) ? Math.max(0, w - 1) : w}px`; }
          if (w > widths[c]) { inner.style.position = "relative"; inner.style.zIndex = 1; inner.style.pointerEvents = "none"; into !== inner && (into.style.pointerEvents = "auto"); }
        }
        // Columns too narrow to read keep the row height Excel saved instead of stretching it.
        if ((merged ? Infinity : widths[c]) < 40) inner.style.maxHeight = `${(info?.height || usualHeight) * 4 / 3}px`;
        td.dataset.at = letters(c) + r;
        td.dataset.full = cell.text;
        td.append(inner);
      }
      body.append(line);
    }
    const table = el("table", {}, el("colgroup", {}, ...[38, ...widths.slice(1)].map(w => { const c = el("col"); c.style.width = `${w}px`; return c; })), el("thead", {}, heads), body);
    const node = el("div", { id: "sheet" }, table);
    if (one(root, "sheetView")?.getAttribute("showGridLines") !== "0") node.className = "grid";

    /* Runs once the sheet is on screen, because pictures are placed by where the rows ended up */
    async function place() {
      const lefts = [0, 38];
      let low = 0;
      for (let c = 1; c <= lastCol + 1; c++) lefts[c + 1] = lefts[c] + (widths[c] || 0);
      const topOf = row => body.rows[Math.min(row, lastRow) - 1].offsetTop;
      for (const t of things) {
        const x = (lefts[t.from.c] ?? 0) + t.from.x, y = topOf(t.from.r) + t.from.y;
        const w = t.size ? t.size.w : lefts[Math.min(t.to.c, lastCol + 1)] + t.to.x - x, h = t.size ? t.size.h : topOf(t.to.r) + t.to.y - y;
        const inner = await t.build(w, h);
        if (!inner || w <= 0 || h <= 0) continue;
        const holder = el("div", { className: "drawing" }, inner);
        if (inner.tagName === "DIV") Object.assign(inner.style, { position: inner.className ? "" : "absolute", inset: 0, width: "100%", height: "100%" });
        Object.assign(holder.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
        node.append(holder);
        low = Math.max(low, y + h + 20);
        node.style.minHeight = `max(100%, ${low}px)`;
        node.style.minWidth = `max(100%, ${Math.max(table.offsetWidth, x + w + 20)}px)`;
      }
    }
    return { node, place };
  }
  return { names: listed.map(s => s.getAttribute("name")), first: Math.max(0, wanted), sheet };
}
