(() => {
  /* Types appear on the page in this order */
  const TYPES = {
    "images":         ["Images", "#5a189a", "#ffffff"],
    "documents":      ["Documents", "#7b8d9b", "#16212b"],
    "design-sources": ["Design files", "#c8421f", "#ffffff"],
    "3d-models":      ["3D models", "#1f6f94", "#ffffff"],
    "video":          ["Video", "#8c1c4a", "#ffffff"],
    "audio":          ["Audio", "#17785a", "#ffffff"],
    "music":          ["Music", "#17785a", "#ffffff"],
    "ambience":       ["Ambience", "#1f6f94", "#ffffff"],
    "sound-effects":  ["Sound effects", "#f2bd3d", "#16212b"],
    "voice-recordings": ["Voice recordings", "#c8421f", "#ffffff"],
    "presentations":  ["Presentations", "#5a189a", "#ffffff"],
    "zip-files":      ["ZIP files", "#3a4a57", "#ffffff"],
    "project-files":  ["Project files", "#f09bb8", "#16212b"],
    "code":           ["Code", "#1f6f94", "#ffffff"],
    "playable-builds": ["Playable builds", "#ffffff", "#16212b"],
    "fl-studio-projects": ["FL Studio projects", "#f09bb8", "#16212b"],
    "raw-photos":     ["Raw photos", "#8c1c4a", "#ffffff"],
    "fonts":          ["Fonts", "#f09bb8", "#16212b"],
    "unity-package":  ["Unity packages", "#3a4a57", "#ffffff"],
    "windows-build":  ["Playable builds", "#ffffff", "#16212b"],
  };
  const type = key => TYPES[key] || [key.replace(/-/g, " ").replace(/^./, c => c.toUpperCase()), "#7b8d9b", "#16212b"];
  const $ = id => document.getElementById(id);

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }
  function paint(node, key) {
    const [, colour, text] = type(key);
    node.style.setProperty("--c", colour);
    node.style.setProperty("--t", text);
    return node;
  }
  function size(bytes) {
    if (bytes < 1000) return `${bytes} bytes`;
    if (bytes < 1e6) return `${Math.round(bytes / 1e3)} KB`;
    if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
    return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
  }
  const MIME = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
    avif: "image/avif", jfif: "image/jpeg", jpg_large: "image/jpeg",
    mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac",
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  };
  const mime = name => MIME[name.split(".").pop().toLowerCase()] || "application/octet-stream";
  function explain(error) {
    if (error.status === 401) return "GitHub didn't accept this key. It may be mistyped or expired. Create a new one and paste it here.";
    if (error.status === 403 || error.status === 429) return "GitHub refused the request. The key may lack read access to Contents, or you've hit the hourly limit. Check the key, or try again later.";
    if (error.status === 404) return "This file isn't in the repository any more. Reload the page to get the latest list.";
    return "GitHub couldn't be reached. Check your connection and try again.";
  }

  /* Viewer: always opens the original file, and keeps it in memory only while it's on screen */
  const viewer = $("viewer"), stage = $("stage"), download = $("download");
  let list = [], at = 0, running = null, current = null, removeModel = null;

  function clear() {
    running?.abort();
    running = null;
    removeModel?.();
    removeModel = null;
    if (current) URL.revokeObjectURL(current.url);
    current = null;
    stage.replaceChildren();
  }
  function note(text) {
    const line = el("p", { textContent: text });
    stage.replaceChildren(line);
    return line;
  }
  async function fetchOriginal({ item, repo }, control, line) {
    const say = got => { line.textContent = `Loading the original: ${size(got)} of ${size(item.size)}`; };
    say(0);
    if (item.kind !== "folder") {
      // Files over GitHub's size limit are stored in pieces, so join them in order.
      const parts = [];
      let before = 0;
      for (const id of item.parts || [item.id]) {
        const piece = await GitHub.file(repo, id, { signal: control.signal, progress: got => say(before + got) });
        before += piece.reduce((sum, p) => sum + p.length, 0);
        parts.push(...piece);
      }
      return { blob: new Blob(parts, { type: mime(item.file) }), name: item.file };
    }
    const files = new Array(item.files.length), seen = new Array(item.files.length).fill(0);
    let next = 0;
    const worker = async () => {
      while (next < item.files.length) {
        const i = next++, { id, path } = item.files[i];
        const parts = await GitHub.file(repo, id, { signal: control.signal, progress: got => { seen[i] = got; say(seen.reduce((a, b) => a + b, 0)); } });
        files[i] = { path: `${item.name}/${path}`, parts };
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return { blob: Zip(files), name: `${item.name}.zip` };
  }
  /* Resolves to the loaded file, or null if it failed or the person moved on. */
  async function load(entry) {
    running?.abort();
    const control = running = new AbortController(), line = note("");
    download.disabled = true;
    try {
      const { blob, name } = await fetchOriginal(entry, control, line);
      if (control.signal.aborted) return null;
      current = { url: URL.createObjectURL(blob), name, blob };
      return current;
    } catch (error) {
      if (!control.signal.aborted) { control.abort(); line.textContent = explain(error); }
      return null;
    } finally {
      if (running === control) { running = null; download.disabled = false; }
    }
  }
  async function showFbx(entry) {
    const file = await load(entry);
    if (!file) return;
    try {
      const [{ showModel }, data] = await Promise.all([import("./model.js"), file.blob.arrayBuffer()]);
      if (current === file) removeModel = showModel(stage, data, entry.item.name, entry.turn?.[entry.item.file]);
    } catch (error) {
      console.error(error);
      if (current === file) note("This model couldn't be shown here. Download it to open it in a 3D program.");
    }
  }
  /* PDF, Word and Excel files open in a sandboxed page of their own, which can't reach the key or the rest of the archive */
  const READS = /\.(pdf|docx?|xlsx)$/i;
  async function showDocument(entry) {
    const { item, repo } = entry, file = await load(entry);
    if (!file) return;
    const line = note("Opening the document…");
    let kind = READS.exec(item.file)[1].toLowerCase(), blob = file.blob;
    try {
      if (kind === "doc" && !item.preview) { line.textContent = "Browsers can't open the old .doc format. Download it to open it in Word."; return; }
      if (item.preview) {
        // The few Word files a browser can't draw properly have a PDF copy next to the original.
        blob = new Blob(await GitHub.file(repo, item.preview, {}));
        kind = "pdf";
        $("details").textContent += ". You're reading a PDF copy; Download gives you the original.";
      }
      const data = await blob.arrayBuffer();
      if (current !== file) return;
      const frame = el("iframe", { className: "document", title: item.name });
      frame.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox");
      frame.onload = () => frame.contentWindow?.postMessage({ kind, name: item.name, file: data }, "*");
      frame.src = "reader/index.html";
      stage.replaceChildren(frame);
    } catch (error) {
      if (current === file) line.textContent = explain(error);
    }
  }
  addEventListener("message", e => {
    if (e.data === "close" && e.source && e.source === stage.querySelector("iframe")?.contentWindow) viewer.close();
  });
  async function show(index) {
    clear();
    at = (index + list.length) % list.length;
    const entry = list[at], { item, key } = entry;
    paint(viewer, key);
    $("viewer-title").textContent = item.name;
    const parts = [item.file, size(item.size)];
    if (item.w) parts.push(`${item.w} × ${item.h} px`);
    $("details").textContent = parts.join(", ");
    download.disabled = false;
    download.textContent = item.kind === "folder" ? "Download as ZIP" : "Download";
    stage.scrollTop = 0;
    if (item.kind === "text") return stage.replaceChildren(el("pre", { textContent: item.text.trim(), tabIndex: 0 }));
    if (item.kind === "folder") return note(`This is ${item.count} files that belong together. Download them as one ZIP and unzip it to run the app.`);
    if (/\.fbx$/i.test(item.file)) return showFbx(entry);
    if (READS.test(item.file)) return showDocument(entry);
    if (item.kind === "file") return note("There's no preview for this kind of file. Download it to open it.");
    const file = await load(entry);
    if (!file) return;
    const body = item.kind === "image" ? el("img", { src: file.url, alt: item.name }) : el(item.kind, { src: file.url, controls: true });
    body.onerror = () => note("Your browser can't show this format. Download it to open it.");
    stage.replaceChildren(body);
  }
  download.onclick = async () => {
    const before = [...stage.childNodes], entry = list[at], had = current;
    const file = current || await load(entry);
    if (!file) return;
    el("a", { href: file.url, download: file.name }).click();
    if (!had && list[at] === entry && !["image", "audio", "video"].includes(entry.item.kind)) stage.replaceChildren(...before);
  };
  function open(items, item) {
    list = items;
    viewer.showModal();
    show(items.findIndex(entry => entry.item === item));
  }
  $("prev").onclick = () => show(at - 1);
  $("next").onclick = () => show(at + 1);
  $("close").onclick = () => viewer.close();
  viewer.addEventListener("click", e => { if (e.target === viewer) viewer.close(); });
  viewer.addEventListener("close", clear);
  viewer.addEventListener("keydown", e => {
    if (e.target.matches("audio, video")) return;
    if (e.key === "ArrowLeft") show(at - 1);
    if (e.key === "ArrowRight") show(at + 1);
  });

  /* Small previews load as they scroll into view */
  const previews = new Map();
  const watcher = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      const { repo, id } = previews.get(target);
      GitHub.file(repo, id).then(parts => {
        target.onload = () => URL.revokeObjectURL(target.src);
        target.src = URL.createObjectURL(new Blob(parts, { type: "image/webp" }));
      }).catch(() => {});
    }
  }, { rootMargin: "300px" });

  /* Projects */
  const ORDER = Object.keys(TYPES);
  const rank = key => ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length;

  function entries(project, repo) {
    project.groups.sort((a, b) => rank(a.type) - rank(b.type));
    return project.groups.flatMap(g => g.items.map(item => ({ item, key: g.type, repo, turn: project.turn })));
  }

  /* One spine per item. Without onOpen it's a small picture of the project for the home page. */
  function buildShelf(all, onOpen) {
    const logs = all.map(({ item }) => Math.log10(Math.max(item.size, 1)));
    const low = Math.min(...logs), span = Math.max(...logs) - low || 1;
    const dense = !onOpen || all.length > 60;
    const spines = all.map(({ item, key }, i) => {
      const spine = paint(el(onOpen ? "button" : "span", { className: "spine" }), key);
      spine.style.height = `${42 + 58 * (logs[i] - low) / span}%`;
      if (i && all[i - 1].key !== key) spine.classList.add("gap");
      if (onOpen) {
        spine.type = "button";
        spine.title = `${item.name}, ${size(item.size)}`;
        if (dense) spine.setAttribute("aria-label", item.name); else spine.textContent = item.name;
        spine.dataset.type = key;
        spine.onclick = () => onOpen(item);
      }
      return spine;
    });
    const shelf = el("div", { className: dense ? "shelf dense" : "shelf" }, el("div", { className: "spines" }, ...spines));
    if (!onOpen) shelf.setAttribute("aria-hidden", "true");
    return { shelf, spines };
  }

  function buildProject(project, repo) {
    const all = entries(project, repo);
    const section = el("section", { id: project.id });

    const { shelf, spines } = buildShelf(all, item => open(all, item));

    const title = el("h2", { textContent: project.title });
    if (project.titleFont) title.style.fontFamily = `"${project.titleFont}", "National Park", sans-serif`;
    const about = el("div", { className: "about" }, el("p", { textContent: project.description }));
    // Prototypes that run in the browser live in a folder next to this page.
    if (/^[a-z-]+\/$/.test(project.play || "")) about.append(el("a", { className: "play", href: project.play, textContent: "Play in the browser" }));
    const intro = el("div", { className: "intro" },
      el("div", {}, title, el("p", { className: "context", textContent: project.context })), about);

    const groups = project.groups.map(group => {
      const pictures = group.items.every(i => i.kind === "image");
      const cells = group.items.map(item => {
        const cell = el("button", { type: "button", className: pictures ? "picture" : "row" });
        if (pictures) {
          if (item.w < 1200) cell.classList.add("fit");
          const img = el("img", { alt: "" });
          previews.set(img, { repo, id: item.thumbId });
          watcher.observe(img);
          cell.append(el("span", {}, img), el("b", { textContent: item.name }));
        } else {
          cell.append(el("b", { textContent: item.name }), el("i", { className: "where", textContent: item.group || "" }), el("i", { textContent: size(item.size) }));
        }
        cell.onclick = () => open(all, item);
        return cell;
      });
      const extra = pictures || cells.length <= 14 ? [] : cells.slice(10);
      for (const cell of extra) cell.hidden = true;
      const more = el("button", { type: "button", className: "more", textContent: `Show all ${cells.length}` });
      more.onclick = () => { for (const cell of extra) cell.hidden = false; more.remove(); extra[0].focus(); };
      const node = el("div", { className: "group" }, el("h3", { textContent: type(group.type)[0] }),
        el("div", { className: pictures ? "pictures" : "rows" }, ...cells), ...(extra.length ? [more] : []));
      node.dataset.type = group.type;
      return node;
    });

    const filters = el("div", { className: "filters", role: "group" });
    filters.setAttribute("aria-label", "Filter by file type");
    const choose = (key, pressed) => {
      for (const b of filters.children) b.setAttribute("aria-pressed", b === pressed);
      for (const g of groups) g.hidden = key !== null && g.dataset.type !== key;
      for (const s of spines) s.classList.toggle("dim", key !== null && s.dataset.type !== key);
    };
    const option = (key, label) => {
      const button = el("button", { type: "button", textContent: label });
      if (key) paint(button, key);
      button.setAttribute("aria-pressed", key === null);
      button.onclick = () => choose(key, button);
      return button;
    };
    filters.append(option(null, `Everything (${all.length})`),
      ...project.groups.map(g => option(g.type, `${type(g.type)[0]} (${g.items.length})`)));

    section.append(shelf, intro, filters, ...groups);
    return section;
  }

  /* Says what a working key can and can't reach when nothing can be shown */
  function nothingToShow(repos) {
    if (!repos.length) return "This key works, but it can't see any private repository. Edit it on GitHub: under Repository access, choose Only select repositories and add the ones that hold your files.";
    const names = list => list.map(r => r.repo.split("/")[1]).join(", ");
    const refused = repos.filter(r => r.status === 403), empty = repos.filter(r => r.status === 404);
    const lines = [];
    if (empty.length) lines.push(`This key can see ${names(empty)}, but there are no archive files there yet.`);
    if (refused.length) lines.push(`This key isn't allowed to read ${names(refused)}. Set its Contents permission to Read-only.`);
    if (empty.length) lines.push("If your files are in another repository, edit the key on GitHub and add it.");
    return lines.join(" ");
  }

  /* Opening and closing the archive */
  const main = $("main"), form = $("unlock");

  let library = [];

  function buildHome() {
    const home = el("div", { className: "home" });
    for (const { category, repo } of library) {
      const rows = category.projects.map(project => {
        const all = entries(project, repo), bytes = all.reduce((sum, e) => sum + e.item.size, 0);
        return el("a", { className: "project", href: `#${project.id}` },
          el("span", { className: "name" }, el("b", { textContent: project.title }), el("i", { textContent: project.context })),
          buildShelf(all).shelf,
          el("span", { className: "amount", textContent: `${all.length} ${all.length === 1 ? "item" : "items"}, ${size(bytes)}` }));
      });
      home.append(el("section", {}, el("h2", { textContent: category.title }), ...rows));
    }
    return home;
  }
  /* The address decides the page: #project-id opens a project, nothing opens the home page */
  function route() {
    const id = decodeURIComponent(location.hash.slice(1));
    const shelf = library.find(l => l.category.projects.some(p => p.id === id));
    const project = shelf?.category.projects.find(p => p.id === id);
    watcher.disconnect();
    previews.clear();
    $("categories").replaceChildren(...(project ? [el("a", { href: "#", textContent: "All projects" })] : []));
    main.replaceChildren(project ? buildProject(project, shelf.repo) : buildHome());
    document.title = project ? `${project.title}, archive` : "Archive";
    scrollTo(0, 0);
  }
  function render(archives) {
    library = archives.flatMap(({ repo, categories }) => categories.map(category => ({ category, repo })));
    library.sort((a, b) => (a.category.order ?? 99) - (b.category.order ?? 99));
    const total = library.flatMap(l => l.category.projects).flatMap(p => p.groups).flatMap(g => g.items).reduce((sum, i) => sum + i.size, 0);
    $("total").textContent = `${size(total)} kept so far. On the shelf, taller means a bigger file.`;
    $("footer").hidden = false;
    addEventListener("hashchange", () => { if (viewer.open) viewer.close(); route(); });
    route();
  }
  function ask(text = "") {
    $("loading").hidden = true;
    form.hidden = false;
    $("message").textContent = text;
    $("key").focus();
  }
  async function enter(key, remember) {
    form.hidden = true;
    $("loading").hidden = false;
    GitHub.use(key);
    try {
      const repos = await GitHub.archives(), archives = repos.filter(r => r.categories);
      if (!archives.length) return ask(nothingToShow(repos));
      if (remember !== undefined) GitHub.use(key, remember);
      $("key").value = "";
      $("loading").hidden = true;
      render(archives);
    } catch (error) {
      if (error.status === 401) GitHub.forget();
      ask(explain(error));
    }
  }
  form.addEventListener("submit", e => {
    e.preventDefault();
    enter($("key").value.trim(), $("remember").checked);
  });
  $("forget").onclick = () => { GitHub.forget(); location.replace(location.pathname); };

  const saved = GitHub.saved();
  if (saved) enter(saved); else ask();
})();
