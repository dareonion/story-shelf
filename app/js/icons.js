// Stroke drawings adapted from Quiet Lines. The spoken names belong to their buttons.
const paths = {
  home: 'M10 30 32 12 54 30 M18 26V52H46V26',
  restart: 'M48 32A16 16 0 1 1 41 18.7 M42 8V20H30',
  prev: 'M40 12 20 32 40 52',
  next: 'M24 12 44 32 24 52',
  gear: 'M24 12 25 7H39L40 12 45 15 50 14 57 26 53 30V35L57 39 50 51 45 49 40 52 39 57H25L24 52 19 49 14 51 7 39 11 35V30L7 26 14 14 19 15Z M40 32A8 8 0 1 1 24 32A8 8 0 1 1 40 32Z',
  play: 'M23 13 50 32 23 51Z',
  pause: 'M22 14V50 M42 14V50',
  book: 'M32 21Q20 13 7 17V48Q20 44 32 52Q44 44 57 48V17Q44 13 32 21Z M32 21V52',
  'empty-shelf': 'M6 23H58 M11 23V29 M53 23V29 M6 42H58 M11 42V48 M53 42V48',
};

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const drawing = document.createElementNS(ns, 'svg');
  drawing.setAttribute('viewBox', '0 0 64 64');
  drawing.setAttribute('aria-hidden', 'true');
  drawing.setAttribute('class', 'icon ' + name);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  drawing.append(path);
  return drawing;
}

export function round(name, label, action) {
  const button = document.createElement('button');
  button.className = 'round';
  button.setAttribute('aria-label', label);
  button.append(icon(name));
  if (action) button.onclick = action;
  return button;
}
