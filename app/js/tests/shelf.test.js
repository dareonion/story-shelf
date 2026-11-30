import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pairFiles, pageOf, pageHash, shelfPage, parseRoute} from '../shelf.js';
import {squareCrop} from '../pictures.js';

const file = (name, type = '') => ({name, type});

test('pairs mixed-case extensions and Unicode names independently of picker order', () => {
  const art = file('ep225 三隻小豬.HEIC');
  const audio = file('EP225 三隻小豬.m4a');
  const another = file('Tale.chapter.2.MP3');
  const cover = file('tale.CHAPTER.2.jpeg');
  const orphan = file('unused', 'image/png');
  assert.deepEqual(pairFiles([cover, audio, another, orphan, art]), {
    pairs: [{file: audio, title: 'EP225 三隻小豬', picture: art},
      {file: another, title: 'Tale.chapter.2', picture: cover}], skipped: [orphan],
  });
});

test('keeps every audio in order, allows missing pictures, and reports unused pictures', () => {
  const a = file('Café.m4a'), b = file('café.mp3'), c = file('other.wav');
  const cover = file('Cafe\u0301.jpg'), spare = file('CAFÉ.png');
  const {pairs, skipped} = pairFiles([a, cover, b, spare, c]);
  assert.deepEqual(pairs.map(pair => pair.file), [a, b, c]);
  assert.deepEqual(pairs.map(pair => pair.picture), [cover, cover, undefined]);
  assert.deepEqual(skipped, [spare]);
});

test('pages are groups of twelve, preserving order through the last page', () => {
  for (const count of [0, 1, 12, 13, 24, 48]) {
    const stories = Array.from({length: count}, (_, i) => i);
    const last = Math.max(0, Math.ceil(count / 12) - 1);
    assert.equal(shelfPage(stories, 99).page, last);
    const visible = [];
    for (let i = 0; i <= last; i++) {
      const page = shelfPage(stories, i);
      assert.equal(page.last, last);
      assert.equal(page.items.length, Math.min(12, count - i * 12));
      visible.push(...page.items);
      assert.ok(page.items.every(index => pageOf(index) === i));
    }
    assert.deepEqual(visible, stories);
  }
});

test('square crops preserve the centre in either orientation and at odd sizes', () => {
  assert.deepEqual(squareCrop(901, 400), [250.5, 0, 400, 400]);
  assert.deepEqual(squareCrop(300, 800), [0, 250, 300, 300]);
  assert.deepEqual(squareCrop(1, 1), [0, 0, 1, 1]);
});

test('routes recognize only a whole story id, parent or nonnegative page', () => {
  for (const hash of ['', '#/', '#/page/-2', '#/story/%', '#/parent/extra', '#/story/a/b']) {
    assert.deepEqual(parseRoute(hash), {screen: 'shelf', page: 0});
  }
  for (const page of [0, 1, 3]) assert.deepEqual(parseRoute(pageHash(page)), {screen: 'shelf', page});
  assert.deepEqual(parseRoute('#/story/test-123'), {screen: 'story', id: 'test-123'});
  assert.deepEqual(parseRoute('#/parent'), {screen: 'parent'});
});
