(() => {
  const type = 'application/x-cabinet';
  let enabled = false;
  chrome.storage.local.get('stOrigin').then(({ stOrigin }) => { enabled = stOrigin === location.origin; });
  chrome.storage.onChanged.addListener(({ stOrigin }, area) => {
    if (area === 'local' && stOrigin) enabled = stOrigin.newValue === location.origin;
  });
  const target = () => document.querySelector('input#character_import_file[type=file]');
  function accepts(event) {
    return enabled && event.isTrusted && event.dataTransfer?.types.includes(type) && target();
  }
  window.addEventListener('dragover', event => {
    if (!accepts(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    event.dataTransfer.dropEffect = 'copy';
  }, true);
  window.addEventListener('drop', async event => {
    const input = accepts(event);
    if (!input) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const nonce = event.dataTransfer.getData(type);
    const status = document.createElement('output');
    status.style.cssText = 'position:fixed;top:1rem;right:1rem;z-index:2147483646;background:#123933;color:white;padding:1rem';
    status.textContent = 'Receiving PNG from Character Cabinet…';
    document.body.append(status);
    try {
      const parts = [];
      let offset = 0;
      while (true) {
        const result = await chrome.runtime.sendMessage({ op: 'drop', nonce, offset });
        if (result.error || !result.chunk) throw new Error('Incomplete transfer.');
        const bytes = Uint8Array.fromBase64(result.chunk);
        offset += bytes.length;
        if (!bytes.length || offset > 272 * 1024 * 1024) throw new Error('Invalid PNG size.');
        parts.push(bytes);
        if (result.done) break;
      }
      if (!enabled || target() !== input) throw new Error('Import control changed.');
      const transfer = new DataTransfer();
      transfer.items.add(new File(parts, 'cabinet.png', { type: 'image/png' }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      status.remove();
    } catch {
      status.textContent = 'Transfer failed. Download the PNG from the Cabinet preview instead.';
      setTimeout(() => status.remove(), 10000);
    }
  }, true);
})();
