import { connect } from './client.js';
import { route, saveCard, saveDocument } from './sites.js';

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
});

// Chromium serializes extension messages as JSON. Pull one bounded slice at a time.
function fromTab(sender, page, ticket) {
  const ask = async (kind, image, offset) => {
    const answer = await chrome.tabs.sendMessage(sender.tab.id, { ticket, page, kind, image, offset }, {
      documentId: sender.documentId
    });
    if (!answer || answer.error) throw new Error(answer?.error || 'Refresh the page.');
    return answer;
  };
  return async (kind, image) => {
    if (kind === 'data' || kind === 'details') return (await ask(kind)).data;
    const parts = [];
    let size = 0;
    const max = (kind === 'png' ? 256 : kind === 'lorebook' ? 4 : 32) * 1024 * 1024;
    do {
      const { chunk, done } = await ask(kind, image, size);
      if (typeof chunk !== 'string' || !chunk.length || chunk.length > 512 * 1024) throw new Error('Invalid download slice.');
      const bytes = Uint8Array.fromBase64(chunk);
      size += bytes.length;
      if (size > max) throw new Error('Download too large.');
      parts.push(bytes);
      if (done) return new Blob(parts);
    } while (size < max);
    throw new Error('Incomplete download.');
  };
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
let drag;
let transfer;

async function sendPNG(message, sender) {
  const { hostname, protocol, origin } = new URL(sender.url);
  const { stOrigin, creator } = await chrome.storage.local.get(['stOrigin', 'creator']);
  if (origin !== stOrigin || !['localhost', '127.0.0.1', '[::1]'].includes(hostname) || !['http:', 'https:'].includes(protocol)) {
    throw new Error('Choose the exact local SillyTavern origin in Settings.');
  }
  if (message.offset === 0) {
    if (!drag || drag.until < Date.now() || message.nonce !== drag.nonce) throw new Error('Expired drag.');
    const { id, nonce } = drag;
    drag = null;
    const file = await (await connect()).png(id, creator || undefined);
    if (file.size > 272 * 1024 * 1024) throw new Error('Export too large.');
    const current = { nonce, file, documentId: sender.documentId, offset: 0 };
    transfer = current;
    setTimeout(() => { if (transfer === current) transfer = null; }, 120000);
  }
  if (!transfer || transfer.documentId !== sender.documentId || transfer.nonce !== message.nonce || transfer.offset !== message.offset) {
    throw new Error('Invalid drop.');
  }
  const { file, offset } = transfer;
  const piece = file.slice(offset, offset + 384 * 1024);
  transfer.offset += piece.size;
  const done = transfer.offset === file.size;
  if (done) transfer = null;
  return { chunk: (await piece.bytes()).toBase64(), done };
}

async function handle(message, sender) {
  if (sender.id !== chrome.runtime.id || !sender.url) throw new Error('Unknown source.');
  if (message.op === 'drag') {
    if (sender.url.split('?')[0] !== chrome.runtime.getURL('index.html') || !uuid.test(message.nonce) ||
        !/^[\w-]{1,128}$/.test(message.id)) throw new Error('Invalid drag.');
    drag = { nonce: message.nonce, id: message.id, until: Date.now() + 60000 };
    return {};
  }
  if (!sender.tab || sender.frameId !== 0 || !sender.documentId) throw new Error('Expected a browser tab.');
  if (message.op === 'drop') return sendPNG(message, sender);
  // Chromium can retain the original document URL after history.pushState.
  // Authenticate the origin, then check the live path in the same top-level document.
  const page = route(message.url);
  const prefs = await chrome.storage.local.get(['offline', 'enabled', 'sites', 'preview', 'lang']);
  const enabled = page && page.url === message.url && new URL(page.url).origin === new URL(sender.url).origin &&
    prefs.enabled === true && !prefs.offline && prefs.sites?.[page.site] !== false;
  if (message.op === 'options') return { site: enabled ? page.site : null, kind: page?.kind, lang: prefs.lang };
  if (message.op !== 'save' || !enabled || !uuid.test(message.ticket)) throw new Error('Import disabled or page changed.');
  const tab = fromTab(sender, page, message.ticket);
  const details = await tab('details');
  const api = await connect();
  const result = page.kind === 'card' ? await saveCard(api, page, details, tab) : await saveDocument(api, page, tab);
  // Never report a failed import because opening a preview failed after the commit.
  await chrome.storage.local.set({ revision: crypto.randomUUID() }).catch(() => {});
  if (result.card_id && !result.duplicate && prefs.preview !== false) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('index.html?view=' + result.card_id) }).catch(() => {});
  }
  return { duplicate: result.duplicate };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  handle(message, sender).then(reply, error => reply({ error: error.message }));
  return true;
});
