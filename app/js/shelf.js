export const PAGE_SIZE = 12;
export const pageOf = index => Math.floor(Math.max(0, index) / PAGE_SIZE);
export const pageHash = page => page ? '#/page/' + page : '#/';

export function shelfPage(stories, requested) {
  const last = pageOf(stories.length - 1);
  const page = Math.min(requested, last);
  return {page, last, items: stories.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)};
}

export function parseRoute(hash) {
  if (hash === '#/parent') return {screen: 'parent'};
  const story = /^#\/story\/([\w-]+)$/.exec(hash);
  if (story) return {screen: 'story', id: story[1]};
  const page = /^#\/page\/(\d+)$/.exec(hash);
  return {screen: 'shelf', page: Number(page?.[1]) || 0};
}

export function pairFiles(files) {
  const photos = new Map();
  const audio = [];
  const skipped = [];
  for (const file of files) {
    const title = file.name.replace(/\.[^.]+$/, '') || file.name;
    const key = title.normalize('NFC').toLowerCase();
    if (file.type.startsWith('image/') || /\.(jpe?g|png|heic|heif|hif|webp|gif|avif|bmp|tiff?)$/i.test(file.name)) {
      if (photos.has(key)) skipped.push(file);
      else photos.set(key, file);
    } else {
      audio.push({file, key, title});
    }
  }
  const pairs = audio.map(({key, file, title}) => ({file, title, picture: photos.get(key)}));
  for (const {key} of audio) photos.delete(key);
  return {pairs, skipped: [...skipped, ...photos.values()]};
}
