// Minimal i18n helper: every piece of interface copy lives in locales/<lang>.js.
import messages from "./locales/es.js";

export const locale = messages.locale;

function lookup(key) {
  return key.split(".").reduce((node, part) => (node == null ? undefined : node[part]), messages);
}

/** Returns true when a translation exists for the key. */
export function hasTranslation(key) {
  return lookup(key) !== undefined;
}

/** Translates a dotted key and fills {placeholders}. Missing keys return the key itself. */
export function t(key, params = {}) {
  const value = lookup(key);
  if (typeof value !== "string") return value ?? key;
  return value.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
}
