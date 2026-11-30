export const scopePath = new URL('../', import.meta.url).pathname;
const dbName = 'story-shelf:' + scopePath;
export const MAX_STORIES = 48;
const stores = ['stories', 'audio', 'positions', 'pictures'];

// Open per transaction. A suspended WebKit page can lose its old connection.
function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 2);
    req.onupgradeneeded = () => {
      for (const name of stores) {
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
      }
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

async function transaction(names, mode, issue) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(names, mode);
      let requests;
      tx.oncomplete = () => resolve(requests.map(req => req.result));
      tx.onabort = () => reject(tx.error || new DOMException('Transaction aborted', 'AbortError'));
      try {
        requests = issue(tx);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export const library = () => transaction(['stories', 'positions'], 'readonly', tx =>
  ['stories', 'positions'].map(name => tx.objectStore(name).getAll()));

export async function storedAudio(id) {
  const [data] = await transaction(['audio'], 'readonly', tx => [tx.objectStore('audio').get(id)]);
  if (!data) throw new Error('Stored audio is missing');
  return data;
}

export const writePosition = (id, position) => transaction(['stories', 'positions'], 'readwrite', tx => {
  // A second window can delete a story while this page still has its audio prepared.
  const exists = tx.objectStore('stories').count(id);
  exists.onsuccess = () => {
    if (exists.result) tx.objectStore('positions').put({id, ...position}, id);
  };
  return [];
});

export const deleteStory = id => transaction(stores, 'readwrite', tx =>
  stores.map(name => tx.objectStore(name).delete(id)));

export async function picture(id) {
  const [result] = await transaction(['pictures'], 'readonly', tx => [tx.objectStore('pictures').get(id)]);
  return result;
}

// Read and edit under the same write lock: a stale parent screen cannot resurrect a deleted row.
export async function editStory(id, {title, picture}) {
  let found = false;
  await transaction(['stories', 'pictures'], 'readwrite', tx => {
    const rows = tx.objectStore('stories');
    const read = rows.get(id);
    read.onsuccess = () => {
      if (!read.result) return;
      found = true;
      if (title !== undefined) rows.put({...read.result, title}, id);
      if (picture) tx.objectStore('pictures').put(picture, id);
    };
    return [];
  });
  if (!found) throw new Error('This story has been removed.');
}

function playableDuration(file) {
  return new Promise((resolve, reject) => {
    const probe = new Audio();
    const url = URL.createObjectURL(file);
    const timer = setTimeout(() => finish(false), 15000);
    function finish(ok) {
      const duration = probe.duration;
      clearTimeout(timer);
      probe.oncanplay = probe.onerror = null;
      probe.removeAttribute('src');
      probe.load();
      URL.revokeObjectURL(url);
      if (ok && Number.isFinite(duration) && duration > 0) resolve(duration);
      else reject(new Error('This file could not be played'));
    }
    probe.preload = 'auto';
    probe.oncanplay = () => finish(true);
    probe.onerror = () => finish(false);
    probe.src = url;
    probe.load();
  });
}

export async function addFile(file, format, abortTest = false, {title = file.name, picture} = {}) {
  const duration = await playableDuration(file);
  const id = crypto.randomUUID();
  const added = Date.now();
  const story = {id, title, duration, size: file.size, format, type: file.type, added, order: added};
  const data = format === 'ArrayBuffer' ? await file.arrayBuffer() : file.slice(0, file.size, file.type);
  let injected = false;
  let full = false;
  const names = ['stories', 'audio'];
  if (picture) names.push('pictures');
  try {
    await transaction(names, 'readwrite', tx => {
      const rows = tx.objectStore('stories');
      const existing = rows.getAll();
      existing.onsuccess = () => {
        full = !abortTest && existing.result.length >= MAX_STORIES;
        if (full) { tx.abort(); return; }
        story.order = Math.max(added, ...existing.result.map(item => item.order + 1));
        rows.add(story, id);
        if (picture) tx.objectStore('pictures').add(picture, id);
        const audio = tx.objectStore('audio').add(data, id);
        if (abortTest) audio.onsuccess = () => { injected = true; tx.abort(); };
      };
      return [];
    });
  } catch (error) {
    if (full) throw new Error('The shelf holds up to 48 stories. Remove a story to add another.');
    if (!injected) throw error;
  }
  if (abortTest) {
    // A separate transaction observes only committed data. count() never loads audio bytes.
    const [row, audio] = await transaction(names, 'readonly', tx =>
      names.map(name => tx.objectStore(name).count(id)));
    return {audit: 'abort injected=' + injected + ', story records=' + row + ', audio records=' + audio};
  }
  return {story};
}
