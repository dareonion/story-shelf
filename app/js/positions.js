export function resumePosition(position) {
  return position && !position.finished && Number.isFinite(position.seconds)
    ? Math.max(0, position.seconds) : 0;
}

export function nearEnd(duration) {
  return {seconds: Math.max(0, duration - 60), finished: false};
}

export function playbackUrl(url, variant, seconds) {
  return variant === 'fragment' ? url + '#t=' + seconds : url;
}

// Per story, run the first write immediately (including during pagehide). Keep only the
// newest waiting snapshot. An ended snapshot thus replaces a still-pending checkpoint.
export function positionQueue(write, onError) {
  const running = new Map();
  async function drain(id, job, position) {
    do {
      job.pending = null;
      try {
        await write(id, position);
      } catch (error) {
        onError(error);
      }
      position = job.pending;
    } while (position);
    running.delete(id);
  }
  return {
    save(id, position) {
      const existing = running.get(id);
      if (existing) {
        existing.pending = position;
        return existing.done;
      }
      const job = {pending: null};
      running.set(id, job);
      job.done = drain(id, job, position);
      return job.done;
    },
    idle(id) { return running.get(id)?.done || Promise.resolve(); },
  };
}
