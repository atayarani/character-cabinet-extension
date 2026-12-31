// Desktop Kit v0.5.0 (a6e2ba6) · web/appearance/ghostty.mjs
import { mountAppearance } from './ghostty.js';
import { text } from './strings.js';

export const roles = ['background', 'foreground', 'accent', 'accent-text', 'selection-bg', 'selection-fg'];

export function appearanceStorage(storage) {
  return {
    async get() {
      const prefs = await storage.get(['theme', 'ghosttyTheme', 'ghosttyThemes', 'ghosttyActive']);
      return Array.isArray(prefs.ghosttyThemes)
        ? {mode: prefs.theme, active: prefs.ghosttyActive, themes: prefs.ghosttyThemes}
        : {mode: prefs.theme, theme: prefs.ghosttyTheme};
    },
    set(state) {
      return storage.set({theme: state.mode, ghosttyActive: state.active, ghosttyThemes: state.themes, ghosttyTheme: null});
    }
  };
}

export function appearanceLabels(lang) {
  const label = (key, values = {}) => text(key, lang()).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
  return {
    system: () => label('system'), light: () => label('light'), dark: () => label('dark'),
    group: () => label('ghosttyThemes'), remove: () => label('ghosttyRemove'),
    importedOne: name => label('ghosttyImportedOne', {name}),
    importedMany: count => label('ghosttyImportedMany', {count}),
    skipped: (count, skipped) => label('ghosttySkipped', {count, skipped}),
    removed: name => label('ghosttyRemoved', {name}), tooLarge: () => label('ghosttySize'),
    tooMany: max => label('ghosttyTooMany', {max}), invalid: () => label('ghosttyInvalid'),
    readError: () => label('ghosttyReadError'), storageReadError: () => label('ghosttyStorageReadError'),
    saveError: () => label('ghosttySaveError')
  };
}

export function mountTheme(options) {
  return mountAppearance({...options, roles, storage: appearanceStorage(chrome.storage.local)});
}
