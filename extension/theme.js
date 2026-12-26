const color = value => typeof value === 'string' && /^#?[0-9a-f]{6}$/i.test(value) ? '#' + value.replace(/^#/, '').toLowerCase() : null;
const keys = ['background', 'foreground', 'accent', 'accent-text', 'selection-bg', 'selection-fg'];

function luminance(hex) {
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const value = Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  }, 0);
}

export function parseGhosttyTheme(text) {
  const options = new Map();
  const palette = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([a-z][a-z-]*)\s*=\s*(.*?)\s*$/i.exec(line);
    if (!match) continue;
    const [, key, value] = match;
    if (key === 'palette') {
      const entry = /^(\d+|0[xob][0-9a-f]+)\s*=\s*(.*)$/i.exec(value);
      const hex = color(entry?.[2]);
      if (hex) palette.set(Number(entry[1]), hex);
    } else {
      options.set(key, value);
    }
  }
  const background = color(options.get('background'));
  const foreground = color(options.get('foreground'));
  if (!background || !foreground) throw new Error('Invalid Ghostty theme colors.');
  const bg = luminance(background) + 0.05;
  const accent = [color(options.get('cursor-color')), palette.get(4), palette.get(12), palette.get(6), foreground].find(hex => {
    if (!hex) return false;
    const fg = luminance(hex) + 0.05;
    return Math.max(bg, fg) / Math.min(bg, fg) >= 4.5;
  }) ?? (bg < 0.229 ? '#ffffff' : '#000000');
  const selection = (key, fallback) => {
    const value = options.get(key);
    if (value === 'cell-foreground') return foreground;
    if (value === 'cell-background') return background;
    return color(value) ?? fallback;
  };
  return {
    background, foreground, accent,
    'accent-text': luminance(accent) < 0.179 ? '#ffffff' : '#000000',
    'selection-bg': selection('selection-background', foreground),
    'selection-fg': selection('selection-foreground', background),
  };
}

export function appearance(mode, saved) {
  const colors = Object.fromEntries(keys.map(key => [key, color(saved?.colors?.[key])]));
  const available = typeof saved?.name === 'string' && saved.name.length <= 120 && Object.values(colors).every(Boolean);
  const active = mode === 'ghostty' && available;
  return {
    name: available ? saved.name : null,
    mode: active ? 'ghostty' : ['light', 'dark'].includes(mode) ? mode : 'system',
    colors: Object.fromEntries(keys.map(key => [key, active ? colors[key] : ''])),
    scheme: active ? (luminance(colors.background) < 0.179 ? 'dark' : 'light') : null,
  };
}
