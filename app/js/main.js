import {library} from './storage.js';
import {read} from './preferences.js';
import * as player from './player.js';
import {icon, round} from './icons.js';
import {showPicture} from './pictures.js';
import {pageOf, pageHash, shelfPage, parseRoute} from './shelf.js';
import {mountParent, parentWork} from './parent.js';
import {registerShelfUpdates} from './updates.js';

const root = document.getElementById('app');
let screen;
let shelfReady = false;
let stories = [];
let release = 'unavailable';
let offline = 'Installing offline copy…';
let storageError = '';
const notifyStatus = () => document.dispatchEvent(new Event('installstatus'));
let hides = 0;   // times the app has gone to the background: a story tapped before one never starts after it
// The shelf closes the pilot: it opens again only from the parent area (not by Back then Forward).
const lockPilot = () => { try { sessionStorage.removeItem('story-shelf:pilot'); } catch { /* none */ } };
lockPilot();

function go(hash, options = {}) {
  history[options.replace ? 'replaceState' : 'pushState'](null, '', hash);
  route(options);
}

function keepPrepared(ids) {
  for (const id of player.prepared.keys()) if (!ids.has(id)) player.forget(id);
}

function hold(gear, signal) {
  let timer;
  const cancel = () => clearTimeout(timer);
  const start = () => {
    cancel();
    timer = setTimeout(() => {
      if (!signal.aborted && !document.hidden && !root.inert) {
        go('#/parent', {unlock: true, replace: true});
      }
    }, 3000);
  };
  gear.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    gear.setPointerCapture(event.pointerId);
    start();
  };
  gear.onpointermove = event => {
    const r = gear.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right ||
        event.clientY < r.top || event.clientY > r.bottom) cancel();
  };
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keyup']) {
    gear.addEventListener(event, cancel);
  }
  gear.onkeydown = event => {
    if (['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      if (!event.repeat) start();
    }
  };
  gear.oncontextmenu = event => event.preventDefault();
  document.addEventListener('visibilitychange', cancel, {signal});
  window.addEventListener('blur', cancel, {signal});
  signal.addEventListener('abort', cancel, {once: true});
}

function child(name) {
  const box = document.createElement('div');
  box.className = 'child ' + name;
  root.replaceChildren(box);
  return box;
}

function showShelf(requested, signal) {
  const {page, last, items} = shelfPage(stories, requested);
  if (location.hash !== pageHash(page)) history.replaceState(null, '', pageHash(page));
  keepPrepared(new Set(items.map(story => story.id)));
  const box = child('shelf');
  const grid = document.createElement('div');
  grid.className = 'grid';
  grid.style.setProperty('--cols', Math.min(items.length, 4));
  grid.style.setProperty('--portrait-cols', Math.min(items.length, 3));
  const nav = document.createElement('div');
  nav.className = 'shelf-nav';
  box.append(items.length ? grid : icon('empty-shelf'), nav);
  if (page > 0) nav.append(round('prev', 'Previous page', () => go(pageHash(page - 1))));
  if (page < last) nav.append(round('next', 'Next page', () => go(pageHash(page + 1))));
  const gear = round('gear', 'Parents: press and hold');
  gear.classList.add('corner');
  hold(gear, signal);
  nav.append(gear);
  // Read large pilot ArrayBuffers one at a time, releasing each original before the next.
  let preparation = Promise.resolve();
  for (const story of items) {
    const tile = document.createElement('button');
    tile.className = 'tile art';
    tile.setAttribute('aria-label', story.title);
    tile.append(icon('book'));
    tile.onclick = () => {
      // Prepared: play() runs here, on the tap itself (Safari's gesture rule). Not yet prepared
      // (just after a page turn): the story opens and starts once its audio is ready; if the
      // browser wants a fresh tap for that, the big play button is waiting. No tap is lost.
      if (player.prepared.has(story.id)) {
        player.play(story);
        go('#/story/' + story.id, {playing: story});
      } else go('#/story/' + story.id, {playing: story, autostart: true});
    };
    grid.append(tile);
    showPicture(tile, story.id, 'small', signal).catch(() => {});
    preparation = preparation.then(async () => {
      if (signal.aborted) return;
      try {
        await player.prepare(story, signal);
      } catch (error) { storageError = error.message; }
    });
  }
  shelfReady = true;
  document.dispatchEvent(new Event('shelfready'));
}

function showStory(story, signal, {autostart = false} = {}) {
  const hidesAtTap = hides;
  keepPrepared(new Set([story.id]));
  const box = child('story-screen');
  const cover = document.createElement('div');
  cover.className = 'cover art';
  cover.append(icon('book'));
  const nav = document.createElement('div');
  nav.className = 'story-nav';
  const home = round('home', 'Home', () => go(pageHash(pageOf(stories.findIndex(s => s.id === story.id)))));
  const toggle = round('play', 'Play', () => {
    if (player.activeId() === story.id) player.toggle();
    else player.play(story);
  });
  toggle.classList.add('toggle');
  const restart = round('restart', 'From the start', () => {
    if (player.activeId() === story.id) player.restart();
    else player.resetPosition(story.id);
    controls();
  });
  function controls() {
    const playing = player.isPlaying();
    toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    toggle.replaceChildren(icon(playing ? 'pause' : 'play'));
    toggle.disabled = !player.prepared.has(story.id);
    const mark = player.positions.get(story.id);
    restart.disabled = player.activeId() ? !player.canRestart() : !(mark?.seconds || mark?.finished);
  }
  document.addEventListener('playerchange', controls, {signal});
  nav.append(home, toggle, restart);
  box.append(cover, nav);
  controls();
  showPicture(cover, story.id, 'large', signal).catch(() => {});
  if (!player.prepared.has(story.id)) {
    player.prepare(story, signal).then(() => {
      if (autostart && !signal.aborted && player.prepared.has(story.id) &&
          hides === hidesAtTap && !document.hidden) player.play(story);
      controls();
    }, error => { storageError = error.message; });
  }
}

async function route({playing, unlock, autostart} = {}) {
  screen?.abort();
  screen = new AbortController();
  const {signal} = screen;
  shelfReady = false;
  if (!playing) player.stop();
  const target = parseRoute(location.hash);
  if (target.screen === 'parent' && unlock) {
    keepPrepared(new Set());
    mountParent(root, {signal, done: () => go('#/', {replace: true}), info: () => ({release, offline, storageError})});
    return;
  }
  if (playing) { showStory(playing, signal, {autostart}); return; }
  // A history navigation or a restored URL never carries a play gesture or a parent unlock.
  root.replaceChildren();
  try {
    await parentWork;
    await Promise.all([...player.positions.keys()].map(player.writesDone));
    if (signal.aborted) return;
    const [rows, positions] = await library();
    if (signal.aborted) return;
    stories = rows.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    player.positions.clear();
    for (const position of positions) player.positions.set(position.id, position);
    storageError = '';
  } catch (error) {
    if (signal.aborted) return;
    storageError = error.message;
    stories = [];
  }
  const story = target.screen === 'story' && stories.find(s => s.id === target.id);
  if (story) showStory(story, signal);
  else showShelf(target.page || 0, signal);
}

player.changeVariant(read('settings', {}).variant);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hides++; player.pause(); }
});
window.addEventListener('pagehide', () => {
  player.stop();
  screen?.abort();
  shelfReady = false;
});
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    lockPilot();
    player.changeVariant(read('settings', {}).variant);
    route();
  }
});
window.addEventListener('hashchange', () => route());
document.addEventListener('storyremoved', ({detail: id}) => {
  const target = parseRoute(location.hash);
  if (target.screen === 'shelf' || target.id === id) route();
});
route();
fetch('./release.json').then(response => response.json()).then(data => {
  release = data.id;
  notifyStatus();
}).catch(() => {});
registerShelfUpdates({
  onShelf: () => shelfReady && parseRoute(location.hash).screen === 'shelf',
  offlineStatus: status => { offline = status; notifyStatus(); },
}).catch(() => { offline = 'Offline installation unavailable'; notifyStatus(); });
