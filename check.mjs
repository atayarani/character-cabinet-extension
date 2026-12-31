// Run with Node 26+. Every request below uses an in-memory fixture.
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { client } from './extension/client.js';
import { route, saveCard, saveDocument } from './extension/sites.js';
import { text } from './extension/strings.js';
import { appearanceStorage, appearanceLabels, mountTheme, roles } from './extension/theme.js';
import { parseGhosttyTheme, restoreAppearanceState } from './extension/ghostty.js';
import { buildTagIndex } from './extension/tagsearch.js';

const dir = new URL('./extension/', import.meta.url);
const read = file => readFileSync(new URL(file, dir), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions, ['storage']);
for (const field of ['key', 'update_url', 'externally_connectable', 'web_accessible_resources']) assert.ok(!(field in manifest));
for (const pattern of [...manifest.host_permissions, ...manifest.content_scripts.flatMap(c => c.matches)]) {
  assert.match(pattern, /^https?:\/\/[\w.-]+\/\*$|^https?:\/\/\[::1\]\/\*$/);
  if (pattern.startsWith('http:')) assert.match(pattern, /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])\//);
}
const files = readdirSync(dir);
for (const file of files) {
  assert.match(file, /^(?:[a-z]+\.(?:js|html|css)|manifest\.json|mark(?:16|48|128)\.png)$/);
  if (file.endsWith('.js')) assert.doesNotMatch(read(file), /\.innerHTML\s*=|\beval\(|\bnew Function\(/);
}
for (const [size, path] of Object.entries(manifest.icons)) {
  const png = readFileSync(new URL(path, dir));
  assert.equal(png.readUInt32BE(16), Number(size));
  assert.equal(png.readUInt32BE(20), Number(size));
}
const pageLabels = Array.from(read('index.html').matchAll(/data-text="(\w+)"/g), ([, key]) => key);
const tagLabels = ['tagFilters', 'searchTags', 'tagAction', 'includeTag', 'excludeTag', 'tagSuggestions',
  'noTagsMatch', 'moreTags', 'removeTag', 'clearTags', 'noTagResults', 'back', 'close', 'exploreTags',
  'sortTags', 'popularTags', 'nameTags', 'oftenTogether', 'singleTags', 'similarCards', 'similarConcepts', 'showMore', 'sharedTags', 'untitled'];
for (const lang of ['en', 'ja', 'ru', 'zh-CN', 'zh-TW']) assert.ok(text('singleTags', lang).includes('{count}'));
for (const [, key] of read('tagsearch.js').matchAll(/\btext\('(\w+)'\)/g)) assert.ok(tagLabels.includes(key), key);
for (const key of [...pageLabels, ...tagLabels]) {
  for (const lang of ['en', 'ja', 'ru', 'zh-CN', 'zh-TW']) assert.notEqual(text(key, lang), key);
}

const colors = Object.fromEntries(Object.entries(parseGhosttyTheme(`# Ghostty theme
background = #1a1b26
foreground = C0CAF5
cursor-color = #1a1b26
palette = 0x04=#7aa2f7
selection-background = #33467c
selection-foreground = cell-foreground`)).filter(([key]) => roles.includes(key)));
assert.deepEqual(colors, {
  background: '#1a1b26', foreground: '#c0caf5', accent: '#7aa2f7', 'accent-text': '#000000',
  'selection-bg': '#33467c', 'selection-fg': '#c0caf5'
});
const savedTheme = JSON.parse(JSON.stringify({name: 'Theme Without Extension', colors}));
for (const mode of ['light', 'dark', 'system', 'ghostty']) {
  const state = restoreAppearanceState({mode, theme: savedTheme}, {roles});
  assert.equal(state.mode, mode);
  assert.equal(state.themes[0].name, savedTheme.name);
}
assert.throws(() => parseGhosttyTheme('background = #000000\nforeground = invalid'), /Invalid Ghostty theme colors/);
let savedPrefs = {theme: 'dark', ghosttyTheme: savedTheme};
const storage = appearanceStorage({
  get: async () => savedPrefs,
  set: async values => { savedPrefs = {...savedPrefs, ...values}; }
});
assert.deepEqual(await storage.get(), {mode: 'dark', theme: savedTheme});
await storage.set({mode: 'ghostty', active: 'theme without extension', themes: [savedTheme]});
assert.equal(savedPrefs.ghosttyTheme, null);
assert.deepEqual(await storage.get(), {mode: 'ghostty', active: 'theme without extension', themes: [savedTheme]});
const readFailure = new Error('Storage read failed');
await assert.rejects(appearanceStorage({get: async () => { throw readFailure; }}).get(), error => error === readFailure);
await assert.rejects(appearanceStorage({get: () => { throw readFailure; }}).get(), error => error === readFailure);
for (const lang of ['en', 'ja', 'ru', 'zh-CN', 'zh-TW']) {
  const labels = appearanceLabels(() => lang);
  for (const key of ['system', 'light', 'dark', 'group', 'remove', 'tooLarge', 'invalid', 'readError', 'storageReadError', 'saveError']) {
    assert.ok(labels[key](), `${lang}: ${key}`);
  }
  assert.equal(labels.storageReadError(), text('ghosttyStorageReadError', lang));
  if (lang !== 'en') assert.notEqual(labels.storageReadError(), text('ghosttyStorageReadError', 'en'));
  for (const key of ['importedOne', 'importedMany', 'skipped', 'removed', 'tooMany']) {
    assert.doesNotMatch(labels[key]('A', 'B'), /\{\w+\}/);
  }
}

// Exercise the extension adapter with the shared controller and an in-memory storage fixture.
class ThemeElement {
  constructor() { this.children = []; this.listeners = {}; this.value = ''; }
  append(child) { this.children.push(child); }
  replaceChildren() { this.children = []; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  dispatch(type) { return this.listeners[type]?.(); }
  click() {}
}
let themePrefs = {theme: 'light', ghosttyTheme: savedTheme};
let failThemeRead = false;
globalThis.chrome = {storage: {local: {
  get: async () => {
    if (failThemeRead) throw readFailure;
    return structuredClone(themePrefs);
  },
  set: async values => { Object.assign(themePrefs, structuredClone(values)); }
}}};
const root = {dataset: {}, style: {setProperty() {}, removeProperty() {}}};
const doc = {documentElement: root, createElement: () => new ThemeElement()};
const select = new ThemeElement(), fileInput = new ThemeElement(), importButton = new ThemeElement(),
  removeButton = new ThemeElement(), status = new ThemeElement();
let language = 'en';
const controller = mountTheme({doc, select, fileInput, importButton, removeButton, status,
  labels: appearanceLabels(() => language)});
await controller.reload();
assert.equal(root.dataset.theme, 'light');
assert.equal(controller.state().themes.length, 1);
fileInput.files = ['dark', 'other'].map(name => ({name, size: 25,
  text: async () => 'background=000000\nforeground=ffffff'}));
await fileInput.dispatch('change');
assert.equal(themePrefs.ghosttyThemes.length, 3);
assert.equal(select.value, 'ghostty:dark');
assert.equal(root.dataset.ghostty, 'dark');
language = 'ja'; controller.relabel();
assert.equal(select.children[3].label, text('ghosttyThemes', 'ja'));
await removeButton.dispatch('click');
assert.equal(root.dataset.theme, 'system');
assert.equal(themePrefs.ghosttyThemes.length, 2);
themePrefs.theme = 'dark';
await controller.reload();
assert.equal(root.dataset.theme, 'dark');
const beforeReadFailure = controller.state();
failThemeRead = true;
await controller.reload();
assert.deepEqual(controller.state(), beforeReadFailure);
assert.equal(root.dataset.theme, 'dark');
assert.equal(status.textContent, text('ghosttyStorageReadError', 'ja'));
assert.equal(select.disabled, true);
assert.equal(importButton.disabled, true);
assert.equal(removeButton.disabled, true);
failThemeRead = false;
await controller.reload();
assert.equal(status.textContent, '');
assert.equal(select.disabled, false);
assert.deepEqual(controller.state(), beforeReadFailure);

const id = 'a'.repeat(32);
const token = 't'.repeat(43);
const options = { token, port: 8765, libraryId: id };
const api = client(options);
const hash = 'b'.repeat(64);
const png = new Blob([Uint8Array.fromHex('89504e470d0a1a0a')]);
const calls = [];
globalThis.location = { origin: 'chrome-extension://test' };
let server = id, payload, chubCapability = 1, documentCapability = 1, uploadedJSON;
const conceptCards = [{id: 'concept-match', title: 'Concept match', tags: ['Concept'], cover_asset: hash}];
let conceptResponse = conceptCards;
const book = '{ "name":"Atlas", "entries":{"0":{"id":9007199254740993}} }\n';
const preset = '{"name":"Example","definition":{"config":{"seed":9007199254740993,"temperature":0.7}}}';
const chubData = { definition: { name: 'Example', first_message: 'Hello', alternate_greetings: ['Hi'] }, topics: ['demo'] };
const reply = body => Response.json(body, { headers: { 'X-CCM-Library-ID': server } });
globalThis.fetch = async (href, init) => {
  const url = new URL(href);
  calls.push(url.href);
  assert.equal(init.redirect, 'error');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
  if (url.origin === 'http://127.0.0.1:8766') {
    assert.equal(init.headers, undefined);
    return new Response('unrelated local service');
  }
  if (url.origin === 'http://127.0.0.1:8765') {
    if (!init.headers && url.pathname === '/v1/health') {
      assert.equal(init.method, 'OPTIONS');
      return new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Origin': location.origin, 'Access-Control-Allow-Headers': 'X-CCM-Library-ID'
      } });
    }
    assert.equal(init.headers.Authorization, 'Bearer ' + token);
    const pin = init.headers['X-CCM-Library-ID'];
    if (url.pathname !== '/v1/health') assert.equal(pin, id);
    if (url.pathname === '/v1/health') return reply({ ardia_library: 1, ardia_site_processing: 1, ardia_png_export: 1, site_gallery: 1, site_documents: documentCapability, chub_site_data: chubCapability });
    if (url.pathname === '/v1/cards') return reply(url.searchParams.get('offset') === '0'
      ? Array.from({ length: 200 }, (_, i) => ({ id: `c${i}` })) : [{ id: 'last', tags: ['Ｄark Fantasy', 'dark fantasy'] }]);
    if (url.pathname === '/v1/cards/demo') return reply({ document: { data: {} }, lorebook: { id: 'sample', revision: 3 } });
    if (url.pathname === '/v1/cards/demo/concepts') {
      assert.equal(init.method, 'GET');
      return conceptResponse === undefined ? new Response(null, {status: 404}) : reply(conceptResponse);
    }
    if (url.pathname === '/v1/lorebooks/sample' && url.search === '?revision=3') return reply({ document: { name: 'pinned' } });
    if (url.pathname === '/v1/presets') return reply([{ id: hash, title: 'Example', source: {site: 'chub'} }]);
    if (url.pathname === '/v1/assets/' + hash) return new Response(preset, {headers: {
      'X-CCM-Library-ID': server, 'Content-Type': 'application/json'
    }});
    if (url.pathname === '/v1/site-documents') {
      payload = JSON.parse(init.body);
      return reply({ id: payload.kind === 'preset' ? hash : 'atlas', duplicate: true });
    }
    if (url.pathname === '/v1/site-imports') {
      payload = JSON.parse(init.body);
      return reply({ card_id: 'saved', duplicate: false });
    }
    if (['/v1/site-covers', '/v1/assets'].includes(url.pathname)) {
      assert.ok(init.body.size);
      if (init.body.type === 'application/json') {
        assert.equal(url.pathname, '/v1/assets');
        uploadedJSON = await init.body.text();
      } else if (url.pathname === '/v1/assets') assert.deepEqual(await init.body.bytes(), await png.bytes());
      return reply({ sha256: hash });
    }
  } else {
    assert.equal(init.headers, undefined);
    assert.ok(manifest.host_permissions.includes(url.origin + '/*'));
    if (url.host === 'api.chub.ai' && url.pathname.startsWith('/api/lorebooks/')) {
      return Response.json({ node: { id: 18, definition: {embedded_lorebook: {entries: []}} } });
    }
    if (url.href === 'https://api.chub.ai/api/v4/projects/18/repository/files/raw%252Fsillytavern_raw.json/raw') return new Response(book);
    if (url.host === 'api.chub.ai' && url.pathname.startsWith('/api/presets/')) {
      return new Response(`{"node":{"id":18,"definition":${preset}}}`);
    }
    if (url.host === 'api.chub.ai') return Response.json({ node: { id: 17, fullPath: 'author/name', hasGallery: true, ...chubData } });
    if (url.host === 'ro.chub.ai') return Response.json({ page: 1, count: 1, nodes: [{ primary_image_path: 'https://avatars.charhub.io/art/image.png' }] });
    if (url.host === 'character-tavern.com') return Response.json(url.pathname.endsWith('author/name') ? { card: { id: 1 } } : ['extra']);
    if (url.host === 'api.wyvern.chat') return Response.json(url.pathname.endsWith('/gallery')
      ? [{ imageURL: 'https://imagedelivery.net/Dv4koOwHQU3XnXLqtl0aVQ/example/image' }] : { name: 'example' });
    return new Response(png, { headers: { 'Content-Type': 'image/png' } });
  }
  throw new Error(`Unexpected request: ${url.pathname}`);
};

assert.throws(() => client({ ...options, port: '8765@other' }));
assert.throws(() => client({ ...options, token: 'invalid' }));
assert.throws(() => api.png('../other'));
assert.throws(() => api.asset('bad'));
assert.equal(calls.length, 0);
await assert.rejects(client({ ...options, port: 8766 }).check(), /Unexpected service/);
assert.equal(calls.length, 1);
assert.equal((await client({ port: 8765, token }).check()).libraryId, id);
const summaries = await api.list();
assert.equal(summaries.length, 201);
const tagIndex = buildTagIndex(summaries);
const noFilters = new Map();
assert.deepEqual(tagIndex.suggest(tagIndex.match('', noFilters), 'fantasy', noFilters),
  [{key: 'dark fantasy', label: 'Ｄark Fantasy', count: 1}]);
assert.deepEqual(tagIndex.list('', 'count'), {tags: [], hidden: 1});
assert.equal(tagIndex.list('dark', 'name').tags[0].count, 1);
assert.equal((await api.card('demo')).document.data.character_book.name, 'pinned');
server = 'e'.repeat(32);
await assert.rejects(api.list(), /paired library/);
await assert.rejects(api.concepts('demo'), /paired library/);
server = id;
assert.deepEqual(await api.concepts('demo'), conceptCards);
await assert.rejects(api.concepts('../demo'), /Invalid record ID/);
conceptResponse = [{id: 'bad/path', title: 'Invalid card'}];
await assert.rejects(api.concepts('demo'), /Invalid record ID/);
conceptResponse = [];
assert.deepEqual(await api.concepts('demo'), []);
conceptResponse = undefined;
await assert.rejects(api.concepts('demo'), {status: 404});
assert.ok((await api.card('demo')).document.data.character_book);

// Run the preview controller without a browser or a live library.
assert.match(read('index.html'), /<details id="concepts" hidden>/);
const ui = read('ui.js').replace(/^import .*;$/gm, '');
const tick = () => new Promise(resolve => setImmediate(resolve));
for (const popup of [false, true]) {
  const nodes = new Map(), conceptCalls = [], themeCalls = [];
  let storageChanged;
  const element = key => {
    if (!nodes.has(key)) nodes.set(key, {parentElement: {}, dataset: {}, elements: {}, replaceChildren() {}, setAttribute() {}});
    return nodes.get(key);
  };
  const refresh = await runInNewContext(`(async () => {${ui}\nreturn refresh;})()`, {
    URLSearchParams, text, appearanceLabels, mountTheme: () => ({
      relabel() { themeCalls.push('relabel'); }, reload() { themeCalls.push('reload'); }
    }), buildTagIndex,
    location: {search: '?view=demo' + (popup ? '&popup' : '')},
    document: {
      links: [], querySelectorAll: () => [], getElementById: element,
      documentElement: {dataset: {}, style: {setProperty() {}}, toggleAttribute() {}, classList: {add() {}, toggle() {}}},
    },
    chrome: {storage: {local: {get: async defaults => defaults}, onChanged: {addListener(listener) { storageChanged = listener; }}}},
    info: async () => options,
    connect: async () => ({
      card: async () => ({id: 'demo', title: 'Preview', document: {}}),
      list: async () => [],
      concepts: requestedId => {
        assert.equal(element('view').hidden, false);
        assert.equal(requestedId, 'demo');
        return new Promise((resolve, reject) => conceptCalls.push({resolve, reject}));
      },
    }),
    mountSimilarCards: (root, t, tile, labels) => ({show: matches => {
      root.matches = Array.from(matches, ({card}) => card);
      root.heading = t(labels?.heading ?? 'similarCards');
    }}),
  });
  await tick();
  themeCalls.length = 0;
  storageChanged({lang: {newValue: 'ja'}, ghosttyThemes: {newValue: []}}, 'sync');
  assert.deepEqual(themeCalls, []);
  storageChanged({theme: {newValue: 'dark'}, ghosttyThemes: {newValue: []}}, 'local');
  assert.deepEqual(themeCalls, ['relabel', 'reload']);
  if (popup) {
    assert.equal(conceptCalls.length, 0);
    continue;
  }
  const concepts = element('concepts');
  assert.equal(concepts.heading, 'Similar concepts');
  assert.deepEqual(concepts.matches, []);
  await refresh();
  conceptCalls[1].resolve(conceptCards);
  await tick();
  conceptCalls[0].resolve([]);
  await tick();
  assert.deepEqual(concepts.matches, conceptCards);
  await refresh();
  conceptCalls[2].reject(Object.assign(new Error('Older companion'), {status: 404}));
  await tick();
  assert.deepEqual(concepts.matches, []);
  assert.equal(element('view').hidden, false);
}

for (const url of ['http://botbooru.com/character/7', 'https://botbooru.com:8080/character/7',
  'https://chub.ai.evil.invalid/characters/1', 'https://user@chub.ai/characters/1',
  'https://www.chub.ai/characters/a/%2F', 'https://chub.ai/characters/%25/xyz',
  'https://chub.ai/lorebooks', 'https://chub.ai/presets/author/slug/edit', 'https://characterhub.org/presets/a/%2f',
  'https://botbooru.com/lorebook/0', 'https://botbooru.com/preset/17', 'https://botbooru.com/lorebooks',
  'https://botbooru.com/q/7', 'https://botbooru.com/character/0', 'https://aicharactercards.com/cards/abc']) {
  assert.equal(route(url), null, url);
}
const examples = {
  botbooru: 'botbooru.com/character/7', aicc: 'aicharactercards.com/cards/33',
  chub: 'chub.ai/characters/author/name', characterhub: 'www.characterhub.org/characters/17',
  jannyai: 'jannyai.com/characters/00000000-0000-0000-0000-000000000001_example',
  character_tavern: 'character-tavern.com/character/author/name', wyvern: 'app.wyvern.chat/profiles/author/characters/demo'
};
const tab = async kind => kind === 'data' ? { name: 'example', avatar: 'cover.png' } : png;
for (const [site, path] of Object.entries(examples)) {
  const page = route('https://' + path + '?discard=1#private');
  assert.equal(page.site, site);
  assert.ok(manifest.content_scripts[0].matches.includes(new URL(page.url).origin + '/*'));
  const details = { links: ['http://localhost/bad.png', 'https://cards.character-tavern.com/other/card.png'], gallery: ['a'], embedded: ['https://i.imgur.com/valid.png', 'https://evil.invalid/x.jpg'] };
  const result = await saveCard(api, page, details, tab);
  assert.equal(result.card_id, 'saved');
  assert.equal(payload.source.url, 'https://' + path);
  assert.equal(payload.source.site, site);
  if (site === 'botbooru') assert.equal(payload.source.remote_id, '7');
  if (site === 'chub' || site === 'characterhub') assert.deepEqual(payload.site_data, chubData);
  if (site === 'character_tavern') assert.deepEqual(payload.site_data.alternate_greetings, ['extra']);
  if (site === 'jannyai') assert.equal(payload.cover_asset, hash);
  if (!['wyvern', 'jannyai'].includes(site)) assert.equal(payload.asset, hash);
  if (!['character_tavern', 'jannyai'].includes(site)) assert.deepEqual(payload.gallery_assets, [hash]);
}
chubCapability = undefined;
await saveCard(api, route('https://' + examples.chub), {}, tab);
assert.equal(payload.site_data, undefined);
assert.equal(payload.asset, hash);
assert.ok(calls.includes('https://i.imgur.com/valid.png'));
assert.ok(!calls.some(url => url.includes('evil.invalid') || url.includes('localhost') || url.includes('/other/card.png')));
const page = route('https://botbooru.com/character/7');
// BotBooru's "original pic" can be a text link, even on a page without a mini-gallery.
const original = 'https://files.catbox.moe/original.png';
let click, readTab, details;
const element = {
  style: {}, remove() {}, append() {}, attachShadow() { return this; },
  addEventListener(event, fn) { if (event === 'click') click = fn; }
};
runInNewContext(read('save.js'), {
  URL, crypto, AbortController, location: new URL(page.url), setInterval() {},
  document: {
    createElement: () => element, documentElement: element,
    querySelectorAll(selector) {
      if (!selector.includes('#post-creator-notes-readonly') || !selector.includes('a[href]')) return [];
      return [{href: 'https://strawpoll.com/example'}, {href: original}, {href: original}, {href: 'https://evil.invalid/link.png'}];
    }
  },
  chrome: {
    storage: {onChanged: {addListener() {}}},
    runtime: {
      id: 'test', onMessage: {addListener(fn) { readTab = fn; }},
      async sendMessage(message) {
        if (message.op === 'options') return {...page, lang: 'en'};
        details = await new Promise(resolve => readTab({...message, page, kind: 'details'}, {id: 'test'}, r => resolve(r.data)));
        return {duplicate: false};
      }
    }
  }
});
await new Promise(resolve => setImmediate(resolve));
await click({isTrusted: true});
assert.deepEqual([...details.embedded], [original, 'https://evil.invalid/link.png']);
await saveCard(api, page, details, tab);
assert.deepEqual(payload.gallery_assets, [hash]);
assert.equal(calls.filter(url => url === original).length, 1);
assert.ok(!calls.some(url => /strawpoll|evil\.invalid/.test(url)));
await assert.rejects(saveCard(api, page, {}, async () => new Blob(['HTML'])), /PNG/);
await assert.rejects(saveCard(api, page, { gallery: Array.from({ length: 241 }, (_, i) => i) }, tab), /240/);
for (const [site, kind, path] of [
  ['chub', 'lorebook', 'chub.ai/lorebooks/author/atlas'],
  ['characterhub', 'lorebook', 'www.characterhub.org/lorebooks/18/'],
  ['botbooru', 'lorebook', 'botbooru.com/lorebook/18'],
  ['chub', 'preset', 'chub.ai/presets/18'],
  ['characterhub', 'preset', 'characterhub.org/presets/author/demo']
]) {
  const url = 'https://' + path;
  const item = route(url + '?private=1#discard');
  assert.equal(item.kind, kind);
  uploadedJSON = null;
  const saved = await saveDocument(api, item, async action => {
    assert.equal(site, 'botbooru');
    assert.equal(action, 'lorebook');
    return new Blob([book]);
  });
  assert.equal(saved.duplicate, true);
  assert.equal(uploadedJSON, kind === 'lorebook' ? book : preset);
  assert.deepEqual(payload, { kind, source: { site, url, remote_id: '18' }, asset: hash });
}
assert.equal((await api.list(true))[0].id, hash);
assert.equal(await (await api.preset(hash)).text(), preset);
const bookPage = route('https://botbooru.com/lorebook/18');
await assert.rejects(saveDocument(api, bookPage, async () => new Blob(['{}'])), /Invalid lorebook/);
documentCapability = undefined;
await assert.rejects(saveDocument(api, bookPage, () => assert.fail('must check capabilities before download')), /Update/);
documentCapability = 1;
// Exercise the real message handler. Rejected requests must never contact a site or the companion.
let handler;
const prefs = { enabled: true };
globalThis.chrome = {
  runtime: {
    id: 'test', getURL: path => location.origin + '/' + path,
    onInstalled: { addListener() {} }, onMessage: { addListener(fn) { handler = fn; } }
  },
  storage: { local: { get: async () => prefs } }
};
await import('./extension/worker.js');
const send = (url, message, frameId = 0) => new Promise(resolve => {
  handler(message, { id: 'test', frameId, documentId: 'test-page', tab: { id: 1 }, url }, resolve);
});
const before = calls.length;
const nonce = crypto.randomUUID();
const drag = { op: 'drag', nonce, id: 'card' };
const drop = { op: 'drop', nonce, offset: 0 };
assert.ok((await send(page.url, drag)).error);
assert.ok(!(await send(location.origin + '/index.html?popup', drag)).error);
const origin = 'http://localhost:8000';
assert.match((await send(origin, drop)).error, /origin/);
prefs.stOrigin = origin;
for (const wrong of ['http://localhost:8123', 'https://localhost:8000', 'http://127.0.0.1:8000']) {
  assert.match((await send(wrong, drop)).error, /origin/);
}
const save = { op: 'save', url: page.url, ticket: nonce };
assert.ok((await send('https://chub.ai/characters/123', save)).error);
assert.ok((await send(page.url, save, 1)).error);
const spa = await send('https://botbooru.com/', { op: 'options', url: page.url });
assert.equal(spa.site, 'botbooru');
const bookOptions = await send(page.url, {op: 'options', url: bookPage.url});
assert.equal(bookOptions.kind, 'lorebook');
prefs.sites = { botbooru: false };
assert.equal((await send(page.url, {op: 'options', url: bookPage.url})).site, null);
prefs.sites = {};
prefs.offline = true;
assert.equal((await send(page.url, {op: 'options', url: bookPage.url})).site, null);
assert.ok((await send(page.url, save)).error);
assert.equal(calls.length, before);
console.log('Passed: package, pairing, pagination, similar concepts, pinned lorebook, standalone books, presets, seven site fixtures, worker boundaries and rejection cases.');
