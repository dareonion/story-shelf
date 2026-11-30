import {el, log} from './report.js';
import {isPlaying} from './player.js';

export async function registerUpdates(beforeUpdate) {
  if (!navigator.serviceWorker) {
    el('offline-status').textContent = 'Offline installation unavailable';
    return;
  }
  const reg = await navigator.serviceWorker.register('./sw.js', {scope: './', updateViaCache: 'none'});
  let requested = false;
  function display() {
    if (navigator.serviceWorker.controller) el('offline-status').textContent = 'Ready offline';
    el('update').hidden = !(navigator.serviceWorker.controller && reg.waiting);
    el('apply').disabled = requested || isPlaying();
  }
  function watch() {
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !navigator.serviceWorker.controller) {
        el('offline-status').textContent = 'Offline installation failed';
        log('Offline installation failed');
      }
      display();
    });
    display();
  }
  reg.addEventListener('updatefound', watch);
  document.addEventListener('playerchange', display);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (requested) location.reload();
    else display();
  });
  el('apply').onclick = async () => {
    if (!reg.waiting || isPlaying() || requested) return;
    requested = true;
    document.querySelector('main').inert = true;
    display();
    try {
      await beforeUpdate();
      if (reg.waiting) {
        reg.waiting.postMessage({type: 'SKIP_WAITING'});
        return;
      }
    } catch (error) {
      log('Could not apply the update: ' + error.message);
    }
    requested = false;
    document.querySelector('main').inert = false;
    display();
  };
  const check = () => reg.update().catch(error => log('Update check: ' + error.message));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  watch();
  check();
}

export async function registerShelfUpdates({onShelf, offlineStatus}) {
  const workers = navigator.serviceWorker;
  if (!workers) {
    offlineStatus('Offline installation unavailable');
    return;
  }
  let reg;
  let controller = workers.controller;
  let reloadPending = false;
  let switching = false;
  let timeout;
  const app = document.getElementById('app');

  function maybeTakeOver() {
    if (document.hidden || !onShelf() || isPlaying()) return;
    if (reloadPending) { location.reload(); return; }
    if (!reg?.waiting || !workers.controller || switching) return;
    switching = true;
    app.inert = true;
    reg.waiting.postMessage({type: 'SKIP_WAITING'});
    timeout = setTimeout(() => { switching = false; app.inert = false; }, 4000);
  }

  workers.addEventListener('controllerchange', () => {
    clearTimeout(timeout);
    switching = false;
    app.inert = false;
    // Another open copy can accept the update. Reload here only on reaching the shelf.
    reloadPending = Boolean(controller);
    controller = workers.controller;
    if (controller) offlineStatus('Ready offline');
    maybeTakeOver();
  });
  document.addEventListener('shelfready', maybeTakeOver);
  reg = await workers.register('./sw.js', {scope: './', updateViaCache: 'none'});
  function watch() {
    const candidate = reg.installing;
    candidate?.addEventListener('statechange', () => {
      if (candidate.state === 'installed') maybeTakeOver();
      if (candidate.state === 'redundant' && !workers.controller) offlineStatus('Offline installation failed');
    });
    maybeTakeOver();
  }
  if (workers.controller) offlineStatus('Ready offline');
  reg.addEventListener('updatefound', watch);
  watch();
  const check = () => reg.update().catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { maybeTakeOver(); check(); }
  });
  check();
}
