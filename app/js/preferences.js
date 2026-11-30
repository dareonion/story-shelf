import {scopePath} from './storage.js';

const prefix = 'story-shelf:' + scopePath + ':';
export function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback; }
  catch { return fallback; }
}
export function keep(key, value) {
  try { localStorage.setItem(prefix + key, JSON.stringify(value)); } catch { /* report still works in memory */ }
}

export function askPersistence() {
  if (!navigator.storage?.persist || read('asked-persist', false)) return;
  keep('asked-persist', true);
  return navigator.storage.persist();
}
