const paths = {
  home: 'M3 10 12 3l9 7v10h-6v-7H9v7H3z',
  exams: 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4',
  courses: 'M3 5c4-1 7 0 9 2 2-2 5-3 9-2v14c-4-1-7 0-9 2-2-2-5-3-9-2z M12 7v14',
  new: 'M12 4v16 M4 12h16',
  mine: 'M3 7h7l2 3h9v10H3z M3 7V4h7l2 3h8v3',
  admin: 'M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-5 3-8 8-8s8 3 8 8',
  back: 'M20 12H4 M4 12l7-7 M4 12l7 7',
  next: 'M4 12h16 M20 12l-7-7 M20 12l-7 7',
  up: 'M12 20V4 M12 4l-7 7 M12 4l7 7',
  down: 'M12 4v16 M12 20l-7-7 M12 20l7-7',
  delete: 'M4 7h16 M9 7V4h6v3 M7 7l1 14h8l1-14 M10 10v8 M14 10v8',
  flag: 'M5 21V3 M5 4c5-3 8 3 14 0v10c-6 3-9-3-14 0',
  submit: 'M3 12l6 6L21 6',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l4 3',
  view: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  save: 'M4 3h14l3 3v15H3V3z M7 3v6h10V3 M7 21v-8h10v8',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ui-icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name] ?? '');
  svg.append(path);
  return svg;
}

export function iconOnly(button, name, label) {
  button.replaceChildren(icon(name));
  button.classList.add('icon-button');
  button.title = label;
  button.setAttribute('aria-label', label);
  return button;
}
