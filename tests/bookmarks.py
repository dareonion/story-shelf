import time


# Inspect committed records in the scoped database, independent of application state and its report.
SNAPSHOT = """() => new Promise((resolve, reject) => {
  const req = indexedDB.open('story-shelf:/story-shelf/');
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const db = req.result;
    const tx = db.transaction(['stories', 'positions', 'audio']);
    const rows = tx.objectStore('stories').getAll();
    const marks = tx.objectStore('positions').getAll();
    const audio = tx.objectStore('audio').getAllKeys();
    tx.oncomplete = () => { db.close(); resolve({stories: rows.result, marks: marks.result, audio: audio.result}); };
  };
})"""


def wait_mark(page, predicate, timeout=10):
    """Poll the committed positions until one matches. (wait_for_function doesn't await an async
    predicate: the returned Promise counts as truthy at once.)"""
    deadline = time.monotonic() + timeout
    while True:
        found = page.evaluate(f"async () => {{const s = await ({SNAPSHOT})(); "
                              f"return s.marks.find(m => {predicate}) ?? null;}}")
        if found:
            return found
        assert time.monotonic() < deadline, f"no saved position with {predicate}"
        page.wait_for_timeout(100)
