import {resumePosition, playbackUrl, nearEnd, positionQueue} from './positions.js';
import {storedAudio, writePosition} from './storage.js';
import {el, log} from './report.js';

export const positions = new Map();
export const prepared = new Map();
const shared = new Audio();
const queue = positionQueue(writePosition, error => log('Bookmark save failed: ' + error.message));
let active = null;
let timer;
export const activeId = () => active?.story.id;
export const isPlaying = () => Boolean(active && !active.audio.paused && !active.audio.ended);
export const writesDone = id => queue.idle(id);

function save(id, position) {
  positions.set(id, position);
  return queue.save(id, position);
}

export function checkpoint() {
  if (!active || !active.started || active.finished || active.audio.ended) return;
  save(active.story.id, {seconds: active.audio.currentTime, finished: false});
}

export function pause() {
  if (!active) return;
  checkpoint();
  active.audio.pause();
  clearInterval(timer);
  controls();
}

function controls() {
  el('toggle').disabled = !active;
  el('toggle').textContent = isPlaying() ? 'Pause' : 'Play';
  el('restart').disabled = !active || !(active.audio.currentTime > 0 || active.finished);
  el('where').disabled = !active;
  document.dispatchEvent(new Event('playerchange'));
}

export function stop() {
  if (!active) return;
  const wasPlaying = isPlaying();
  pause();
  // The browser dispatches pause later, after these session listeners have been removed.
  if (wasPlaying) active.note('pause currentTime=' + active.audio.currentTime);
  active.listeners.abort();
  if (active.audio === shared) unload(shared);
  active = null;
  el('selection').textContent = 'Choose a story to play.';
  controls();
}

function unload(audio) {
  audio.onloadedmetadata = null;
  audio.removeAttribute('src');
  audio.load();
}

function configure(entry) {
  if (el('variant').value === 'prepared' && !entry.audio) {
    const audio = new Audio();
    entry.audio = audio;
    audio.preload = 'auto';
    for (const event of ['seeked', 'error', 'stalled', 'waiting']) {
      audio.addEventListener(event, () => {
        if (entry.audio !== audio || active?.audio === audio) return;
        const detail = event === 'error' ? ' code=' + audio.error?.code : ' currentTime=' + audio.currentTime;
        log(entry.title + ' [preparing C] ' + event + detail);
      });
    }
    audio.onloadedmetadata = () => {
      audio.currentTime = resumePosition(positions.get(entry.id));
    };
    audio.src = entry.url;
    audio.load();
  } else if (el('variant').value !== 'prepared' && entry.audio) {
    unload(entry.audio);
    entry.audio = null;
  }
}

export function changeVariant() {
  stop();
  for (const entry of prepared.values()) configure(entry);
}

export function forget(id) {
  const entry = prepared.get(id);
  if (!entry) return;
  if (activeId() === id) stop();
  if (entry.audio) unload(entry.audio);
  URL.revokeObjectURL(entry.url);
  prepared.delete(id);
}

export async function prepare(story) {
  if (prepared.has(story.id)) return;
  const data = await storedAudio(story.id);
  const blob = data instanceof Blob ? data : new Blob([data], {type: story.type});
  if (prepared.size === 12) {
    const oldestInactive = [...prepared.keys()].find(id => id !== activeId());
    forget(oldestInactive);
  }
  const entry = {id: story.id, title: story.title, url: URL.createObjectURL(blob), audio: null};
  prepared.set(story.id, entry);
  configure(entry);
}

export function seed(story) {
  if (activeId() === story.id) stop();
  const position = nearEnd(story.duration);
  save(story.id, position);
  const audio = prepared.get(story.id)?.audio;
  if (audio?.readyState >= 1) audio.currentTime = position.seconds;
  log('Seeded ' + story.title + ' at ' + position.seconds + 's');
}

// Called directly by the story and Play buttons, with a URL already in memory.
export function play(story) {
  const tapped = performance.now();
  stop();
  const variant = el('variant').value;
  const entry = prepared.get(story.id);
  const intended = resumePosition(positions.get(story.id));
  const audio = entry.audio || shared;
  const listeners = new AbortController();
  const note = message => log(story.title + ' [' + variant + '] ' + message, tapped);
  const session = {story, audio, listeners, note, started: false, finished: false};
  active = session;
  const on = (event, handler) => audio.addEventListener(event, handler, {signal: listeners.signal});

  on('playing', () => {
    if (audio.paused) return;
    session.started = true;
    note('playing currentTime=' + audio.currentTime + ' difference=' + (audio.currentTime - intended));
    clearInterval(timer);
    timer = setInterval(checkpoint, 5000);
    controls();
  });
  on('seeked', () => note('seeked currentTime=' + audio.currentTime));
  on('pause', () => {
    if (!audio.paused) return;
    clearInterval(timer);
    checkpoint();
    note('pause currentTime=' + audio.currentTime);
    controls();
  });
  on('ended', () => {
    if (!audio.ended || session.finished) return;
    session.finished = true;
    clearInterval(timer);
    save(story.id, {seconds: audio.currentTime, finished: true});
    note('ended currentTime=' + audio.currentTime);
    controls();
  });
  on('error', () => {
    clearInterval(timer);
    note('media error code=' + audio.error?.code);
    controls();
  });
  on('stalled', () => note('stalled'));
  on('waiting', () => { clearInterval(timer); note('waiting'); });
  on('timeupdate', () => {
    if (el('restart').disabled && audio.currentTime > 0) controls();
  });

  if (variant === 'seek') on('loadedmetadata', () => { audio.currentTime = intended; });
  if (variant !== 'prepared') audio.src = playbackUrl(entry.url, variant, intended);
  else if (audio.readyState >= 1 && audio.currentTime !== intended) audio.currentTime = intended;
  // Keep play() on the original click stack for iPadOS.
  const promise = audio.play();
  note('play() intended=' + intended + ' format=' + story.format + ' bytes=' + story.size);
  promise.then(() => note('play() resolved'), error => {
    note('play() rejected ' + error.name);
    if (active === session) controls();
  });
  el('selection').textContent = story.title;
  controls();
}

export function toggle() {
  if (!active) return;
  if (isPlaying()) pause();
  else play(active.story);
}

export function restart() {
  if (!active) return;
  active.audio.currentTime = 0;
  active.finished = false;
  save(active.story.id, {seconds: 0, finished: false});
  log('From the start, paused=' + active.audio.paused);
  controls();
}
export function where() {
  if (active) log(active.story.title + ' currentTime=' + active.audio.currentTime);
}
