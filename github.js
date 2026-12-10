/* Reads files from the private repositories. The key only ever goes to api.github.com. */
const GitHub = (() => {
  const API = "https://api.github.com";
  const SLOT = "archive-key";
  let key = null;

  // Browser storage can be blocked, so every use is guarded.
  const store = (area, action, value) => {
    try { return window[area][action](SLOT, value); } catch { return null; }
  };

  class Problem extends Error {
    constructor(status) { super(`GitHub answered ${status}`); this.status = status; }
  }

  async function request(path, { raw = false, signal } = {}) {
    const response = await fetch(API + path, {
      signal,
      cache: raw ? "no-store" : "no-cache",
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
      },
    });
    if (!response.ok) throw new Problem(response.status);
    return response;
  }

  return {
    Problem,
    saved: () => store("localStorage", "getItem") || store("sessionStorage", "getItem"),
    use(value, remember) {
      key = value;
      if (remember !== undefined) store(remember ? "localStorage" : "sessionStorage", "setItem", value);
    },
    forget() {
      key = null;
      store("localStorage", "removeItem");
      store("sessionStorage", "removeItem");
    },

    /* Every private repository the key can see, with its archive index if it has one. */
    async archives() {
      const repos = [];
      for (let page = 1; ; page++) {
        const batch = await (await request(`/user/repos?per_page=100&page=${page}&sort=created&direction=asc`)).json();
        repos.push(...batch.filter(r => r.private));
        if (batch.length < 100) break;
      }
      return Promise.all(repos.map(async repo => {
        try {
          const index = await (await request(`/repos/${repo.full_name}/contents/site/index.json`, { raw: true })).json();
          return { repo: repo.full_name, branch: repo.default_branch, categories: index.categories };
        } catch (error) {
          if (error.status === 404 || error.status === 403) return { repo: repo.full_name, status: error.status };
          throw error;
        }
      }));
    },

    /* The original bytes of one file. */
    async file(repo, id, { signal, progress } = {}) {
      const response = await request(`/repos/${repo}/git/blobs/${id}`, { raw: true, signal });
      const reader = response.body.getReader(), parts = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        progress?.(got);
      }
      return parts;
    },
  };
})();
