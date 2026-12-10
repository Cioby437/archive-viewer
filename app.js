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
    "fl-studio-projects": ["FL Studio projects", "#f09bb8", "#16212b"],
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
    return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
  }
  const MIME = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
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
  let list = [], at = 0, running = null, current = null;

  function clear() {
    running?.abort();
    running = null;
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
      const parts = await GitHub.file(repo, item.id, { signal: control.signal, progress: say });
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
      current = { url: URL.createObjectURL(blob), name };
      return current;
    } catch (error) {
      if (!control.signal.aborted) { control.abort(); line.textContent = explain(error); }
      return null;
    } finally {
      if (running === control) { running = null; download.disabled = false; }
    }
  }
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
    if (item.kind === "file") return note("There's no preview for this kind of file. Download it to open it.");
    const file = await load(entry);
    if (!file) return;
    const body = item.kind === "image" ? el("img", { src: file.url, alt: item.name }) : el(item.kind, { src: file.url, controls: true });
    body.onerror = () => note("Your browser can't show this format. Download it to open it.");
    stage.replaceChildren(body);
  }
  download.onclick = async () => {
    const before = [...stage.childNodes], entry = list[at];
    const file = current || await load(entry);
    if (!file) return;
    el("a", { href: file.url, download: file.name }).click();
    if (list[at] === entry && !["image", "audio", "video"].includes(entry.item.kind)) stage.replaceChildren(...before);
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

  function buildProject(project, repo) {
    project.groups.sort((a, b) => rank(a.type) - rank(b.type));
    const all = project.groups.flatMap(g => g.items.map(item => ({ item, key: g.type, repo })));
    const section = el("section", { id: project.id });

    const logs = all.map(({ item }) => Math.log10(item.size));
    const low = Math.min(...logs), span = Math.max(...logs) - low || 1;
    const spines = all.map(({ item, key }, i) => {
      const spine = paint(el("button", { type: "button", className: "spine", textContent: item.name, title: `${item.name}, ${size(item.size)}` }), key);
      spine.style.height = `${42 + 58 * (logs[i] - low) / span}%`;
      if (all.length > 60) { spine.textContent = ""; spine.setAttribute("aria-label", item.name); }
      if (i && all[i - 1].key !== key) spine.classList.add("gap");
      spine.dataset.type = key;
      spine.onclick = () => open(all, item);
      return spine;
    });
    const shelf = el("div", { className: all.length > 60 ? "shelf dense" : "shelf" }, el("div", { className: "spines" }, ...spines));

    const title = el("h2", { textContent: project.title });
    if (project.titleFont) title.style.fontFamily = `"${project.titleFont}", "National Park", sans-serif`;
    const intro = el("div", { className: "intro" },
      el("div", {}, title, el("p", { className: "context", textContent: project.context })),
      el("p", { className: "about", textContent: project.description }));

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

  /* Opening and closing the archive */
  const main = $("main"), form = $("unlock");

  function render(archives) {
    let total = 0;
    for (const { repo, categories } of archives) {
      for (const category of categories) {
        for (const project of category.projects) {
          $("categories").append(el("a", { href: `#${project.id}`, textContent: project.title }));
          main.append(buildProject(project, repo));
          for (const g of project.groups) for (const i of g.items) total += i.size;
        }
      }
    }
    $("total").textContent = `${size(total)} kept so far. On the shelf, taller means a bigger file.`;
    $("footer").hidden = false;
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
      const archives = await GitHub.archives();
      if (!archives.length) return ask("This key works, but it can't see any archive. Edit the key on GitHub and give it access to your archive repositories.");
      if (remember !== undefined) GitHub.use(key, remember);
      $("key").value = "";
      $("loading").hidden = true;
      render(archives);
      if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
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
