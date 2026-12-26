// Desktop Kit d74cd553a5f8b7452e52110d5d96bfc060a5975e · web/appearance/ghostty.mjs
import { colorScheme, parseGhosttyTheme as parse, restoreGhosttyColors } from './ghostty.js';

const keys = ['background', 'foreground', 'accent', 'accent-text', 'selection-bg', 'selection-fg'];

export function parseGhosttyTheme(text) {
  const colors = parse(text);
  return Object.fromEntries(keys.map(key => [key, colors[key]]));
}

export function appearance(mode, saved) {
  const colors = restoreGhosttyColors(saved?.colors, keys);
  const available = typeof saved?.name === 'string' && saved.name.length <= 120 && colors !== null;
  const active = mode === 'ghostty' && available;
  return {
    name: available ? saved.name : null,
    mode: active ? 'ghostty' : ['light', 'dark'].includes(mode) ? mode : 'system',
    colors: Object.fromEntries(keys.map(key => [key, active ? colors[key] : ''])),
    scheme: active ? colorScheme(colors.background) : null,
  };
}
