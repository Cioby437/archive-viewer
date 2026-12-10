/* Shows one PDF, Word or Excel file. The archive sends the original file here and keeps the GitHub key to itself. */
const page = document.getElementById("page"), tools = document.getElementById("tools"), note = document.getElementById("note");
const here = new URL(".", import.meta.url).href;

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function zoomTools(apply, reset) {
  const amount = el("span", { className: "amount" });
  const step = (text, label, way) => {
    const b = el("button", { type: "button", className: "step", textContent: text, onclick: () => apply(way) });
    b.setAttribute("aria-label", label);
    return b;
  };
  return {
    nodes: [el("div", { className: "zoom" }, step("−", "Zoom out", -1), amount, step("+", "Zoom in", 1), el("button", { type: "button", textContent: "Fit width", onclick: reset }))],
    say: scale => { amount.textContent = `${Math.round(scale * 100)}%`; },
  };
}
/* Zoom for Word and Excel, which are ordinary page content */
function zoomContent(content, fit, least = .2) {
  let scale = 1;
  const set = value => { scale = Math.min(4, Math.max(.2, value)); content.style.zoom = scale; zoom.say(scale); };
  const zoom = zoomTools(way => set(scale * (way > 0 ? 1.15 : 1 / 1.15)), () => set(fit()));
  set(Math.max(least, Math.min(1, fit())));
  return zoom.nodes;
}

async function showPdf(data) {
  const pdfjs = await import("./pdfjs/pdf.min.mjs");
  globalThis.pdfjsLib = pdfjs;
  const { EventBus, PDFViewer, PDFLinkService, PDFFindController, LinkTarget } = await import("./pdfjs/pdf_viewer.mjs");
  // A sandboxed page can only start a worker it made itself, so fetch the code and start it from memory.
  const code = await (await fetch(here + "pdfjs/pdf.worker.classic.js")).blob();
  const worker = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
  const broken = new Promise((_, fail) => { worker.onerror = () => fail(new Error("The PDF reader couldn't start")); });
  pdfjs.GlobalWorkerOptions.workerPort = worker;

  const viewer = el("div", { className: "pdfViewer" }), container = el("div", { id: "pdf", tabIndex: 0 }, viewer);
  page.replaceChildren(container);
  const eventBus = new EventBus();
  const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK, externalLinkRel: "noopener noreferrer" });
  const findController = new PDFFindController({ eventBus, linkService });
  const view = new PDFViewer({ container, viewer, eventBus, linkService, findController, annotationMode: pdfjs.AnnotationMode.ENABLE });
  linkService.setViewer(view);

  const zoom = zoomTools(way => view.updateScale({ steps: way }), () => { view.currentScaleValue = "page-width"; });
  const number = el("input", { type: "number", min: 1, value: 1 }), count = el("span");
  number.setAttribute("aria-label", "Page");
  number.onchange = () => { view.currentPageNumber = Math.min(view.pagesCount, Math.max(1, Math.round(+number.value) || 1)); number.value = view.currentPageNumber; };
  const search = el("input", { type: "search", placeholder: "Find in this PDF" }), found = el("span");
  found.setAttribute("role", "status");
  search.setAttribute("aria-label", "Find in this PDF");
  const find = (type, back = false) => eventBus.dispatch("find", { source: window, type, query: search.value, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: back, matchDiacritics: false });
  search.oninput = () => { find(""); if (!search.value) found.textContent = ""; };
  search.onkeydown = e => { if (e.key === "Enter") find("again", e.shiftKey); };
  const tell = ({ matchesCount: { current, total } }) => { found.textContent = !search.value ? "" : total ? `${current} of ${total}` : "No matches"; };
  eventBus.on("updatefindmatchescount", tell);
  eventBus.on("updatefindcontrolstate", tell);
  eventBus.on("pagechanging", e => { number.value = e.pageNumber; });
  eventBus.on("scalechanging", e => zoom.say(e.scale));
  eventBus.on("pagesinit", () => {
    // Fill the width on phones. On a big screen, stop at a comfortable reading size.
    view.currentScaleValue = "page-width";
    if (view.currentScale > 1.35) view.currentScaleValue = "1.35";
  });
  new ResizeObserver(() => { if (view.currentScaleValue === "page-width") view.currentScaleValue = "page-width"; }).observe(container);

  const task = pdfjs.getDocument({ data, cMapUrl: here + "pdfjs/cmaps/", cMapPacked: true, standardFontDataUrl: here + "pdfjs/standard_fonts/", wasmUrl: here + "pdfjs/wasm/", iccUrl: here + "pdfjs/iccs/", useWorkerFetch: false });
  const file = await Promise.race([task.promise, broken]);
  view.setDocument(file);
  linkService.setDocument(file);
  number.max = file.numPages;
  count.textContent = `of ${file.numPages}`;
  tools.replaceChildren(el("span", { textContent: "Page" }), number, count, el("span", { className: "space" }), search, found, el("span", { className: "space" }), ...zoom.nodes);
}

/* Browsers can't show TIFF pictures, so turn the plain, uncompressed kind that Word saves into PNG. */
async function tiffToPng(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), little = v.getUint16(0) === 0x4949;
  const u16 = o => v.getUint16(o, little), u32 = o => v.getUint32(o, little), tags = {};
  const start = u32(4);
  for (let i = 0; i < u16(start); i++) {
    const at = start + 2 + i * 12, type = u16(at + 2), count = u32(at + 4), width = type === 3 ? 2 : type === 4 ? 4 : 0;
    if (!width) continue;
    const from = count * width > 4 ? u32(at + 8) : at + 8;
    tags[u16(at)] = Array.from({ length: count }, (_, n) => width === 2 ? u16(from + n * 2) : u32(from + n * 4));
  }
  const [w] = tags[256], [h] = tags[257], n = (tags[277] || [1])[0], planar = (tags[284] || [1])[0];
  if ((tags[259] || [1])[0] !== 1 || (tags[258] || [1]).some(b => b !== 8) || (planar !== 1 && n > 1)) return null;
  const light = (tags[262] || [1])[0], picture = new ImageData(w, h), out = picture.data;
  if (light > 2) return null;
  let to = 0;
  tags[273].forEach((from, s) => {
    for (let p = from; p + n <= from + tags[279][s] && to < out.length; p += n, to += 4) {
      const grey = light === 0 ? 255 - bytes[p] : bytes[p];
      out[to] = n < 3 ? grey : bytes[p];
      out[to + 1] = n < 3 ? grey : bytes[p + 1];
      out[to + 2] = n < 3 ? grey : bytes[p + 2];
      out[to + 3] = n === 4 ? bytes[p + 3] : 255;
    }
  });
  const canvas = el("canvas", { width: w, height: h });
  canvas.getContext("2d").putImageData(picture, 0, 0);
  return new Uint8Array(await (await new Promise(done => canvas.toBlob(done))).arrayBuffer());
}

async function showWord(data) {
  const [{ renderAsync }, { default: JSZip }] = await Promise.all([import("./docx/docx-preview.js"), import("./jszip.js")]);
  const zip = await JSZip.loadAsync(data);
  for (const file of zip.file(/^word\/media\/.*\.tiff?$/i)) {
    const png = await tiffToPng(await file.async("uint8array")).catch(() => null);
    if (png) zip.file(file.name, png);
  }
  // The previewer skips some form fields and the numbers in captions, so take the wrapper off and keep what's inside.
  for (const file of zip.file(/^word\/(document|header\d*|footer\d*)\.xml$/)) {
    const doc = new DOMParser().parseFromString(await file.async("string"), "text/xml"), NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const wrappers = ["sdt", "fldSimple"].flatMap(name => [...doc.getElementsByTagNameNS(NS, name)]);
    if (!wrappers.length) continue;
    for (const w of wrappers) w.replaceWith(...[...w.children].flatMap(c => w.localName === "fldSimple" ? [c] : c.localName === "sdtContent" ? [...c.childNodes] : []));
    zip.file(file.name, new XMLSerializer().serializeToString(doc));
  }
  const body = el("div");
  await renderAsync(await zip.generateAsync({ type: "arraybuffer" }), body, null, { renderAltChunks: false, useBase64URL: true, renderComments: false, experimental: true, ignoreLastRenderedPageBreak: false });
  // Word draws bullets with Symbol and Wingdings, which phones and Macs may not have. Use ordinary characters instead.
  const BULLETS = { "\uf0b7": "•", "\uf0a7": "▪", "\uf0d8": "➢", "\uf0fc": "✓", "\uf076": "❖", "\uf0a8": "◻", "\uf06f": "□", "\uf0e0": "→" };
  for (const style of body.querySelectorAll("style")) {
    style.textContent = style.textContent.replace(/[^{}]*\{[^{}]*\}/g, rule => /[\uf000-\uf0ff]/.test(rule)
      ? rule.replace(/[\uf000-\uf0ff]/g, c => BULLETS[c] || "•").replace(/font-family:[^;}]*;?/g, "") : rule);
  }
  for (const a of body.querySelectorAll("a[href]")) if (!a.getAttribute("href").startsWith("#")) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
  page.replaceChildren(body);
  const paper = body.querySelector("section");
  const width = paper ? Math.max(...[...body.querySelectorAll("section")].map(s => s.offsetWidth)) : 0;
  if (width + 32 > page.clientWidth) {
    // The previewer lines up tabs half a second after drawing, and gets it wrong once the page is zoomed out. Wait for it.
    body.style.visibility = "hidden";
    await new Promise(done => setTimeout(done, 650));
    body.style.visibility = "";
  }
  tools.replaceChildren(el("span", { className: "space" }), ...zoomContent(body, () => width ? page.clientWidth / (width + 32) : 1));
  page.tabIndex = 0;
}

async function showExcel(data) {
  const { openWorkbook } = await import("./excel.js");
  const book = await openWorkbook(data);
  const tabs = el("div", { className: "sheets", role: "group" });
  // Like Excel's formula bar: click a cell to read text that doesn't fit inside it.
  const where = el("b"), full = el("span"), bar = el("div", { id: "cell" }, where, full);
  const start = "Click a cell to read all of its text here.";
  tools.after(bar);
  page.classList.add("excel");
  let picked;
  page.onclick = e => {
    const td = e.target.closest("td[data-full]");
    if (!td) return;
    picked?.classList.remove("picked");
    (picked = td).classList.add("picked");
    where.textContent = td.dataset.at;
    full.textContent = td.dataset.full;
    bar.scrollTop = 0;
  };
  tabs.setAttribute("aria-label", "Sheets");
  const choose = async index => {
    [...tabs.children].forEach((b, i) => b.setAttribute("aria-pressed", i === index));
    const { node, place } = await book.sheet(index);
    page.replaceChildren(node);
    where.textContent = "";
    full.textContent = start;
    await place();
    const width = node.querySelector("table").offsetWidth;
    tools.replaceChildren(tabs, ...zoomContent(node, () => page.clientWidth / width, .55));
    page.scrollTo(0, 0);
  };
  tabs.append(...book.names.map((name, i) => el("button", { type: "button", textContent: name, onclick: () => choose(i) })));
  await choose(book.first);
  page.tabIndex = 0;
}

const SHOW = { pdf: showPdf, docx: showWord, xlsx: showExcel };
addEventListener("message", async ({ source, data }) => {
  if (source !== parent || !SHOW[data?.kind]) return;
  document.title = data.name;
  try {
    await SHOW[data.kind](data.file);
    tools.hidden = false;
    parent.postMessage("shown", "*");
  } catch (error) {
    console.error(error);
    note.textContent = error?.name === "PasswordException" ? "This PDF is locked with a password. Download it to open it." : "This document couldn't be shown here. Download it to open it.";
    page.replaceChildren(note);
    tools.hidden = true;
    parent.postMessage("failed", "*");
  }
});
addEventListener("keydown", e => { if (e.key === "Escape" && !e.target.matches("input")) parent.postMessage("close", "*"); });
