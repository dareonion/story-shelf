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
