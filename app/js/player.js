import {resumePosition, playbackUrl, nearEnd, positionQueue} from './positions.js';
import {deleteStory, scopePath, storedAudio, writePosition} from './storage.js';
let variant = 'seek';
let log = () => {};
export function setLogger(logger) { log = logger; }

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

function finish(session) {
  if (session.finished || !session.audio.ended) return;
  session.finished = true;
  session.finishing = true;
  clearInterval(timer);
  save(session.story.id, {seconds: session.audio.currentTime, finished: true}).then(() => {
    session.finishing = false;
    if (active === session) controls();
  });
  session.note('ended currentTime=' + session.audio.currentTime);
}

export function checkpoint() {
  if (!active) return;
  if (active.audio.ended) { finish(active); return; }
  if (!active.started || active.finished) return;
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
  if (active?.finishing) return;
  document.dispatchEvent(new Event('playerchange'));
}

export function canRestart() {
  return Boolean(active && (active.audio.currentTime > 0 || active.finished));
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
  controls();
}

function unload(audio) {
  audio.onloadedmetadata = null;
  audio.removeAttribute('src');
  audio.load();
}

function configure(entry) {
  if (variant === 'prepared' && !entry.audio) {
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
  } else if (variant !== 'prepared' && entry.audio) {
    unload(entry.audio);
    entry.audio = null;
  }
}

export function changeVariant(value) {
  variant = ['prepared', 'fragment'].includes(value) ? value : 'seek';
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

// A parent can have the pilot and shelf open in separate windows on the same library.
const changes = typeof BroadcastChannel === 'function' ? new BroadcastChannel('story-shelf:' + scopePath) : null;
changes?.addEventListener('message', ({data}) => {
  if (data?.type === 'removing' && activeId() === data.id) stop();
  if (data?.type === 'removed') {
    forget(data.id);
    positions.delete(data.id);
    document.dispatchEvent(new CustomEvent('storyremoved', {detail: data.id}));
  }
});

export async function removeStory(id) {
  if (activeId() === id) stop();
  changes?.postMessage({type: 'removing', id});
  await writesDone(id);
  await deleteStory(id);
  forget(id);
  positions.delete(id);
  changes?.postMessage({type: 'removed', id});
}

export async function prepare(story, signal) {
  if (prepared.has(story.id)) return;
  if (window.__testPrepareDelay) await new Promise(resolve => setTimeout(resolve, window.__testPrepareDelay));
  const data = await storedAudio(story.id);
  if (signal?.aborted || prepared.has(story.id)) return;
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
  on('ended', () => finish(session));
  on('error', () => {
    clearInterval(timer);
    note('media error code=' + audio.error?.code);
    controls();
  });
  on('stalled', () => note('stalled'));
  on('waiting', () => { clearInterval(timer); note('waiting'); });
  on('timeupdate', () => {
    if (!session.advanced && audio.currentTime > 0) {
      session.advanced = true;
      controls();
    }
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
  controls();
}

export function toggle() {
  if (!active || active.finishing) return;
  if (isPlaying()) pause();
  else play(active.story);
}

export function resetPosition(id) {
  save(id, {seconds: 0, finished: false});
  const audio = prepared.get(id)?.audio;
  if (audio?.readyState >= 1) audio.currentTime = 0;
}

export function restart() {
  if (!active) return;
  active.audio.currentTime = 0;
  active.finished = false;
  active.advanced = false;
  save(active.story.id, {seconds: 0, finished: false});
  log('From the start, paused=' + active.audio.paused);
  controls();
}
export function where() {
  if (active) log(active.story.title + ' currentTime=' + active.audio.currentTime);
}
