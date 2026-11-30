import {addFile, library, editStory, MAX_STORIES} from './storage.js';
import {pairFiles} from './shelf.js';
import {readPicture, showPicture} from './pictures.js';
import {askPersistence, read} from './preferences.js';
import {icon} from './icons.js';
import * as player from './player.js';

export let parentWork = Promise.resolve();

function button(label, action) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = action;
  return b;
}

export function mountParent(root, {done, signal, info}) {
  const box = document.createElement('article');
  box.className = 'parent';
  box.append(document.getElementById('parent-template').content.cloneNode(true));
  root.replaceChildren(box);
  const doneButton = box.querySelector('[data-act=done]');
  const fieldset = box.querySelector('fieldset');
  const list = box.querySelector('.library');
  const status = box.querySelector('[role=status]');
  const say = message => { status.textContent = message; };
  if (info().storageError) say(info().storageError);
  doneButton.onclick = done;
  // The pilot replaces this page in history (Back can't reopen it) and checks this session mark.
  box.querySelector('[data-act=pilot]').onclick = event => {
    event.preventDefault();
    try { sessionStorage.setItem('story-shelf:pilot', '1'); } catch { /* the pilot then sends you back */ }
    location.replace('pilot.html');
  };
  const details = () => {
    const {release, offline} = info();
    box.querySelector('[data-info=release]').textContent = 'Release ' + release;
    box.querySelector('[data-info=offline]').textContent = offline;
  };
  details();
  document.addEventListener('installstatus', details, {signal});

  let busy = false;
  let count;
  function run(action) {
    if (busy) return;
    busy = true;
    fieldset.disabled = doneButton.disabled = list.inert = true;
    parentWork = parentWork.then(action).catch(error => say(error.message)).then(async () => {
      if (!signal.aborted) await refresh();
    }).catch(error => say(error.message)).finally(() => {
      busy = false;
      fieldset.disabled = doneButton.disabled = list.inert = false;
    });
  }

  function row(story) {
    const li = document.createElement('li');
    const thumb = document.createElement('div');
    thumb.className = 'thumb art';
    thumb.append(icon('book'));
    const detail = document.createElement('div');
    detail.className = 'details';
    const name = document.createElement('strong');
    name.textContent = story.title;
    const length = document.createElement('small');
    const seconds = Math.floor(story.duration);
    length.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    detail.append(name, length);
    const actions = document.createElement('div');
    actions.className = 'actions';
    const rename = button('Rename', () => {
      const input = document.createElement('input');
      input.type = 'text';
      input.setAttribute('aria-label', 'Story title');
      input.value = story.title;
      const save = () => {
        if (!input.value.trim()) { input.focus(); return; }
        run(() => editStory(story.id, {title: input.value.trim()}));
      };
      input.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) save(); };
      actions.replaceChildren(input, button('Save', save), button('Cancel', reset));
      input.focus();
      input.select();
    });
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.hidden = true;
    picker.onchange = () => {
      const file = picker.files[0];
      picker.value = '';
      if (file) run(async () => {
        await editStory(story.id, {picture: await readPicture(file)});
        say('Picture changed.');
      });
    };
    const change = button('Change picture', () => picker.click());
    const remove = button('Remove', () => {
      actions.replaceChildren(button('Confirm remove', () => run(async () => {
        await player.removeStory(story.id);
        say('Removed ' + story.title + '.');
      })), button('Cancel', reset));
    });
    function reset() { actions.replaceChildren(rename, change, picker, remove); }
    reset();
    li.append(thumb, detail, actions);
    list.append(li);
    return showPicture(thumb, story.id, 'small', signal);
  }

  async function refresh() {
    const [stories] = await library();
    if (signal.aborted) return;
    count = stories.length;
    list.replaceChildren();
    for (const story of stories.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))) {
      if (signal.aborted) return;
      await row(story);
    }
    const storage = navigator.storage;
    const [estimate, persisted] = await Promise.allSettled([storage?.estimate?.(), storage?.persisted?.()]);
    const mb = n => n == null ? 'unknown' : (n / 1e6).toFixed(1) + ' MB';
    box.querySelector('[data-info=storage]').textContent =
      `Used: ${mb(estimate.value?.usage)} · Estimated quota: ${mb(estimate.value?.quota)} · Persisted: ${persisted.value ?? 'unknown'}`;
  }

  async function add(files) {
    const {pairs, skipped} = pairFiles(files);
    const messages = skipped.map(file => file.name + ': unpaired picture skipped.');
    for (const {file, title, picture} of pairs) {
      if (count >= MAX_STORIES) { messages.push('The shelf holds up to 48 stories.'); break; }
      let art;
      if (picture) {
        try { art = await readPicture(picture); }
        catch (error) { messages.push(picture.name + ': ' + error.message); }
      }
      try {
        await addFile(file, read('settings', {}).format || 'Blob', false, {title, picture: art});
        count++;
        messages.push(title + ': added.');
      } catch (error) { messages.push(file.name + ': ' + error.message); }
      say(messages.join(' '));
    }
    say(messages.join(' '));
  }
  for (const input of fieldset.querySelectorAll('input')) input.onchange = () => {
    const files = [...input.files];
    input.value = '';
    if (!files.length || busy) return;
    askPersistence()?.catch(() => {});
    say('Reading files…');
    run(() => add(files));
  };
  run(() => {});
}
