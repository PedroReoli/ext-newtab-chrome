/* Local Lucide icon subset (ISC), avoiding remote scripts in the extension. */
(function exposeIcons(global) {
  const ICONS = {
    play: [['polygon', { points: '6 3 20 12 6 21 6 3' }]],
    pencil: [
      ['path', { d: 'M12 20h9' }],
      ['path', { d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z' }]
    ],
    copy: [
      ['rect', { width: '14', height: '14', x: '8', y: '8', rx: '2', ry: '2' }],
      ['path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }]
    ],
    trash: [
      ['path', { d: 'M3 6h18' }],
      ['path', { d: 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2' }],
      ['path', { d: 'M19 6 18 20c0 1-1 2-2 2H8c-1 0-2-1-2-2L5 6' }],
      ['path', { d: 'M10 11v6M14 11v6' }]
    ],
    eraser: [
      ['path', { d: 'm7 21-4-4a2 2 0 0 1 0-3L14 3a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3L10 21a2 2 0 0 1-3 0Z' }],
      ['path', { d: 'm5 12 7 7M5 21h16' }]
    ],
    x: [['path', { d: 'M18 6 6 18M6 6l12 12' }]],
    folder: [
      ['path', { d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' }]
    ],
    bookmark: [
      ['path', { d: 'm19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z' }]
    ],
    arrowUp: [
      ['path', { d: 'm18 15-6-6-6 6' }]
    ],
    arrowDown: [
      ['path', { d: 'm6 9 6 6 6-6' }]
    ],
    move: [
      ['path', { d: 'M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20' }]
    ],
    plus: [
      ['path', { d: 'M12 5v14M5 12h14' }]
    ],
    clipboard: [
      ['rect', { width: '8', height: '4', x: '8', y: '2', rx: '1', ry: '1' }],
      ['path', { d: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2' }]
    ],
    sliders: [
      ['line', { x1: '4', x2: '4', y1: '21', y2: '14' }],
      ['line', { x1: '4', x2: '4', y1: '10', y2: '3' }],
      ['line', { x1: '12', x2: '12', y1: '21', y2: '12' }],
      ['line', { x1: '12', x2: '12', y1: '8', y2: '3' }],
      ['line', { x1: '20', x2: '20', y1: '21', y2: '16' }],
      ['line', { x1: '20', x2: '20', y1: '12', y2: '3' }],
      ['line', { x1: '2', x2: '6', y1: '14', y2: '14' }],
      ['line', { x1: '10', x2: '14', y1: '8', y2: '8' }],
      ['line', { x1: '18', x2: '22', y1: '16', y2: '16' }]
    ],
    check: [
      ['path', { d: 'M20 6 9 17l-5-5' }]
    ],
    search: [
      ['circle', { cx: '11', cy: '11', r: '8' }],
      ['path', { d: 'm21 21-4.3-4.3' }]
    ],
    image: [
      ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2', ry: '2' }],
      ['circle', { cx: '9', cy: '9', r: '2' }],
      ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }]
    ],
    tag: [
      ['path', { d: 'M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z' }],
      ['circle', { cx: '7.5', cy: '7.5', r: '.5', fill: 'currentColor' }]
    ],
    plug: [
      ['path', { d: 'M12 22v-5' }],
      ['path', { d: 'M9 8V2' }],
      ['path', { d: 'M15 8V2' }],
      ['path', { d: 'M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z' }]
    ],
    refresh: [
      ['path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }],
      ['path', { d: 'M21 3v5h-5' }],
      ['path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }],
      ['path', { d: 'M8 16H3v5' }]
    ],
    pause: [
      ['rect', { width: '4', height: '16', x: '6', y: '4' }],
      ['rect', { width: '4', height: '16', x: '14', y: '4' }]
    ],
    externalLink: [
      ['path', { d: 'M15 3h6v6' }],
      ['path', { d: 'M10 14 21 3' }],
      ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }]
    ]
  };

  function create(name, size = 16) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    (ICONS[name] || []).forEach(([tag, attributes]) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
      svg.append(node);
    });
    return svg;
  }

  function mountAll(root = document) {
    root.querySelectorAll('[data-reoli-icon]').forEach(element => {
      element.replaceChildren(create(element.dataset.reoliIcon, Number(element.dataset.iconSize) || 16));
    });
  }

  global.ReoliIcons = { create, mountAll };
})(globalThis);
