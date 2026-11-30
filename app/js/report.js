import {scopePath} from './storage.js';

export const el = id => document.getElementById(id);
const prefix = 'story-shelf:' + scopePath + ':';
export function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback; }
  catch { return fallback; }
}
export function keep(key, value) {
  try { localStorage.setItem(prefix + key, JSON.stringify(value)); } catch { /* report still works in memory */ }
}

let lines = read('report', []);
if (!Array.isArray(lines)) lines = [];
let tap = null;
export function markTap() { tap = performance.now(); }
export function log(message, since = tap) {
  const elapsed = since === null ? 'before tap' : '+' + Math.round(performance.now() - since) + 'ms';
  lines.push(new Date().toISOString() + ' ' + elapsed + ' ' + message.replace(/[\r\n]+/g, ' '));
  lines = lines.slice(-500);
  el('report').value = lines.join('\n');
  el('report').scrollTop = el('report').scrollHeight;
  keep('report', lines);
}
export const settings = () => ({
  format: el('format').value, variant: el('variant').value, pauseWhenHidden: el('hidden-pause').checked,
});
export function sessionHeader(release) {
  log('User agent ' + navigator.userAgent);
  log('Release ' + release + ' navigator.standalone=' + String(navigator.standalone) +
    ' display-mode standalone=' + matchMedia('(display-mode: standalone)').matches);
  log('Settings ' + JSON.stringify(settings()));
}
export function initReport(release) {
  const saved = read('settings', {});
  if (saved.format === 'ArrayBuffer') el('format').value = saved.format;
  if (['fragment', 'seek', 'prepared'].includes(saved.variant)) el('variant').value = saved.variant;
  el('hidden-pause').checked = saved.pauseWhenHidden !== false;
  sessionHeader(release);
  el('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(el('report').value);
      el('copy-status').textContent = 'Copied.';
    } catch {
      el('report').focus();
      el('report').select();
      el('report').setSelectionRange(0, el('report').value.length);
      el('copy-status').textContent = 'Report selected. Choose Copy.';
    }
  };
  el('clear').onclick = () => {
    lines = [];
    sessionHeader(release);
    el('copy-status').textContent = '';
  };
}
export async function storageReport() {
  const storage = navigator.storage;
  const [estimate, persisted] = await Promise.allSettled([storage?.estimate?.(), storage?.persisted?.()]);
  const numbers = estimate.value || {};
  const summary = 'Usage: ' + (numbers.usage ?? 'unknown') + ' bytes · Quota: ' +
    (numbers.quota ?? 'unknown') + ' bytes · Persisted: ' + (persisted.value ?? 'unknown');
  el('storage').textContent = summary;
  log(summary);
}
