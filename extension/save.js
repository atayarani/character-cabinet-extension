(() => {
  const here = () => location.origin + location.pathname;
  const labels = {
    en: ['Save to Cabinet', 'Saving…', 'Saved', 'Already saved'],
    ja: ['Cabinet に保存', '保存中…', '保存しました', '保存済みです'],
    ru: ['Сохранить в Cabinet', 'Сохранение…', 'Сохранено', 'Уже в библиотеке'],
    'zh-CN': ['保存到 Cabinet', '正在保存…', '已保存', '已在库中'],
    'zh-TW': ['儲存至 Cabinet', '儲存中…', '已儲存', '已在收藏中']
  };
  const panel = document.createElement('div');
  const root = panel.attachShadow({ mode: 'closed' });
  const button = document.createElement('button');
  const note = document.createElement('output');
  button.type = 'button';
  panel.style.cssText = 'all:initial;position:fixed;right:16px;bottom:18px;z-index:2147483646';
  button.style.cssText = 'cursor:pointer;color:white;background:#125953;border:2px solid white;border-radius:24px;padding:10px 16px;font:600 14px system-ui;box-shadow:0 2px 9px #0004';
  note.style.cssText = 'display:block;max-width:22em;background:#122926;color:white;border-radius:8px;font:14px system-ui;overflow-wrap:anywhere';
  root.append(note, button);
  let path, site, kind, words, pending, sequence = 0;

  function collect(site) {
    const urls = selector => Array.from(document.querySelectorAll(selector), el => el.src || el.href).filter(Boolean);
    const gallery = [], embedded = [], links = [];
    if (site === 'character_tavern') links.push(...urls('a[href*=".png"][download],a[href*=".png?action=download"]').slice(0, 8));
    if (site === 'botbooru' || site === 'aicc') {
      const selector = site === 'botbooru' ? '#post-mini-gallery img[src]' : '.v2-art img[src], #card-detail-info-section .card-description img[src]';
      for (const raw of urls(selector)) {
        if (!URL.canParse(raw)) continue;
        const u = new URL(raw);
        if (u.origin !== location.origin || u.username || u.password || u.protocol !== 'https:') continue;
        if (site === 'botbooru') {
          const id = /^\/mini-gallery\/([1-9]\d*)\/preview\/(?:480|1600)$/.exec(u.pathname)?.[1];
          if (id) gallery.push(`/mini-gallery/${id}/preview/1600`);
        } else if (u.pathname.startsWith('/card-assets/')) gallery.push(u.pathname + u.search);
      }
    }
    if (site === 'botbooru') {
      const images = urls(':is(#post-creator-notes-readonly, #post-text-sections) .card-md :is(img[src], a[href])');
      for (const raw of new Set(images)) {
        if (embedded.length >= 240) break;
        const url = raw.length < 4096 && URL.parse(raw);
        if (url?.protocol === 'https:' && /\.(png|jpe?g|gif|webp)$/i.test(url.pathname)) embedded.push(raw);
      }
    }
    return { gallery, embedded, links };
  }

  // Keep site credentials inside this tab. No URL from a message can select the authentication origin.
  async function load({ kind, image, page: { key, site } }, job) {
    const headers = {};
    let target;
    if (kind === 'art') {
      if (!job.details.gallery.includes(image)) throw new Error('Unknown gallery item.');
      target = new URL(image, location.origin);
      if (target.origin !== location.origin) throw new Error('Wrong gallery origin.');
    } else if (site === 'botbooru' && kind === 'lorebook') {
      target = new URL('/api/lorebooks/' + key + '/download.json', location.origin);
    } else if (site === 'botbooru') {
      target = new URL('/download/png/' + key, location.origin);
      if (localStorage.getItem('botbooru.downloadTagSource') === 'original') target.searchParams.set('tag_source', 'original');
      if (document.querySelector('#download-no-lorebook:checked')) target.searchParams.set('lorebook', 'false');
    } else if (site === 'aicc') {
      target = key.includes('/') ? new URL('/wp-json/pngapi/v1/image/' + key, location.origin)
        : new URL(`https://api.aicharactercards.com/api/cards/${key}/download?format=st`);
    } else if (site === 'jannyai' || site === 'wyvern') {
      target = new URL((site === 'jannyai' ? '/api/v1/characters/' : '/api/characters/') + key, location.origin);
    } else throw new Error('Unsupported download.');
    if ((site === 'botbooru' && target.origin === location.origin) ||
        (site === 'aicc' && target.origin === 'https://api.aicharactercards.com')) {
      const session = localStorage.getItem('token');
      if (session) headers.Authorization = 'Bearer ' + session;
    }
    const response = await fetch(target, {
      headers, credentials: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([AbortSignal.timeout(90000), job.abort.signal])
    });
    if (!response.ok) throw new Error(`Download HTTP ${response.status}`);
    const limit = { png: 256, art: 32, data: 4, lorebook: 4 }[kind] * 1024 * 1024;
    const chunks = [];
    let total = 0;
    for await (const bytes of response.body) {
      total += bytes.length;
      if (total > limit) throw new Error('File too large.');
      chunks.push(bytes);
    }
    return new Blob(chunks);
  }

  async function read(request, job) {
    const { kind, page, offset, image } = request;
    if (!job || job.ticket !== request.ticket || job.url !== here() || job.url !== page.url || job.site !== page.site) {
      throw new Error('The page changed.');
    }
    if (kind === 'details') return { data: job.details };
    if (kind === 'data') return { data: JSON.parse(await (await load(request, job)).text()) };
    if (offset === 0) job.file = { kind, image, blob: await load(request, job) };
    const file = job.file;
    if (file.kind !== kind || file.image !== image) throw new Error('Wrong download.');
    const slice = file.blob.slice(offset, offset + 384 * 1024);
    const done = offset + slice.size === file.blob.size;
    if (done) job.file = null;
    return { done, chunk: (await slice.bytes()).toBase64() };
  }

  chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !request.ticket) return;
    read(request, pending).then(reply, error => reply({ error: error.message }));
    return true;
  });

  button.addEventListener('click', async event => {
    if (!event.isTrusted || !site || pending || path !== here()) return;
    const job = { ticket: crypto.randomUUID(), url: path, site, details: kind === 'card' ? collect(site) : {}, abort: new AbortController() };
    pending = job;
    button.disabled = true;
    note.textContent = words[1];
    try {
      const result = await chrome.runtime.sendMessage({ op: 'save', ticket: job.ticket, url: path });
      if (pending === job) note.textContent = result.error || words[result.duplicate ? 3 : 2];
    } catch {
      if (pending === job) note.textContent = 'Connection lost. Check the library before retrying.';
    } finally {
      if (pending === job) { pending = null; button.disabled = false; }
    }
  });

  async function refresh() {
    const stamp = ++sequence;
    path = here();
    panel.remove();
    if (!chrome.runtime?.id) { clearInterval(timer); return; }
    const prefs = await chrome.runtime.sendMessage({ op: 'options', url: path }).catch(() => null);
    if (stamp !== sequence) return;
    site = prefs?.site;
    kind = prefs?.kind;
    if (pending && (!site || pending.url !== path)) { pending.abort.abort(); pending = null; }
    if (!site) return;
    const lang = prefs.lang || navigator.language;
    words = labels[lang] || labels[lang.split('-')[0]] || labels.en;
    if (!pending) note.textContent = '';
    button.disabled = Boolean(pending);
    button.textContent = words[0];
    document.documentElement.append(panel);
  }
  const timer = setInterval(() => {
    if (path !== here() || !chrome.runtime?.id) void refresh();
  }, 500);
  chrome.storage.onChanged.addListener(changes => {
    if (['lang', 'enabled', 'offline', 'sites'].some(key => key in changes)) void refresh();
  });
  void refresh();
})();
