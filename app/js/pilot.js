import {el, log, markTap, initReport, settings, storageReport} from './report.js';
import {library, addFile} from './storage.js';
import * as player from './player.js';
import {keep, askPersistence} from './preferences.js';
import {registerUpdates} from './updates.js';

// Only the parent area opens the pilot (after the 3-second hold). A history visit, a saved address
// or a fresh launch on this page goes to the shelf instead.
let unlocked = false;
try { unlocked = sessionStorage.getItem('story-shelf:pilot') === '1'; } catch { /* locked */ }
if (!unlocked) location.replace('./#/');
document.getElementById('return').onclick = event => {
  event.preventDefault();
  try { sessionStorage.removeItem('story-shelf:pilot'); } catch { /* nothing to clear */ }
  location.replace('./#/');
};

player.setLogger(log);
document.addEventListener('playerchange', () => {
  const id = player.activeId();
  el('toggle').disabled = el('where').disabled = !id;
  el('toggle').textContent = player.isPlaying() ? 'Pause' : 'Play';
  el('restart').disabled = !player.canRestart();
  el('selection').textContent = stories.find(story => story.id === id)?.title || 'Choose a story to play.';
});

let stories = [];
let busy = true;
let confirmId = null;
document.addEventListener('storyremoved', ({detail: id}) => {
  stories = stories.filter(story => story.id !== id);
  render();
});

function button(label, onclick) {
  const node = document.createElement('button');
  node.textContent = label;
  node.onclick = onclick;
  return node;
}

function render() {
  const list = el('stories');
  list.replaceChildren();
  el('empty').textContent = stories.length ? '' : 'No stories yet.';
  el('imports').disabled = busy;
  for (const story of stories) {
    const row = document.createElement('li');
    const ready = player.prepared.has(story.id);
    const title = (ready ? '' : 'Prepare · ') + story.title;
    const tile = button(title, () => {
      markTap();
      if (player.prepared.has(story.id)) player.play(story);
      else exclusive(async () => {
        log('Preparing on tap: ' + story.title);
        await player.prepare(story);
        result(story.title + ' is ready. Tap again to play.');
      });
    });
    tile.className = 'story';
    tile.disabled = busy;
    const detail = document.createElement('small');
    const seconds = Math.floor(story.duration);
    detail.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') +
      ' · ' + story.size.toLocaleString() + ' bytes · ' + story.format;
    tile.append(detail);
    const seed = button('Seed near end', () => { markTap(); player.seed(story); });
    const remove = button('Delete', () => { confirmId = story.id; render(); });
    seed.disabled = remove.disabled = busy;
    row.append(tile, seed, remove);
    if (confirmId === story.id) {
      const yes = button('Confirm delete', () => exclusive(async () => {
        await player.removeStory(story.id);
        stories = stories.filter(item => item.id !== story.id);
        confirmId = null;
        result('Deleted ' + story.title);
        await fillPrepared();
        await storageReport();
      }));
      yes.disabled = busy;
      row.append(yes, button('Cancel', () => { confirmId = null; render(); }));
    }
    list.append(row);
  }
}

function result(message) {
  el('result').textContent = message;
  log(message);
}

let operation = Promise.resolve();
function exclusive(action) {
  if (busy) return;
  busy = true;
  render();
  operation = action().catch(error => result(error.message)).finally(() => { busy = false; render(); });
}

async function fillPrepared() {
  for (const story of stories) {
    if (player.prepared.size === 12) break;
    if (player.prepared.has(story.id)) continue;
    try { await player.prepare(story); }
    catch (error) { result(story.title + ': ' + error.message); }
  }
}

async function importFiles(files, format, abortTest) {
  const messages = [];
  for (const file of files) {
    try {
      const {story, audit} = await addFile(file, format, abortTest);
      if (story) {
        stories.push(story);
        await fillPrepared();
      }
      messages.push(file.name + ': ' + (audit || 'added'));
    } catch (error) {
      messages.push(file.name + ': ' + error.message);
    }
    log(messages.at(-1));
    render();
    el('result').textContent = messages.join(' · ');
  }
  await storageReport();
}

async function init() {
  let release = 'unavailable';
  try {
    const response = await fetch('./release.json');
    release = (await response.json()).id;
  } catch { /* a partial first install still gets a diagnostic report */ }
  el('release').textContent = 'Release ' + release;
  initReport(release);
  player.changeVariant(settings().variant);
  for (const id of ['format', 'variant', 'hidden-pause']) el(id).onchange = () => {
    if (id === 'variant') player.changeVariant(settings().variant);
    keep('settings', settings());
    log('Settings ' + JSON.stringify(settings()));
  };
  let wasHidden = false;
  document.addEventListener('visibilitychange', () => {
    log('visibilitychange ' + document.visibilityState);
    if (document.hidden) leaving();
    else returned();
  });
  window.addEventListener('pagehide', () => { log('pagehide'); leaving(); });
  for (const event of ['freeze', 'resume']) document.addEventListener(event, () => log(event));
  window.addEventListener('pageshow', returned);
  function returned() {
    if (!wasHidden) return;
    wasHidden = false;
    log('Returned, still playing=' + player.isPlaying());
    player.pause();
  }
  function leaving() {
    wasHidden = true;
    if (el('hidden-pause').checked) player.pause();
    else player.checkpoint();
  }
  for (const [id, action] of [['toggle', player.toggle], ['restart', player.restart], ['where', player.where]]) {
    el(id).onclick = () => { markTap(); action(); };
  }
  el('failed').onclick = () => el('failed-file').click();
  for (const id of ['filtered', 'any-file', 'failed-file']) el(id).onchange = event => {
    const files = [...event.target.files];
    event.target.value = '';
    if (!files.length || busy) return;
    markTap();
    askPersistence()?.then(value => log('persist() ' + value), error => log('persist(): ' + error.message));
    exclusive(() => importFiles(files, el('format').value, id === 'failed-file'));
  };
  registerUpdates(async () => {
    await operation;
    await Promise.all(stories.map(story => player.writesDone(story.id)));
  }).catch(error => {
    el('offline-status').textContent = 'Offline installation unavailable';
    log('Worker registration failed: ' + error.message);
  });
  const [rows, bookmarks] = await library();
  stories = rows.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  for (const position of bookmarks) player.positions.set(position.id, position);
  await fillPrepared();
  busy = false;
  render();
  await storageReport();
}

// For the browser tests: which Blob URLs are prepared now.
window.__pilot = {preparedUrls: () => [...player.prepared.values()].map(entry => entry.url)};

// An async release read can outlast the initial pageshow.
let headerReady = false;
const earlyShows = [];
window.addEventListener('pageshow', event => {
  const message = 'pageshow persisted=' + event.persisted;
  if (headerReady) log(message);
  else earlyShows.push(message);
});
if (unlocked) init().catch(error => result('Could not open the pilot: ' + error.message)).finally(() => {
  headerReady = true;
  earlyShows.forEach(message => log(message));
});
