import {connect, pair, forget, info} from './client.js';
import {text} from './strings.js';
import {appearance, parseGhosttyTheme} from './theme.js';
import {buildTagIndex, mountSimilarCards, mountTagSearch} from './tagsearch.js';

const defaults = {
  enabled: false, offline: false, sites: {}, preview: true, creator: '',
  lang: 'en', theme: 'system', ghosttyTheme: null, hideTitles: false, stOrigin: ''
};
const sites = {
  botbooru: 'BotBooru', chub: 'Chub', characterhub: 'CharacterHub', aicc: 'AICharacterCards',
  character_tavern: 'Character Tavern', jannyai: 'JannyAI', wyvern: 'Wyvern'
};
const query = new URLSearchParams(location.search);
const popup = query.has('popup');
const settings = query.has('settings');
const view = query.get('view');
const presets = query.has('presets') && !settings && !view;
const size = popup ? 9 : 24;
const $ = id => document.getElementById(id);
const t = key => text(key, prefs.lang);
let prefs = {...defaults};
let api, cards, pairing;
let page = 0;
let request = 0;
// Each history entry keeps its own search, tag filters and page.
const tagSearch = presets || view || settings ? null : mountTagSearch($('tag-filters'), $('search'), resetPage, t, {
  open(tag) {
    history.pushState({nested: true}, '');
    tagSearch.select(tag);
    resetPage();
  },
  back: () => history.back(),
  canGoBack: () => (history.state?.nested || query.has('tag')) && navigation.canGoBack
}, {dialog: 'tag-explorer'});

const similar = view && !settings ? mountSimilarCards($('similar'), t, similarCardTile) : null;
const concepts = view && !settings && !popup ? mountSimilarCards($('concepts'), t, similarCardTile,
  {heading: 'similarConcepts'}) : null;

function similarCardTile(parent, card) {
  const link = add(parent, 'a', '', 'similar-card');
  link.href = `?view=${encodeURIComponent(card.id)}`;
  cover(link, card);
  return link;
}

function add(parent, tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  node.className = className;
  parent.append(node);
  return node;
}

function notice(key, setup = false) {
  $('status').textContent = key ? t(key) : '';
  $('setup').hidden = !setup;
  $('notice').hidden = !key;
}

function applyPreferences() {
  const root = document.documentElement;
  const {mode, scheme, colors, name} = appearance(prefs.theme, prefs.ghosttyTheme);
  root.lang = prefs.lang;
  root.dataset.theme = scheme ?? mode;
  root.toggleAttribute('data-ghostty', scheme !== null);
  for (const [key, value] of Object.entries(colors)) root.style.setProperty('--ghostty-' + key, value);
  root.classList.toggle('hideTitles', prefs.hideTitles);
  for (const node of document.querySelectorAll('[data-text]')) {
    node.textContent = t(node.dataset.text);
  }
  $('search').placeholder = t('search');
  tagSearch?.relabel();
  if (!settings) return;
  const form = $('preferences');
  const custom = $('ghosttyOption');
  custom.hidden = custom.disabled = name === null;
  custom.textContent = name || t('ghostty');
  for (const input of form.elements) {
    if (!input.name || (['creator', 'stOrigin'].includes(input.name) && input === document.activeElement)) continue;
    if (input.type !== 'checkbox') input.value = input.name === 'theme' ? mode : prefs[input.name];
    else if (input.name === 'sites') input.checked = prefs.sites[input.value] !== false;
    else input.checked = prefs[input.name];
  }
  form.elements.enabled.disabled = prefs.offline;
  $('sites').disabled = form.elements.preview.disabled = prefs.offline || !prefs.enabled;
  if (pairing) showPairing();
}

function showPairing() {
  if (pairing) $('token').value = '';
  $('pair').hidden = !!pairing;
  $('forget').hidden = !pairing;
  $('pairStatus').textContent = pairing
    ? `${t('paired')} · ${t('port')} ${pairing.port} · ${pairing.libraryId}` : '';
}

async function readPairing() {
  try {
    pairing = await info();
    showPairing();
  } catch {
    $('pairStatus').textContent = t('storageError');
  }
}

async function changePairing(event) {
  event.preventDefault();
  const removing = event.target === $('forget');
  const button = removing ? $('forget') : $('pair').querySelector('button');
  button.disabled = true;
  try {
    if (removing) await forget();
    else await pair($('port').valueAsNumber, $('token').value);
    await readPairing();
    (pairing ? $('forget') : $('port')).focus();
  } catch {
    $('pairStatus').textContent = t(removing ? 'storageError' : 'pairFailed');
  } finally {
    $('token').value = '';
    button.disabled = false;
  }
}

function initSettings() {
  $('origin').textContent = chrome.runtime.getURL('').slice(0, -1);
  $('pair').onsubmit = $('forget').onclick = changePairing;
  for (const [id, name] of Object.entries(sites)) {
    const label = add($('sites'), 'label');
    const input = add(label, 'input');
    input.type = 'checkbox';
    input.name = 'sites';
    input.value = id;
    add(label, 'span', name);
  }
  $('preferences').onsubmit = event => {
    event.preventDefault();
    document.activeElement.blur();
  };
  const picker = $('ghosttyFile');
  const importButton = $('ghosttyImport');
  const themeSelect = $('preferences').elements.theme;
  const themeStatus = $('ghosttyStatus');
  importButton.onclick = () => picker.click();
  picker.onchange = async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    importButton.disabled = themeSelect.disabled = true;
    themeStatus.textContent = '';
    try {
      if (file.size > 128 * 1024) {
        themeStatus.textContent = t('ghosttySize');
        return;
      }
      let colors;
      try {
        colors = parseGhosttyTheme(await file.text());
      } catch {
        themeStatus.textContent = t('ghosttyInvalid');
        return;
      }
      await chrome.storage.local.set({theme: 'ghostty', ghosttyTheme: {name: file.name.slice(0, 120), colors}});
    } catch {
      themeStatus.textContent = t('storageError');
    } finally {
      importButton.disabled = themeSelect.disabled = false;
    }
  };
  const destination = $('preferences').elements.stOrigin;
  destination.onchange = async () => {
    const raw = destination.value.trim();
    const url = URL.canParse(raw) ? new URL(raw) : null;
    if (raw && (!url || !['http:', 'https:'].includes(url.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.href !== url.origin + '/')) {
      destination.value = prefs.stOrigin;
      destination.setCustomValidity(t('dropHelp'));
      destination.reportValidity();
      return;
    }
    destination.value = url?.origin || '';
    try {
      await chrome.storage.local.set({stOrigin: destination.value});
    } catch {
      destination.value = prefs.stOrigin;
      $('saveStatus').textContent = t('storageError');
    }
  };
  $('preferences').oninput = async ({target}) => {
    if (target === destination) { destination.setCustomValidity(''); return; }
    const {name, type, value, checked} = target;
    if (!name) return;
    const next = name === 'sites' ? Object.fromEntries(Array.from($('sites').elements, site => [site.value, site.checked]))
      : type === 'checkbox' ? checked : value;
    try {
      await chrome.storage.local.set({[name]: next});
    } catch {
      applyPreferences();
      $('saveStatus').textContent = t('storageError');
    }
  };
}

async function cover(node, card) {
  node.draggable = true;
  node.ondragstart = async event => {
    if (!event.isTrusted) return;
    $('dragStatus').textContent = '';
    const nonce = crypto.randomUUID();
    event.dataTransfer.clearData();
    event.dataTransfer.setData('application/x-cabinet', nonce);
    event.dataTransfer.effectAllowed = 'copy';
    try {
      const result = await chrome.runtime.sendMessage({op: 'drag', id: card.id, nonce});
      if (result?.error || result?.ok === false) $('dragStatus').textContent = t('dragFailed');
    } catch {
      $('dragStatus').textContent = t('dragFailed');
    }
  };
  const frame = node === $('portrait') ? node : add(node, 'div', '', 'portrait');
  frame.replaceChildren();
  if (!card.cover_asset) return;
  const image = new Image();
  image.alt = '';
  image.hidden = true;
  image.draggable = false;
  frame.append(image);
  try {
    const blob = await api.asset(card.cover_asset);
    if (!image.isConnected) return;
    const url = URL.createObjectURL(blob);
    image.onload = () => {
      URL.revokeObjectURL(url);
      image.hidden = false;
    };
    image.onerror = () => URL.revokeObjectURL(url);
    image.src = url;
  } catch {
    // A missing cover leaves the cabinet placeholder visible.
  }
}

function renderPage() {
  if (!cards) return;
  const words = $('search').value.normalize('NFKC').toLowerCase().trim().split(/\s+/);
  const matches = tagSearch?.match() ?? cards.filter(card => {
    const title = (card.title || '').normalize('NFKC').toLowerCase();
    return words.every(word => title.includes(word));
  });
  const pages = Math.ceil(matches.length / size);
  page = Math.max(0, Math.min(page, pages - 1));
  $('count').textContent = matches.length;
  const visible = new Map(Array.from($('cards').children, link => [link.dataset.id, link]));
  const grid = document.createDocumentFragment();
  for (const card of matches.slice(page * size, (page + 1) * size)) {
    const id = String(card.id);
    if (visible.has(id)) {
      grid.append(visible.get(id));
      continue;
    }
    if (presets) {
      const button = add(grid, 'button');
      button.dataset.id = id;
      add(button, 'strong', card.title || t('untitled'));
      add(button, 'small', `${sites[card.source.site]} · ${t('downloadJSON')}`);
      button.onclick = () => download(card, button);
      continue;
    }
    const link = add(grid, 'a');
    link.dataset.id = id;
    link.href = `?view=${encodeURIComponent(id)}`;
    if (popup) link.target = '_blank';
    cover(link, card);
    add(link, 'span', card.title || t('untitled'));
  }
  $('cards').replaceChildren(grid);
  $('prev').disabled = page === 0;
  $('next').disabled = page + 1 >= pages;
  $('page').textContent = `${page + 1} / ${pages}`;
  $('page').parentElement.hidden = pages < 2;
  if (tagSearch) history.replaceState({...tagSearch.state, page, nested: history.state?.nested}, '');
  notice(matches.length ? '' : cards.length ? (tagSearch?.active ? 'noTagResults' : 'noMatch') : presets ? 'emptyPresets' : 'empty');
}

function turn(delta) {
  page += delta;
  renderPage();
  $('cards').firstElementChild?.focus();
  window.scrollTo(0, 0);
}

async function download(card, button = $('download')) {
  const status = presets ? $('dragStatus') : $('downloadStatus');
  button.disabled = true;
  status.textContent = '';
  try {
    const blob = presets ? await api.preset(card.id) : await api.png(card.id, prefs.creator || undefined);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${(card.title || t('untitled')).replace(/[\\/:*?"<>|]/g, '_')}.${presets ? 'json' : 'png'}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch {
    status.textContent = t(presets ? 'presetFailed' : 'downloadFailed');
  } finally {
    button.disabled = false;
  }
}

function chips(parent, values, linked = false) {
  for (const item of [values].flat()) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const chip = add(parent, linked ? 'a' : 'span', item);
    if (linked) chip.href = '?tag=' + encodeURIComponent(item);
  }
}

function otherFields(parent, fields) {
  const extra = Object.entries(fields).filter(([, value]) => value != null && value !== '');
  if (!extra.length) return;
  const details = add(parent, 'details');
  add(details, 'summary', t('other'));
  add(details, 'pre', JSON.stringify(Object.fromEntries(extra), null, 2));
}

function lorebook(parent, book) {
  const {name, description, entries, ...extra} = book;
  const section = add(parent, 'section');
  add(section, 'h2', t('character_book'));
  if (name) add(section, 'h3', name);
  if (description) add(section, 'p', description);
  Object.values(entries ?? {}).forEach((entry, index) => {
    const {name, comment, keys, content, ...fields} = entry ?? {};
    const details = add(section, 'details');
    add(details, 'summary', name || comment || `${t('entry')} ${index + 1}`);
    if (name && comment) add(details, 'p', comment);
    chips(add(details, 'div', '', 'chips'), keys);
    add(details, 'p', content);
    otherFields(details, fields);
  });
  otherFields(section, extra);
}

function renderCard(card) {
  const {tags, character_book, ...fields} = card.document.data ?? card.document;
  for (const [legacy, key] of Object.entries({
    char_name: 'name', char_persona: 'description', char_greeting: 'first_mes',
    world_scenario: 'scenario', example_dialogue: 'mes_example'
  })) {
    if (!fields[key] && fields[legacy]) {
      fields[key] = fields[legacy];
      delete fields[legacy];
    }
  }
  const title = card.title || fields.name || t('untitled');
  document.title = `${title} · Character Cabinet`;
  $('title').textContent = title;
  $('tags').replaceChildren();
  chips($('tags'), tags, Array.isArray(tags));
  cover($('portrait'), card);
  $('download').onclick = () => download(card);
  const body = $('fields');
  body.replaceChildren();
  fields.privateNote = card.metadata?.privateNote;
  for (const key of ['name', 'nickname', 'description', 'personality', 'scenario', 'first_mes',
    'alternate_greetings', 'group_only_greetings', 'mes_example', 'creator_notes', 'system_prompt',
    'post_history_instructions', 'creator', 'character_version', 'privateNote']) {
    const value = fields[key];
    delete fields[key];
    if (!value || (key === 'name' && value === title) || (Array.isArray(value) && !value.length)) continue;
    const section = add(body, 'section');
    add(section, 'h2', t(key));
    if (Array.isArray(value)) {
      const list = add(section, 'ol');
      for (const item of value) add(list, 'li', item);
    } else add(section, 'p', value);
  }
  if (character_book) lorebook(body, character_book);
  otherFields(body, fields);
  $('view').hidden = false;
}

// The preview is already on screen. It stays usable if the summaries cannot load.
async function loadSimilar(client, current) {
  const summaries = await client.list().catch(() => []);
  if (current === request) similar.show(buildTagIndex(summaries).similar(view));
}

async function loadConcepts(client, current) {
  const matches = await client.concepts(view).catch(() => []);
  if (current === request) concepts.show(matches.map(card => ({card})));
}

async function refresh() {
  const current = ++request;
  cards = null;
  similar?.show([]);
  concepts?.show([]);
  tagSearch?.setLoading(true);
  $('dragStatus').textContent = '';
  $('portrait').replaceChildren();
  $('cards').replaceChildren();
  $('count').textContent = '';
  $('page').parentElement.hidden = $('view').hidden = true;
  notice('loading');
  try {
    const paired = await info();
    if (current !== request) return;
    if (!paired) return notice('unpaired', true);
    const client = await connect();
    const result = view ? await client.card(view) : await client.list(presets);
    if (current !== request) return;
    api = client;
    notice('');
    if (view) {
      renderCard(result);
      void loadSimilar(client, current);
      if (concepts) void loadConcepts(client, current);
    } else {
      cards = result;
      tagSearch?.setCards(cards);
      renderPage();
    }
  } catch {
    if (current === request) notice(view ? 'missing' : 'unavailable', true);
  }
}

if (presets) {
  $('collectionTitle').dataset.text = 'presets';
  $('cards').className = 'presets';
}
if (popup) {
  document.documentElement.classList.add('popup');
  $('home').dataset.text = 'open';
  for (const link of document.links) link.target = '_blank';
} else {
  $(settings ? 'settingsLink' : presets ? 'presetsLink' : 'home').setAttribute('aria-current', settings || !view ? 'page' : 'location');
}
if (settings) initSettings();
function resetPage() {
  page = 0;
  renderPage();
}
function restore(state) {
  page = state?.page ?? 0;
  if (state?.filters) tagSearch.restore(state);
  else tagSearch.select(query.get('tag') ?? '');
}
if (tagSearch) {
  restore(history.state);
  addEventListener('popstate', event => {
    restore(event.state);
    renderPage();
  });
}
$('search').oninput = resetPage;
$('prev').onclick = () => turn(-1);
$('next').onclick = () => turn(1);
$('refresh').onclick = refresh;

try {
  prefs = await chrome.storage.local.get(defaults);
  applyPreferences();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const keys = Object.keys(changes).filter(key => Object.hasOwn(defaults, key));
    for (const key of keys) prefs[key] = changes[key].newValue ?? defaults[key];
    if (keys.length) applyPreferences();
    if (settings && changes.pairingChanged) readPairing();
    if (!settings && (changes.revision || changes.lang)) refresh();
  });
  if (settings) {
    $('settings').hidden = false;
    await readPairing();
  } else {
    $('library').hidden = !!view;
    refresh();
  }
} catch {
  applyPreferences();
  notice('storageError');
}
