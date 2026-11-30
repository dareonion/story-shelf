import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resumePosition, nearEnd, playbackUrl, positionQueue} from '../positions.js';

test('new, invalid and finished bookmarks resume at zero', () => {
  for (const position of [undefined, {seconds: -1}, {seconds: NaN}, {seconds: 56, finished: true}]) {
    assert.equal(resumePosition(position), 0);
  }
  assert.equal(resumePosition({seconds: 5.25, finished: false}), 5.25);
});

test('seed leaves one minute or starts a short story at zero', () => {
  assert.deepEqual(nearEnd(30), {seconds: 0, finished: false});
  assert.deepEqual(nearEnd(170.5), {seconds: 110.5, finished: false});
});

test('only fragment playback appends the precise bookmark', () => {
  assert.equal(playbackUrl('blob:test', 'fragment', 4.25), 'blob:test#t=4.25');
  for (const variant of ['seek', 'prepared']) assert.equal(playbackUrl('blob:test', variant, 3), 'blob:test');
});

test('completion supersedes a pending checkpoint, other stories write independently', async () => {
  const calls = [];
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const queue = positionQueue(async (id, pos) => {
    calls.push([id, pos]);
    if (calls.length === 1) await held;
  }, assert.fail);
  queue.save('a', {seconds: 5});
  queue.save('a', {seconds: 10});
  queue.save('a', {seconds: 12, finished: true});
  await queue.save('b', {seconds: 1});
  assert.equal(calls.length, 2);
  release();
  await queue.idle('a');
  assert.deepEqual(calls, [['a', {seconds: 5}], ['b', {seconds: 1}], ['a', {seconds: 12, finished: true}]]);
});

test('a failed write is reported and the next queued save still runs', async () => {
  const saved = [], errors = [];
  const queue = positionQueue(async (_, pos) => {
    if (!pos.finished) throw new Error('quota');
    saved.push(pos);
  }, err => errors.push(err.message));
  queue.save(1, {seconds: 10});
  await queue.save(1, {seconds: 0, finished: true});
  assert.deepEqual(errors, ['quota']);
  assert.equal(saved.length, 1);
});

test('a synchronous storage error releases the story for another attempt', async () => {
  const saved = [];
  const queue = positionQueue((_, position) => {
    if (!position.seconds) throw new Error('connection lost');
    saved.push(position.seconds);
  }, () => {});
  await queue.save('story', {seconds: 0});
  await queue.save('story', {seconds: 1});
  assert.deepEqual(saved, [1]);
});
