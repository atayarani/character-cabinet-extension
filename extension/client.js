// Only extension pages and the service worker open this origin's database.
async function credentials(change) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('cabinet', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('pairing');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('pairing', change ? 'readwrite' : 'readonly');
      const store = tx.objectStore('pairing');
      const read = store.get('local');
      tx.onabort = () => reject(tx.error ?? new Error('Forget the current library before pairing another one.'));
      tx.oncomplete = () => resolve(read.result);
      if (change) read.onsuccess = () => {
        if (change.clear) store.delete('local');
        else if (read.result && read.result.libraryId !== change.libraryId) tx.abort();
        else store.put(change, 'local');
      };
    });
  } finally {
    db.close();
  }
}

export async function info() {
  const saved = await credentials();
  return saved ? { port: saved.port, libraryId: saved.libraryId } : null;
}

async function update(change) {
  await credentials(change);
  const revision = crypto.randomUUID();
  await chrome.storage.local.set({ revision, pairingChanged: revision });
}

export function forget() {
  return update({ clear: true });
}

export async function pair(port, token) {
  const { libraryId } = await client({ port, token }).check();
  await update({ port, token, libraryId });
}

export async function connect() {
  const saved = await credentials();
  if (!saved?.libraryId) throw new Error('Open Settings to pair Character Cabinet.');
  return client(saved);
}

function validId(id) {
  if (typeof id !== 'string' || !/^[\w-]{1,128}$/.test(id)) throw new Error('Invalid record ID.');
  return id;
}

function digest(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw new Error('Invalid asset ID.');
  return value;
}

export function client({ port, token, libraryId }) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port.');
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) throw new Error('Invalid pairing token.');
  const pin = 'X-CCM-Library-ID';
  const base = `http://127.0.0.1:${port}/v1/`;
  const policy = { cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' };
  let checked = false;

  async function request(path, body, fileType) {
    if (!libraryId && path !== 'health') throw new Error('Pair the companion first.');
    // Catch a wrong port before sending credentials. This is not server authentication.
    if (!checked) {
      const probe = await fetch(base + 'health', { ...policy, method: 'OPTIONS', signal: AbortSignal.timeout(5000) });
      if (probe.status !== 204 || probe.headers.get('Access-Control-Allow-Origin') !== location.origin ||
          !probe.headers.get('Access-Control-Allow-Headers')?.includes(pin)) {
        throw new Error('Unexpected service or extension origin on the companion port.');
      }
      checked = true;
    }
    const headers = { Authorization: 'Bearer ' + token };
    if (libraryId) headers[pin] = libraryId;
    if (body && !(body instanceof Blob)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await fetch(base + path, {
      ...policy, method: body ? 'POST' : 'GET', headers, body, signal: AbortSignal.timeout(120000)
    }).catch(() => { throw new Error('Cannot reach Character Cabinet. Check its port and allowed extension origin.'); });
    const id = response.headers.get(pin);
    if (!response.ok) {
      const problem = new Error('Character Cabinet HTTP ' + response.status);
      problem.status = response.status;
      throw problem;
    }
    if (!/^[0-9a-f]{32}$/.test(id ?? '') || (libraryId && id !== libraryId)) {
      throw new Error('The companion did not confirm the paired library.');
    }
    if (fileType) {
      const file = await response.blob();
      if (file.type !== fileType || !file.size) throw new Error('Unexpected file from the companion.');
      return file;
    }
    const value = await response.json();
    if (path !== 'health') return value;
    if (value.ardia_library !== 1 || value.ardia_site_processing !== 1 ||
        value.ardia_png_export !== 1 || value.site_gallery !== 1) {
      throw new Error('Update the Character Cabinet companion.');
    }
    return { ...value, libraryId: id };
  }

  return {
    check: () => request('health'),
    async list(presets = false) {
      const collection = presets ? 'presets' : 'cards';
      const records = new Map();
      for (let offset = 0; ; offset += 200) {
        const batch = await request(collection + '?limit=200&offset=' + offset);
        if (!Array.isArray(batch) || batch.length > 200) throw new Error('Invalid library response.');
        const before = records.size;
        for (const card of batch) records.set(validId(card.id), card);
        if (batch.length < 200) return [...records.values()];
        if (before === records.size) throw new Error('Repeated library page.');
      }
    },
    async card(id) {
      const record = await request('cards/' + validId(id));
      const link = record.lorebook;
      const data = record.document.data ?? record.document;
      data.character_book = null;
      if (link) {
        if (!Number.isSafeInteger(link.revision) || link.revision < 1) throw new Error('Invalid book revision.');
        const book = await request(`lorebooks/${validId(link.id)}?revision=${link.revision}`);
        data.character_book = book.document;
      }
      return record;
    },
    async concepts(id) {
      const cards = await request('cards/' + validId(id) + '/concepts');
      if (!Array.isArray(cards)) throw new Error('Invalid library response.');
      for (const card of cards) {
        validId(card?.id);
        if (typeof card.title !== 'string') throw new Error('Invalid library response.');
      }
      return cards;
    },
    asset: hash => request('assets/' + digest(hash), undefined, 'image/png'),
    preset: hash => request('assets/' + digest(hash), undefined, 'application/json'),
    png: (id, creator) => request('cards/' + validId(id) + '/png', { creator }, 'image/png'),
    async saveDocument(kind, source, file) {
      const upload = await request('assets', new Blob([file], { type: 'application/json' }));
      const asset = digest(upload.sha256);
      const result = await request('site-documents', { kind, source, asset });
      validId(result.id);
      if (kind === 'preset' && result.id !== asset) throw new Error('Unexpected preset ID.');
      if (typeof result.duplicate !== 'boolean') throw new Error('Check the library before you retry.');
      return { duplicate: result.duplicate };
    },
    async upload(bytes, original = false) {
      const file = new Blob([bytes], { type: original ? 'image/png' : 'application/octet-stream' });
      const result = await request(original ? 'assets' : 'site-covers', file);
      return digest(result.sha256);
    },
    async save(payload) {
      const result = await request('site-imports', payload);
      validId(result.card_id);
      if (typeof result.duplicate !== 'boolean') throw new Error('Check the library before you retry.');
      return result;
    }
  };
}
