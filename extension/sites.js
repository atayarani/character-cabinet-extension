const sites = {
  'botbooru.com': ['botbooru', /^(?:character|lorebook)\/([1-9]\d*)$/],
  'aicharactercards.com': ['aicc', /^(?:cards\/([1-9]\d*)|charactercards\/(?:[^/]+\/)*([^/]+\/[^/]+))$/],
  'jannyai.com': ['jannyai', /^characters\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:[-_][^/]+)?$/i],
  'app.wyvern.chat': ['wyvern', /^(?:profiles\/[^/]+\/)?characters\/([^/]+)$/],
  'character-tavern.com': ['character_tavern', /^character\/([^/]+\/[^/]+)$/],
  'chub.ai': ['chub', /^(?:characters|lorebooks|presets)\/([1-9]\d*|[^/]+\/[^/]+)$/],
  'characterhub.org': ['characterhub', /^(?:characters|lorebooks|presets)\/([1-9]\d*|[^/]+\/[^/]+)$/]
};

function segment(text) {
  if (!text || text === '.' || text === '..' || /[\x00-\x1f\x7f/\\%]/.test(text)) throw new Error('Invalid path.');
  return encodeURIComponent(text);
}

export function route(href) {
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
    const host = url.hostname.replace(/^www\./, '');
    if (url.hostname !== host && ['jannyai.com', 'app.wyvern.chat'].includes(host)) return null;
    const [site, pattern] = sites[host] ?? [];
    const match = pattern?.exec(url.pathname.slice(1).replace(/\/$/, ''));
    if (!match) return null;
    const key = (match[1] ?? match[2]).split('/').map(part => segment(decodeURIComponent(part))).join('/');
    const kind = /^\/lorebooks?\//.test(url.pathname) ? 'lorebook' : url.pathname.startsWith('/presets/') ? 'preset' : 'card';
    return { site, kind, key, url: url.origin + url.pathname };
  } catch {
    return null;
  }
}

function trustedImage(raw, host, prefix = '/') {
  const url = new URL(raw);
  if (url.origin !== 'https://' + host || url.username || url.password || !url.pathname.startsWith(prefix)) {
    throw new Error('Unexpected image address.');
  }
  return url.href;
}

// Public requests never use a site session, even if a CDN redirects the request.
async function download(url, limit, external = false) {
  const res = await fetch(url, {
    credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(25000)
  });
  if (!res.ok) throw Object.assign(new Error(`Site HTTP ${res.status}`), {status: res.status});
  if (external && !/^image\/(png|gif|webp|jpeg)(;|$)/i.test(res.headers.get('content-type') ?? '')) {
    await res.body?.cancel();
    throw new Error('Unsupported embedded image.');
  }
  const parts = [];
  let size = 0;
  for await (const bytes of res.body) {
    size += bytes.length;
    if (size > limit * 1024 * 1024) throw new Error(`Download exceeds ${limit} MiB.`);
    parts.push(bytes);
  }
  return new Blob(parts);
}

async function json(url) {
  return JSON.parse(await (await download(url, 4)).text());
}

async function chub(key) {
  const { node } = await json(`https://api.chub.ai/api/characters/${key}?full=true`);
  const path = key.includes('/') ? key : node.fullPath.split('/').map(segment).join('/');
  if (path.split('/').length !== 2) throw new Error('Missing character path.');
  const host = 'avatars.charhub.io';
  const gallery = [];
  if (node.hasGallery) {
    if (!Number.isSafeInteger(node.id) || node.id <= 0) throw new Error('Missing gallery ID.');
    for (let page = 1; page <= 5; page++) {
      const batch = await json(`https://ro.chub.ai/api/gallery/project/${node.id}?limit=48&count=true&page=${page}`);
      if (batch.page !== page || !Number.isInteger(batch.count) || batch.count < 0 || batch.count > 240 ||
          !Array.isArray(batch.nodes) || batch.nodes.length > 48) throw new Error('Invalid or oversized gallery.');
      for (const item of batch.nodes) gallery.push(trustedImage(item.primary_image_path, host));
      if (gallery.length >= batch.count) break;
      if (batch.nodes.length < 48) throw new Error('Incomplete gallery.');
    }
  }
  const png = await download(`https://${host}/avatars/${path}/chara_card_v2.png`, 256).catch(error => {
    if (!node.max_res_url) throw error;
    return download(trustedImage(node.max_res_url, host), 256);
  });
  const definition = node.definition;
  const site_data = definition && typeof definition === 'object' && !Array.isArray(definition)
    ? { definition, topics: node.topics } : undefined;
  return { png, gallery, site_data };
}

async function tavern(key, links) {
  const base = 'https://character-tavern.com/api/character/';
  const { card } = await json(base + key).catch(() => ({}));
  let site_data;
  if (card) {
    const extras = async name => {
      const data = await json(base + segment(String(card.id)) + '/' + name).catch(() => []);
      return Array.isArray(data) ? data : [];
    };
    site_data = { card, tags: await extras('tags'), alternate_greetings: await extras('alternative-greetings') };
  }
  const hosts = ['ct-cards.storage.character-tavern.com', 'cards.character-tavern.com'];
  const candidates = new Set();
  for (const link of links) {
    if (!URL.canParse(link)) continue;
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.username || url.password || !hosts.includes(url.host)) continue;
    if (url.pathname !== '/' + key + '.png') continue;
    for (const key of ['width', 'quality', 'format']) url.searchParams.delete(key);
    url.searchParams.set('action', 'download');
    candidates.add(trustedImage(url, url.host));
  }
  for (const host of hosts) candidates.add(`https://${host}/${key}.png?action=download`);
  for (const url of candidates) {
    const png = await download(url, 256).catch(() => null);
    if (png && await isPNG(png)) return { png, site_data };
  }
  if (!card) throw new Error('No Character Tavern card available.');
  return { site_data };
}

async function isPNG(blob) {
  return (await blob.slice(0, 8).bytes()).toHex() === '89504e470d0a1a0a';
}

async function fetchCard({ site, key }, details, tab) {
  switch (site) {
    case 'chub':
    case 'characterhub': return chub(key);
    case 'character_tavern': return tavern(key, details.links);
    case 'jannyai': {
      const site_data = await tab('data');
      const cover = site_data.avatar && `https://image.jannyai.com/bot-avatars/${segment(site_data.avatar)}`;
      return { site_data, cover };
    }
    case 'wyvern': {
      const api = 'https://api.wyvern.chat/characters/' + key;
      const site_data = await json(api).catch(() => tab('data'));
      const image = raw => trustedImage(raw, 'imagedelivery.net', '/Dv4koOwHQU3XnXLqtl0aVQ/');
      const gallery = (await json(api + '/gallery')).map(item => image(item.imageURL));
      let cover;
      try { cover = image(site_data.avatar); } catch { /* Generate a local cover. */ }
      return { site_data, cover, gallery };
    }
    case 'botbooru':
    case 'aicc': return { png: await tab('png'), gallery: details.gallery };
    default: throw new Error('Unknown site.');
  }
}

export async function saveDocument(api, { site, kind, key, url }, tab) {
  if ((await api.check()).site_documents !== 1) throw new Error('Update the Character Cabinet companion to save lorebooks and presets.');
  const source = { site, url };
  let file;
  if (site === 'botbooru') {
    source.remote_id = key;
    file = await tab('lorebook');
  } else {
    const response = await download(`https://api.chub.ai/api/${kind}s/${key}?full=true`, 4);
    // Re-encoding the nested definition must not round JSON numbers.
    const { node } = JSON.parse(await response.text(), (_, value, context) =>
      typeof value === 'number' && !Number.isSafeInteger(value) ? JSON.rawJSON(context.source) : value);
    if (!Number.isSafeInteger(node?.id) || node.id <= 0) throw new Error('Missing project ID.');
    source.remote_id = String(node.id);
    if (kind === 'lorebook') {
      // Prefer the original SillyTavern file. Some projects only publish an embedded book.
      file = await download(`https://api.chub.ai/api/v4/projects/${node.id}/repository/files/raw%252Fsillytavern_raw.json/raw`, 4)
        .catch(error => {
          if (error.status !== 404 || !node.definition?.embedded_lorebook) throw error;
          return new Blob([JSON.stringify(node.definition.embedded_lorebook)]);
        });
    } else {
      if (!node.definition) throw new Error('Missing preset definition.');
      file = new Blob([JSON.stringify(node.definition)]);
    }
  }
  const doc = JSON.parse(await file.text());
  const value = kind === 'preset' ? doc?.definition?.config : doc?.entries;
  if (!value || typeof value !== 'object' || (kind === 'preset' && (Array.isArray(value) || !Object.keys(value).length))) {
    throw new Error(`Invalid ${kind} download.`);
  }
  return api.saveDocument(kind, source, file);
}

export async function saveCard(api, page, details, tab) {
  const health = await api.check();
  const { site, key, url } = page;
  const { png, site_data, cover, gallery = [] } = await fetchCard(page, details, tab);
  const source = { site, url };
  if (site === 'botbooru') source.remote_id = key;
  const chub = site === 'chub' || site === 'characterhub';
  const payload = { source, site_data: chub && health.chub_site_data !== 1 ? undefined : site_data };
  if (png) {
    if (!await isPNG(png)) throw new Error('The site did not return a PNG.');
    payload.asset = await api.upload(png, true);
  } else if (cover) {
    const image = await download(cover, 32).catch(() => null);
    if (image) {
      try { payload.cover_asset = await api.upload(image); } catch (error) {
        if (![400, 413, 415].includes(error.status)) throw error;
      }
    }
  }
  const images = new Set(gallery);
  if (images.size > 240) throw new Error('The gallery exceeds 240 images.');
  const assets = [];
  for (const image of images) {
    const local = site === 'botbooru' || site === 'aicc';
    const file = local ? await tab('art', image) : await download(image, 32);
    assets.push(await api.upload(file));
  }
  if (site === 'botbooru') {
    for (const raw of new Set(details.embedded.slice(0, 240))) {
      if (assets.length >= 240) break;
      if (!URL.canParse(raw)) continue;
      const image = new URL(raw);
      if (!['avatars.charhub.io', 'i.imgur.com', 'files.catbox.moe'].includes(image.hostname) ||
          !/\.(png|jpe?g|gif|webp)$/i.test(image.pathname)) continue;
      let file;
      try { file = await download(trustedImage(raw, image.hostname), 32, true); } catch { continue; }
      try { assets.push(await api.upload(file)); } catch (error) {
        if (![400, 413, 415].includes(error.status)) throw error;
      }
    }
  }
  if (assets.length) payload.gallery_assets = [...new Set(assets)];
  return api.save(payload);
}
