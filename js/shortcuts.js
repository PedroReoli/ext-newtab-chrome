/* global ReoliStorage, ReoliIcons, showToast, openShortcutContext, createShortcutTagEditor, initShortcutEditing, deleteShortcut */
let reoliShortcuts = [];
let reoliShortcutGroups = [];
let activeShortcutTag = 'Todos';
let draggedShortcutId = null;
let draggedShortcutIds = [];
let selectedShortcutIds = new Set();
let lastSelectedShortcutId = null;
let activeShortcutGroupId = null;
let pendingGroupShortcutIds = [];
let suppressShortcutClick = false;
let shortcutPopupReturnFocus = null;
let pendingShortcutIcon = '';
let editingShortcutIcon = '';
let editingShortcutGroupId = null;
let readShortcutEditorTags;
let shortcutCustomizeMode = false;
let shortcutPointerDrag = null;
let shortcutDragGhost = null;

const LEGACY_SHORTCUTS_KEY = 'custom_newtab_shortcuts';
const LEGACY_VIEW_KEY = 'custom_newtab_shortcuts_view_mode';
const LEGACY_TAG_ORDER_KEY = 'custom_newtab_tag_order';
const CUSTOM_TAGS_KEY = 'reolitab_custom_tags';
const TAG_META_KEY = 'reolitab_tag_meta';
const REPLACEMENT_DEFAULT_IDS = ['youtube', 'github', 'chatgpt', 'canva'];
const VALID_SHORTCUT_MODES = ['grid', 'compact', 'tiles', 'minimal'];
let reoliCustomTags = [];
let reoliTagMeta = {};

const DEFAULT_SHORTCUTS = [
  { id: '1', name: 'YouTube', url: 'https://www.youtube.com/', tags: ['Mídia'] },
  { id: '2', name: 'YouTube Music', url: 'https://music.youtube.com/', tags: ['Mídia'] },
  { id: '3', name: 'Felipe Cabrera', url: 'https://plataforma.felipecabrera.dev/app', tags: ['Estudo'] },
  { id: '4', name: 'Pedro Reis', url: 'https://pedroreis.vercel.app/', tags: ['Pessoal'] },
  { id: '5', name: 'GitHub', url: 'https://github.com/PedroReoli', tags: ['Dev'] },
  { id: '6', name: 'Canva', url: 'https://www.canva.com/pt_br/', tags: ['Design'] },
  { id: '7', name: 'ChatGPT', url: 'https://chatgpt.com/', tags: ['IA'] },
  { id: '8', name: 'Gemini', url: 'https://gemini.google.com/app', tags: ['IA'] },
  { id: '9', name: 'Resume.AI', url: 'https://chatgpt.com/g/g-p-6a1de257ed3c8191a5488d1a2ed87cee-pedro-carreira/c/6a667610-2548-83e9-8efa-97205ea2a4b8', tags: ['IA'] }
];

let shortcutViewMode = VALID_SHORTCUT_MODES.includes(localStorage.getItem(LEGACY_VIEW_KEY))
  ? localStorage.getItem(LEGACY_VIEW_KEY)
  : 'grid';

function normalizeShortcutUrl(value) {
  const input = String(value || '').trim();
  const withProtocol = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  try {
    const url = new URL(withProtocol);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch (_error) {
    return null;
  }
}

function normalizeShortcutIcon(value) {
  const input = String(value || '').trim();
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,/i.test(input)) return input;
  return input ? normalizeShortcutUrl(input) : null;
}

function normalizeTags(value) {
  const values = Array.isArray(value) ? value : String(value || '').split(',');
  return [...new Set(values.map(tag => String(tag).trim()).filter(Boolean))].slice(0, 12);
}

function normalizeShortcut(item, index = 0) {
  if (!item || typeof item !== 'object') return null;
  const url = normalizeShortcutUrl(item.url);
  const name = String(item.name || '').trim().slice(0, 60);
  if (!name || !url) return null;
  const tags = normalizeTags(item.tags);
  return {
    id: String(item.id || `recovered-${Date.now()}-${index}`),
    name,
    url,
    tags: Array.isArray(item.tags) ? tags : (tags.length ? tags : ['Geral']),
    iconUrl: normalizeShortcutIcon(item.iconUrl || item.customIcon) || null,
    groupId: item.groupId ? String(item.groupId) : null
  };
}

function readLegacyShortcuts() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_SHORTCUTS_KEY) || 'null');
    return Array.isArray(parsed) ? parsed.map(normalizeShortcut).filter(Boolean) : [];
  } catch (_error) {
    return [];
  }
}

function isReplacementDefaultList(items) {
  return Array.isArray(items) && items.length === REPLACEMENT_DEFAULT_IDS.length
    && REPLACEMENT_DEFAULT_IDS.every(id => items.some(item => item.id === id));
}

function mergeShortcutLists(primary, secondary) {
  const result = [...primary];
  const urls = new Set(primary.map(item => item.url));
  secondary.forEach(item => {
    if (!urls.has(item.url)) {
      result.push(item);
      urls.add(item.url);
    }
  });
  return result;
}

async function saveReoliShortcuts() {
  await ReoliStorage.set({ reolitab_shortcuts: reoliShortcuts, reolitab_shortcut_groups: reoliShortcutGroups });
  localStorage.setItem(LEGACY_SHORTCUTS_KEY, JSON.stringify(reoliShortcuts));
}

function shortcutDomain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_error) { return url; }
}

function faviconUrl(url) {
  try { return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(url).hostname)}&sz=128`; }
  catch (_error) { return ''; }
}

function createShortcutIcon(shortcut) {
  const wrapper = document.createElement('span');
  wrapper.className = 'shortcut-icon-wrapper';
  const fallback = document.createElement('span');
  fallback.className = 'shortcut-fallback-icon';
  fallback.textContent = shortcut.name.slice(0, 1).toUpperCase();
  const image = document.createElement('img');
  image.className = 'shortcut-icon';
  image.alt = '';
  image.src = shortcut.iconUrl || faviconUrl(shortcut.url);
  image.addEventListener('error', () => { image.hidden = true; fallback.hidden = false; });
  fallback.hidden = Boolean(image.src);
  wrapper.append(image, fallback);
  return wrapper;
}

function createShortcutAction(label, iconName, handler, danger = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `shortcut-action${danger ? ' danger' : ''}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(ReoliIcons.create(iconName, 14));
  button.addEventListener('click', event => { event.stopPropagation(); handler(); });
  return button;
}

function visibleShortcuts() {
  return reoliShortcuts.filter(item => {
    const inGroup = activeShortcutGroupId ? item.groupId === activeShortcutGroupId : !item.groupId;
    const matchesTag = activeShortcutTag === 'Todos' || item.tags.includes(activeShortcutTag);
    return inGroup && matchesTag;
  });
}

function updateShortcutSelection() {
  const bar = document.getElementById('shortcut-selection-bar');
  const count = selectedShortcutIds.size;
  bar.hidden = count === 0;
  document.getElementById('shortcut-selection-count').textContent = `${count} selecionado${count === 1 ? '' : 's'}`;
  document.getElementById('create-shortcut-group-btn').disabled = count < 1;
  document.querySelectorAll('.shortcut-card[data-shortcut-id]').forEach(card => card.classList.toggle('selected', selectedShortcutIds.has(card.dataset.shortcutId)));
}

function clearShortcutSelection() {
  selectedShortcutIds.clear();
  lastSelectedShortcutId = null;
  updateShortcutSelection();
}

function selectShortcut(id, event) {
  const visibleIds = visibleShortcuts().map(item => item.id);
  if (event.shiftKey && lastSelectedShortcutId && visibleIds.includes(lastSelectedShortcutId)) {
    const start = visibleIds.indexOf(lastSelectedShortcutId);
    const end = visibleIds.indexOf(id);
    visibleIds.slice(Math.min(start, end), Math.max(start, end) + 1).forEach(itemId => selectedShortcutIds.add(itemId));
  } else if (event.ctrlKey || event.metaKey) {
    if (selectedShortcutIds.has(id)) selectedShortcutIds.delete(id);
    else selectedShortcutIds.add(id);
  } else {
    selectedShortcutIds = new Set([id]);
  }
  lastSelectedShortcutId = id;
  updateShortcutSelection();
}

function shortcutIdsForDrag(id) {
  if (!selectedShortcutIds.has(id)) return [id];
  return visibleShortcuts().filter(item => selectedShortcutIds.has(item.id)).map(item => item.id);
}

function clearShortcutDragIndicators() {
  document.querySelectorAll('.dragging, .drop-before, .drop-after, .drop-group, .drop-end, .drop-tag').forEach(item => {
    item.classList.remove('dragging', 'drop-before', 'drop-after', 'drop-group', 'drop-end', 'drop-tag');
  });
  document.getElementById('shortcuts-grid')?.classList.remove('is-dragging');
}

function beginShortcutDrag(id) {
  draggedShortcutId = id;
  draggedShortcutIds = shortcutIdsForDrag(id);
  suppressShortcutClick = true;
  document.getElementById('shortcuts-grid')?.classList.add('is-dragging');
  draggedShortcutIds.forEach(itemId => document.querySelector(`[data-shortcut-id="${CSS.escape(itemId)}"]`)?.classList.add('dragging'));
}

function finishShortcutDrag() {
  draggedShortcutId = null;
  draggedShortcutIds = [];
  shortcutPointerDrag = null;
  shortcutDragGhost?.remove();
  shortcutDragGhost = null;
  clearShortcutDragIndicators();
  setTimeout(() => { suppressShortcutClick = false; }, 80);
}

function createShortcutDragGhost(x = -9999, y = -9999) {
  shortcutDragGhost?.remove();
  const ghost = document.createElement('div');
  ghost.className = 'shortcut-drag-ghost';
  ghost.textContent = draggedShortcutIds.length === 1 ? '1 atalho' : `${draggedShortcutIds.length} atalhos`;
  ghost.style.left = `${x}px`;
  ghost.style.top = `${y}px`;
  document.body.append(ghost);
  shortcutDragGhost = ghost;
  return ghost;
}

function shortcutDropPosition(card, clientX) {
  const rect = card.getBoundingClientRect();
  return clientX < rect.left + rect.width / 2 ? 'before' : 'after';
}

function markShortcutDropTarget(card, position) {
  document.querySelectorAll('.drop-before, .drop-after, .drop-group, .drop-end').forEach(item => item.classList.remove('drop-before', 'drop-after', 'drop-group', 'drop-end'));
  if (!card || draggedShortcutIds.includes(card.dataset.shortcutId)) return;
  card.classList.add(position === 'after' ? 'drop-after' : 'drop-before');
}

function moveBatchRelativeTo(targetId, position) {
  const ids = draggedShortcutIds.filter(id => id !== targetId);
  if (!ids.length) return;
  const moving = reoliShortcuts.filter(item => ids.includes(item.id));
  reoliShortcuts = reoliShortcuts.filter(item => !ids.includes(item.id));
  const targetIndex = reoliShortcuts.findIndex(item => item.id === targetId);
  const insertAt = targetIndex < 0 ? reoliShortcuts.length : targetIndex + (position === 'after' ? 1 : 0);
  reoliShortcuts.splice(insertAt, 0, ...moving);
}

function moveBatchToEnd() {
  const ids = [...draggedShortcutIds];
  const moving = reoliShortcuts.filter(item => ids.includes(item.id));
  reoliShortcuts = reoliShortcuts.filter(item => !ids.includes(item.id));
  const groupId = activeShortcutGroupId || null;
  const lastGroupIndex = reoliShortcuts.reduce((result, item, index) => item.groupId === groupId ? index : result, -1);
  reoliShortcuts.splice(lastGroupIndex + 1, 0, ...moving);
}

async function saveShortcutDrop(message) {
  await saveReoliShortcuts();
  renderShortcuts();
  showToast(message);
}

async function moveDraggedShortcutsToGroup(group) {
  const movedIds = [...draggedShortcutIds];
  movedIds.forEach(id => {
    const item = reoliShortcuts.find(shortcut => shortcut.id === id);
    if (item) item.groupId = group.id;
  });
  clearShortcutSelection();
  await saveShortcutDrop(`${movedIds.length} atalho${movedIds.length === 1 ? '' : 's'} movido${movedIds.length === 1 ? '' : 's'} para ${group.name}.`);
}

async function moveShortcutIdsToTag(ids, targetTag, keepCurrent = false) {
  const movedIds = [...ids];
  if (!movedIds.length || !targetTag || targetTag === 'Todos') return;
  addCustomTagToCatalog(targetTag);
  movedIds.forEach(id => {
    const item = reoliShortcuts.find(shortcut => shortcut.id === id);
    if (!item) return;
    let nextTags = [...item.tags];
    if (!keepCurrent && activeShortcutTag !== 'Todos' && activeShortcutTag !== targetTag) {
      nextTags = nextTags.filter(t => t !== activeShortcutTag);
    }
    if (targetTag !== 'Geral') {
      nextTags = nextTags.filter(t => t !== 'Geral');
    }
    if (nextTags.length < 12 && !nextTags.some(t => t.toLocaleLowerCase('pt-BR') === targetTag.toLocaleLowerCase('pt-BR'))) {
      nextTags.push(targetTag);
    }
    item.tags = nextTags;
  });
  clearShortcutSelection();
  await saveReoliShortcuts();
  renderShortcutFilters();
  renderShortcuts();
  showToast(`${movedIds.length} atalho${movedIds.length === 1 ? '' : 's'} movido${movedIds.length === 1 ? '' : 's'} para "${targetTag}".`);
}

function pointerDropTarget(clientX, clientY) {
  const element = document.elementFromPoint(clientX, clientY);
  const tagPill = element?.closest('.tag-pill[data-tag]');
  if (tagPill) return { type: 'tag', element: tagPill, tag: tagPill.dataset.tag };
  const group = element?.closest('.shortcut-group-card');
  if (group) return { type: 'group', element: group, groupId: group.dataset.groupId };
  const card = element?.closest('.shortcut-card[data-shortcut-id]');
  if (card && !draggedShortcutIds.includes(card.dataset.shortcutId)) {
    return { type: 'shortcut', element: card, id: card.dataset.shortcutId, position: shortcutDropPosition(card, clientX, clientY) };
  }
  const end = element?.closest('.add-shortcut-card');
  return end ? { type: 'end', element: end } : null;
}

function updatePointerDropTarget(clientX, clientY) {
  document.querySelectorAll('.drop-before, .drop-after, .drop-group, .drop-end, .drop-tag').forEach(item => item.classList.remove('drop-before', 'drop-after', 'drop-group', 'drop-end', 'drop-tag'));
  const target = pointerDropTarget(clientX, clientY);
  shortcutPointerDrag.dropTarget = target;
  if (target?.type === 'shortcut') target.element.classList.add(target.position === 'after' ? 'drop-after' : 'drop-before');
  if (target?.type === 'group') target.element.classList.add('drop-group');
  if (target?.type === 'end') target.element.classList.add('drop-end');
  if (target?.type === 'tag') target.element.classList.add('drop-tag');
}

async function commitPointerShortcutDrop() {
  const target = shortcutPointerDrag?.dropTarget;
  if (!target) return;
  if (target.type === 'shortcut') {
    moveBatchRelativeTo(target.id, target.position);
    await saveShortcutDrop(`${draggedShortcutIds.length} atalho${draggedShortcutIds.length === 1 ? '' : 's'} reposicionado${draggedShortcutIds.length === 1 ? '' : 's'}.`);
  } else if (target.type === 'end') {
    moveBatchToEnd();
    await saveShortcutDrop(`${draggedShortcutIds.length} atalho${draggedShortcutIds.length === 1 ? '' : 's'} movido${draggedShortcutIds.length === 1 ? '' : 's'} para o fim.`);
  } else if (target.type === 'group') {
    const group = reoliShortcutGroups.find(item => item.id === target.groupId);
    if (group) await moveDraggedShortcutsToGroup(group);
  } else if (target.type === 'tag') {
    await moveShortcutIdsToTag(draggedShortcutIds, target.tag);
  }
}

function attachPointerShortcutDrag(card, shortcut) {
  let pressTimer = null;
  let start = null;
  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; start = null; };
  card.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || event.button !== 0 || event.target.closest('button')) return;
    start = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    pressTimer = setTimeout(() => {
      card.setPointerCapture(event.pointerId);
      beginShortcutDrag(shortcut.id);
      shortcutPointerDrag = { pointerId: event.pointerId, dropTarget: null };
      createShortcutDragGhost(event.clientX + 14, event.clientY + 14);
      if (navigator.vibrate) navigator.vibrate(18);
    }, 260);
  });
  card.addEventListener('pointermove', event => {
    if (!start) return;
    if (!shortcutPointerDrag) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 9) cancelPress();
      return;
    }
    event.preventDefault();
    shortcutDragGhost.style.left = `${event.clientX + 14}px`;
    shortcutDragGhost.style.top = `${event.clientY + 14}px`;
    updatePointerDropTarget(event.clientX, event.clientY);
    if (event.clientY < 54) window.scrollBy({ top: -8, behavior: 'auto' });
    else if (event.clientY > window.innerHeight - 54) window.scrollBy({ top: 8, behavior: 'auto' });
  });
  const finishPointer = async event => {
    clearTimeout(pressTimer);
    if (!shortcutPointerDrag || shortcutPointerDrag.pointerId !== event.pointerId) { cancelPress(); return; }
    await commitPointerShortcutDrop();
    finishShortcutDrag();
    start = null;
  };
  card.addEventListener('pointerup', finishPointer);
  card.addEventListener('pointercancel', event => {
    if (shortcutPointerDrag?.pointerId === event.pointerId) finishShortcutDrag();
    cancelPress();
  });
}

function attachShortcutDrag(card, shortcut) {
  card.draggable = true;
  card.addEventListener('dragstart', event => {
    beginShortcutDrag(shortcut.id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', JSON.stringify(draggedShortcutIds));
    const ghost = createShortcutDragGhost();
    event.dataTransfer.setDragImage(ghost, 22, 18);
  });
  card.addEventListener('dragend', finishShortcutDrag);
  card.addEventListener('dragover', event => {
    if (!draggedShortcutId || draggedShortcutIds.includes(shortcut.id)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    markShortcutDropTarget(card, shortcutDropPosition(card, event.clientX, event.clientY));
  });
  card.addEventListener('dragleave', event => { if (!card.contains(event.relatedTarget)) card.classList.remove('drop-before', 'drop-after'); });
  card.addEventListener('drop', async event => {
    event.preventDefault();
    const count = draggedShortcutIds.length;
    moveBatchRelativeTo(shortcut.id, shortcutDropPosition(card, event.clientX, event.clientY));
    await saveShortcutDrop(`${count} atalho${count === 1 ? '' : 's'} reposicionado${count === 1 ? '' : 's'}.`);
    finishShortcutDrag();
  });
  attachPointerShortcutDrag(card, shortcut);
}

function renderShortcutTags(container, tags) {
  tags.forEach(tag => {
    const badge = document.createElement('span');
    badge.className = 'shortcut-tag-badge';
    badge.textContent = tag;
    container.append(badge);
  });
}

function createShortcutCard(shortcut) {
  const card = document.createElement('article');
  card.className = `shortcut-card${selectedShortcutIds.has(shortcut.id) ? ' selected' : ''}`;
  card.dataset.shortcutId = shortcut.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'link');
  card.setAttribute('aria-label', `Abrir ${shortcut.name}`);
  const main = document.createElement('span');
  main.className = 'shortcut-main-info';
  const title = document.createElement('strong');
  title.className = 'shortcut-title';
  title.textContent = shortcut.name;
  const domain = document.createElement('small');
  domain.className = 'shortcut-domain';
  domain.textContent = shortcutDomain(shortcut.url);
  main.append(createShortcutIcon(shortcut), title, domain);
  const tags = document.createElement('span');
  tags.className = 'shortcut-tags';
  renderShortcutTags(tags, shortcut.tags);
  card.append(main, tags);
  if (shortcutCustomizeMode) {
    const actions = document.createElement('span');
    actions.className = 'shortcut-actions';
    actions.append(
      createShortcutAction(`Editar ${shortcut.name}`, 'pencil', () => openShortcutPopup(shortcut)),
      createShortcutAction(`Excluir ${shortcut.name}`, 'trash', () => deleteShortcut(shortcut.id), true)
    );
    card.append(actions);
  }
  const open = event => {
    if (suppressShortcutClick || event.target.closest('button')) return;
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      event.preventDefault();
      selectShortcut(shortcut.id, event);
      return;
    }
    if (selectedShortcutIds.size) clearShortcutSelection();
    if (event.ctrlKey || event.metaKey) window.open(shortcut.url, '_blank');
    else window.location.href = shortcut.url;
  };
  card.addEventListener('click', open);
  card.addEventListener('auxclick', event => { if (event.button === 1) window.open(shortcut.url, '_blank'); });
  card.addEventListener('keydown', event => { if (event.key === 'Enter') open(event); });
  card.addEventListener('contextmenu', event => {
    if (event.target.closest('button') || suppressShortcutClick) return;
    event.preventDefault();
    openShortcutContext(event, card, shortcut);
  });
  attachShortcutDrag(card, shortcut);
  return card;
}

function orderedShortcutTags() {
  const tags = [...new Set([...reoliShortcuts.flatMap(item => item.tags), ...reoliCustomTags])];
  try {
    const savedOrder = JSON.parse(localStorage.getItem(LEGACY_TAG_ORDER_KEY) || '[]');
    return [...savedOrder.filter(tag => tags.includes(tag)), ...tags.filter(tag => !savedOrder.includes(tag))];
  } catch (_error) { return tags; }
}

function addCustomTagToCatalog(rawTag) {
  const clean = normalizeTags(rawTag);
  if (!clean.length) return null;
  const catalog = orderedShortcutTags();
  let added = null;
  clean.forEach(tag => {
    const existing = catalog.find(item => item.toLocaleLowerCase('pt-BR') === tag.toLocaleLowerCase('pt-BR'));
    if (!existing) {
      reoliCustomTags.push(tag);
      catalog.push(tag);
      added = tag;
    } else {
      added = added || existing;
    }
  });
  localStorage.setItem(CUSTOM_TAGS_KEY, JSON.stringify(reoliCustomTags));
  return added;
}

function tagColor(tag) {
  return reoliTagMeta[tag]?.color || '';
}

function saveTagMeta() {
  localStorage.setItem(TAG_META_KEY, JSON.stringify(reoliTagMeta));
}

function saveTagOrder(order) {
  localStorage.setItem(LEGACY_TAG_ORDER_KEY, JSON.stringify(order));
}

function renderShortcutFilters() {
  const bar = document.getElementById('tag-filters-bar');
  const available = ['Todos', ...orderedShortcutTags()];
  if (!available.includes(activeShortcutTag)) activeShortcutTag = 'Todos';
  bar.replaceChildren();
  available.forEach(tag => {
    const button = document.createElement('button');
    button.type = 'button';
    const color = tag !== 'Todos' ? tagColor(tag) : '';
    button.className = `tag-pill${tag === activeShortcutTag ? ' active' : ''}${color ? ' has-color' : ''}`;
    if (color) {
      button.style.setProperty('--tag-color', color);
      const dot = document.createElement('span');
      dot.className = 'tag-color-dot';
      dot.setAttribute('aria-hidden', 'true');
      button.append(dot);
    }
    button.append(tag);
    button.setAttribute('aria-pressed', String(tag === activeShortcutTag));
    button.addEventListener('click', () => { activeShortcutTag = tag; renderShortcutFilters(); renderShortcuts(); });
    if (tag !== 'Todos') {
      button.dataset.tag = tag;
      button.addEventListener('dragover', event => {
        if (!draggedShortcutIds.length) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        document.querySelectorAll('.drop-before, .drop-after, .drop-group, .drop-end, .drop-tag').forEach(item => item.classList.remove('drop-before', 'drop-after', 'drop-group', 'drop-end', 'drop-tag'));
        button.classList.add('drop-tag');
      });
      button.addEventListener('dragleave', () => button.classList.remove('drop-tag'));
      button.addEventListener('drop', async event => {
        event.preventDefault();
        const ids = [...draggedShortcutIds];
        finishShortcutDrag();
        await moveShortcutIdsToTag(ids, tag, event.ctrlKey || event.altKey);
      });
    }
    bar.append(button);
  });
}

async function renameShortcutTag(oldName, rawNewName) {
  const newName = normalizeTags(rawNewName)[0];
  if (!newName || newName === oldName) return false;
  const order = orderedShortcutTags();
  const clash = order.find(t => t !== oldName && t.toLocaleLowerCase('pt-BR') === newName.toLocaleLowerCase('pt-BR'));
  const targetName = clash || newName;
  reoliShortcuts.forEach(item => {
    if (!item.tags.includes(oldName)) return;
    const replaced = item.tags.map(t => (t === oldName ? targetName : t));
    item.tags = [...new Set(replaced)];
  });
  reoliCustomTags = [...new Set(reoliCustomTags.map(t => (t === oldName ? targetName : t)))];
  localStorage.setItem(CUSTOM_TAGS_KEY, JSON.stringify(reoliCustomTags));
  if (reoliTagMeta[oldName]) {
    if (!reoliTagMeta[targetName]) reoliTagMeta[targetName] = reoliTagMeta[oldName];
    delete reoliTagMeta[oldName];
    saveTagMeta();
  }
  saveTagOrder([...new Set(order.map(t => (t === oldName ? targetName : t)))]);
  if (activeShortcutTag === oldName) activeShortcutTag = targetName;
  await saveReoliShortcuts();
  renderShortcutFilters();
  renderShortcuts();
  return true;
}

function moveShortcutTagOrder(tag, delta) {
  const order = orderedShortcutTags();
  const idx = order.indexOf(tag);
  const nextIdx = idx + delta;
  if (idx < 0 || nextIdx < 0 || nextIdx >= order.length) return;
  [order[idx], order[nextIdx]] = [order[nextIdx], order[idx]];
  saveTagOrder(order);
  renderShortcutFilters();
  renderTagManagerList();
}

async function deleteShortcutTag(tag) {
  reoliShortcuts.forEach(item => {
    item.tags = item.tags.filter(t => t !== tag);
  });
  reoliCustomTags = reoliCustomTags.filter(t => t !== tag);
  localStorage.setItem(CUSTOM_TAGS_KEY, JSON.stringify(reoliCustomTags));
  if (reoliTagMeta[tag]) {
    delete reoliTagMeta[tag];
    saveTagMeta();
  }
  saveTagOrder(orderedShortcutTags().filter(t => t !== tag));
  if (activeShortcutTag === tag) activeShortcutTag = 'Todos';
  await saveReoliShortcuts();
  renderShortcutFilters();
  renderShortcuts();
  renderTagManagerList();
  showToast(`Tag "${tag}" removida.`);
}

function renderTagManagerList() {
  const list = document.getElementById('tag-manager-list');
  if (!list) return;
  const tags = orderedShortcutTags();
  list.replaceChildren();
  if (!tags.length) {
    list.innerHTML = '<div class="empty-state"><strong>Nenhuma tag</strong><span>Crie uma tag acima para organizar seus atalhos.</span></div>';
    return;
  }
  tags.forEach((tag, idx) => {
    const row = document.createElement('div');
    row.className = 'tag-manager-row';

    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'tag-manager-color';
    colorInput.value = tagColor(tag) || '#4c8dff';
    colorInput.title = `Cor da tag ${tag}`;
    colorInput.setAttribute('aria-label', `Cor da tag ${tag}`);
    colorInput.addEventListener('change', () => {
      reoliTagMeta[tag] = { ...(reoliTagMeta[tag] || {}), color: colorInput.value };
      saveTagMeta();
      renderShortcutFilters();
    });

    const nameWrap = document.createElement('div');
    nameWrap.className = 'tag-manager-name-wrap';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'tag-manager-name';
    nameInput.value = tag;
    nameInput.maxLength = 32;
    nameInput.setAttribute('aria-label', `Renomear tag ${tag}`);
    const commitRename = async () => {
      const next = nameInput.value.trim();
      if (!next) { nameInput.value = tag; return; }
      if (next !== tag) {
        const renamed = await renameShortcutTag(tag, next);
        if (renamed) {
          renderTagManagerList();
          showToast(`Tag "${tag}" atualizada.`);
        }
      }
    };
    nameInput.addEventListener('blur', commitRename);
    nameInput.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); nameInput.blur(); }
      if (event.key === 'Escape') { nameInput.value = tag; nameInput.blur(); }
    });
    const usageCount = reoliShortcuts.filter(item => item.tags.includes(tag)).length;
    const countEl = document.createElement('span');
    countEl.className = 'tag-manager-count';
    countEl.textContent = `${usageCount} atalho${usageCount === 1 ? '' : 's'}`;
    nameWrap.append(nameInput, countEl);

    const actions = document.createElement('div');
    actions.className = 'tag-manager-row-actions';
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'bookmark-action-btn';
    upBtn.title = 'Mover para cima';
    upBtn.setAttribute('aria-label', `Mover ${tag} para cima`);
    upBtn.disabled = idx === 0;
    upBtn.append(ReoliIcons.create('arrowUp', 14));
    upBtn.addEventListener('click', () => moveShortcutTagOrder(tag, -1));

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'bookmark-action-btn';
    downBtn.title = 'Mover para baixo';
    downBtn.setAttribute('aria-label', `Mover ${tag} para baixo`);
    downBtn.disabled = idx === tags.length - 1;
    downBtn.append(ReoliIcons.create('arrowDown', 14));
    downBtn.addEventListener('click', () => moveShortcutTagOrder(tag, 1));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'bookmark-action-btn danger';
    delBtn.title = `Excluir tag ${tag}`;
    delBtn.setAttribute('aria-label', `Excluir tag ${tag}`);
    delBtn.append(ReoliIcons.create('trash', 14));
    delBtn.addEventListener('click', () => {
      if (usageCount > 0 && !confirm(`Remover a tag "${tag}" de ${usageCount} atalho(s)?`)) return;
      deleteShortcutTag(tag);
    });

    actions.append(upBtn, downBtn, delBtn);
    row.append(colorInput, nameWrap, actions);
    list.append(row);
  });
}

function createAddShortcutCard() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'shortcut-card add-shortcut-card';
  const icon = document.createElement('span');
  icon.className = 'shortcut-icon-wrapper add-shortcut-icon';
  icon.textContent = '+';
  const label = document.createElement('strong');
  label.className = 'shortcut-title';
  label.textContent = 'Adicionar';
  button.append(icon, label);
  button.addEventListener('click', () => openShortcutPopup());
  button.addEventListener('dragover', event => {
    if (!draggedShortcutIds.length) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.drop-before, .drop-after, .drop-group').forEach(item => item.classList.remove('drop-before', 'drop-after', 'drop-group'));
    button.classList.add('drop-end');
  });
  button.addEventListener('dragleave', event => { if (!button.contains(event.relatedTarget)) button.classList.remove('drop-end'); });
  button.addEventListener('drop', async event => {
    event.preventDefault();
    const count = draggedShortcutIds.length;
    moveBatchToEnd();
    await saveShortcutDrop(`${count} atalho${count === 1 ? '' : 's'} movido${count === 1 ? '' : 's'} para o fim.`);
    finishShortcutDrag();
  });
  return button;
}

function openShortcutGroup(groupId) {
  activeShortcutGroupId = groupId;
  activeShortcutTag = 'Todos';
  clearShortcutSelection();
  renderShortcutFilters();
  renderShortcuts();
}

function openShortcutGroupPopup(group = null, shortcutIds = [...selectedShortcutIds]) {
  const popup = document.getElementById('shortcut-group-popup');
  pendingGroupShortcutIds = shortcutIds;
  document.getElementById('shortcut-group-popup-title').textContent = group ? 'Renomear grupo' : 'Novo grupo';
  document.getElementById('shortcut-group-id').value = group?.id || '';
  document.getElementById('shortcut-group-input').value = group?.name || '';
  document.getElementById('shortcut-group-help').textContent = group
    ? 'Os atalhos do grupo serão preservados.'
    : pendingGroupShortcutIds.length ? `${pendingGroupShortcutIds.length} atalho(s) serão movidos para este grupo.` : 'O grupo será criado vazio.';
  popup.showPopover();
  document.getElementById('shortcut-group-input').focus();
}

async function deleteShortcutGroup(group) {
  if (!confirm(`Excluir o grupo “${group.name}”? Os atalhos voltarão para a tela principal.`)) return;
  reoliShortcutGroups = reoliShortcutGroups.filter(item => item.id !== group.id);
  reoliShortcuts.forEach(item => { if (item.groupId === group.id) item.groupId = null; });
  if (activeShortcutGroupId === group.id) activeShortcutGroupId = null;
  await saveReoliShortcuts();
  renderShortcutFilters();
  renderShortcuts();
  showToast('Grupo excluído. Os atalhos foram preservados.');
}

function createShortcutGroupCard(group) {
  const card = document.createElement('article');
  card.className = 'shortcut-card shortcut-group-card';
  card.dataset.groupId = group.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  const count = reoliShortcuts.filter(item => item.groupId === group.id).length;
  const icon = document.createElement('span');
  icon.className = 'shortcut-icon-wrapper';
  icon.textContent = '▰';
  const title = document.createElement('strong');
  title.className = 'shortcut-title';
  title.textContent = group.name;
  const total = document.createElement('span');
  total.className = 'shortcut-group-count';
  total.textContent = `${count} atalho${count === 1 ? '' : 's'}`;
  card.append(icon, title, total);
  if (shortcutCustomizeMode) {
    const actions = document.createElement('span');
    actions.className = 'shortcut-actions';
    actions.append(
      createShortcutAction(`Renomear ${group.name}`, 'pencil', () => openShortcutGroupPopup(group, [])),
      createShortcutAction(`Excluir ${group.name}`, 'trash', () => deleteShortcutGroup(group), true)
    );
    card.append(actions);
  }
  card.addEventListener('click', event => { if (!event.target.closest('button')) openShortcutGroup(group.id); });
  card.addEventListener('keydown', event => { if (event.key === 'Enter') openShortcutGroup(group.id); });
  card.addEventListener('dragover', event => {
    if (!draggedShortcutIds.length) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    document.querySelectorAll('.drop-before, .drop-after, .drop-group, .drop-end').forEach(item => item.classList.remove('drop-before', 'drop-after', 'drop-group', 'drop-end'));
    card.classList.add('drop-group');
  });
  card.addEventListener('dragleave', () => card.classList.remove('drop-group'));
  card.addEventListener('drop', async event => {
    event.preventDefault();
    await moveDraggedShortcutsToGroup(group);
    finishShortcutDrag();
  });
  return card;
}

function updateShortcutGroupContext() {
  const context = document.getElementById('shortcut-group-context');
  const group = reoliShortcutGroups.find(item => item.id === activeShortcutGroupId);
  context.hidden = !group;
  document.getElementById('shortcut-group-name').textContent = group?.name || '';
}

function renderShortcuts() {
  const grid = document.getElementById('shortcuts-grid');
  grid.className = `shortcuts-grid mode-${shortcutViewMode}${shortcutCustomizeMode ? ' is-customizing' : ''}`;
  grid.replaceChildren();
  updateShortcutGroupContext();
  if (!activeShortcutGroupId) reoliShortcutGroups.forEach(group => grid.append(createShortcutGroupCard(group)));
  visibleShortcuts().forEach(shortcut => grid.append(createShortcutCard(shortcut)));
  grid.append(createAddShortcutCard());
  updateShortcutSelection();
}

function setShortcutCustomizeMode(enabled) {
  shortcutCustomizeMode = enabled;
  const button = document.getElementById('customize-shortcuts-btn');
  button.classList.toggle('active', enabled);
  button.setAttribute('aria-pressed', String(enabled));
  const label = enabled ? 'Concluir personalização' : 'Personalizar atalhos';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.replaceChildren(ReoliIcons.create(enabled ? 'check' : 'sliders', 16));
  renderShortcuts();
}

function setShortcutViewMode(mode) {
  if (!VALID_SHORTCUT_MODES.includes(mode)) return;
  shortcutViewMode = mode;
  localStorage.setItem(LEGACY_VIEW_KEY, mode);
  document.querySelectorAll('.shortcut-mode-button').forEach(button => {
    const active = button.dataset.mode === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  renderShortcuts();
}

function currentDrawerIconUrl() {
  const typedIcon = document.getElementById('shortcut-icon-url').value.trim();
  if (pendingShortcutIcon) return pendingShortcutIcon;
  if (typedIcon && normalizeShortcutIcon(typedIcon)) return normalizeShortcutIcon(typedIcon);
  if (editingShortcutIcon) return editingShortcutIcon;
  const siteUrl = normalizeShortcutUrl(document.getElementById('shortcut-url').value);
  return siteUrl ? faviconUrl(siteUrl) : '';
}

function updateShortcutDrawerPreview() {
  const nameInput = document.getElementById('shortcut-name').value.trim();
  const urlInput = document.getElementById('shortcut-url').value.trim();
  const normalizedUrl = normalizeShortcutUrl(urlInput);
  const displayName = nameInput || (normalizedUrl ? shortcutDomain(normalizedUrl) : 'Novo atalho');
  document.getElementById('shortcut-preview-name').textContent = displayName;
  document.getElementById('shortcut-preview-domain').textContent = normalizedUrl ? shortcutDomain(normalizedUrl) : 'exemplo.com';
  const fallback = document.getElementById('shortcut-preview-fallback');
  const img = document.getElementById('shortcut-preview-img');
  fallback.textContent = displayName.slice(0, 1).toUpperCase();
  const src = currentDrawerIconUrl();
  if (src) {
    img.src = src;
    img.hidden = false;
    fallback.hidden = true;
    img.onerror = () => { img.hidden = true; fallback.hidden = false; };
  } else {
    img.hidden = true;
    fallback.hidden = false;
  }
  const hasCustom = Boolean(pendingShortcutIcon || document.getElementById('shortcut-icon-url').value.trim() || editingShortcutIcon);
  document.getElementById('shortcut-clear-icon-btn').hidden = !hasCustom;
  const searchQuery = document.getElementById('shortcut-icon-search-input').value.trim() || nameInput || (normalizedUrl ? shortcutDomain(normalizedUrl) : 'logo');
  document.getElementById('shortcut-google-images-link').href = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${searchQuery} logo icon`)}`;
}

function renderDrawerDomainIcons() {
  const box = document.getElementById('shortcut-domain-icons');
  const candidates = buildDomainIconCandidates(document.getElementById('shortcut-url').value);
  box.replaceChildren();
  if (!candidates.length) {
    box.hidden = true;
    return;
  }
  const activeUrl = currentDrawerIconUrl();
  candidates.forEach(item => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `icon-suggestion-btn${activeUrl === item.url ? ' active' : ''}`;
    btn.title = item.label;
    btn.setAttribute('aria-label', `Usar ícone ${item.label}`);
    const img = document.createElement('img');
    img.src = item.url;
    img.alt = '';
    img.addEventListener('error', () => btn.remove());
    btn.append(img);
    btn.addEventListener('click', () => {
      pendingShortcutIcon = '';
      editingShortcutIcon = '';
      document.getElementById('shortcut-icon-url').value = item.url;
      document.getElementById('shortcut-file-name').textContent = 'Arquivo';
      updateShortcutDrawerPreview();
      renderDrawerDomainIcons();
    });
    box.append(btn);
  });
  box.hidden = false;
}

function openShortcutPopup(shortcut = null) {
  const popup = document.getElementById('shortcut-popup');
  shortcutPopupReturnFocus = document.activeElement;
  editingShortcutIcon = shortcut?.iconUrl || '';
  editingShortcutGroupId = shortcut?.groupId || activeShortcutGroupId || null;
  pendingShortcutIcon = '';
  document.getElementById('shortcut-popup-title').textContent = shortcut?.id ? 'Editar atalho' : 'Novo atalho';
  document.getElementById('shortcut-id').value = shortcut?.id || '';
  document.getElementById('shortcut-name').value = shortcut?.name || '';
  document.getElementById('shortcut-url').value = shortcut?.url || '';
  readShortcutEditorTags = createShortcutTagEditor(document.getElementById('shortcut-tag-editor'), shortcut?.tags || []);
  document.getElementById('shortcut-icon-url').value = shortcut?.iconUrl?.startsWith('http') ? shortcut.iconUrl : '';
  document.getElementById('shortcut-file').value = '';
  document.getElementById('shortcut-file-name').textContent = shortcut?.iconUrl?.startsWith('data:image') ? 'Imagem salva' : 'Arquivo';
  document.getElementById('shortcut-icon-search-input').value = '';
  const searchResults = document.getElementById('shortcut-icon-search-results');
  searchResults.replaceChildren();
  searchResults.hidden = true;
  document.getElementById('shortcut-form-error').hidden = true;
  updateShortcutDrawerPreview();
  renderDrawerDomainIcons();
  popup.showPopover();
  document.getElementById('shortcut-name').focus();
}

function closeShortcutPopup() {
  const popup = document.getElementById('shortcut-popup');
  if (popup.matches(':popover-open')) popup.hidePopover();
  if (shortcutPopupReturnFocus?.isConnected) shortcutPopupReturnFocus.focus();
  shortcutPopupReturnFocus = null;
}

function applyPastedShortcutDataUrl(dataUrl, label = 'Imagem colada') {
  pendingShortcutIcon = dataUrl;
  editingShortcutIcon = '';
  document.getElementById('shortcut-icon-url').value = '';
  document.getElementById('shortcut-file-name').textContent = label;
  updateShortcutDrawerPreview();
}

function readShortcutImage(file) {
  if (!file) return;
  if (!file.type.startsWith('image/') || file.size > 1.5 * 1024 * 1024) {
    showToast('Escolha uma imagem de até 1,5 MB.');
    return;
  }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    applyPastedShortcutDataUrl(String(reader.result || ''), file.name);
  });
  reader.readAsDataURL(file);
}

async function loadAndRecoverShortcuts() {
  try {
    const savedCustomTags = JSON.parse(localStorage.getItem(CUSTOM_TAGS_KEY) || '[]');
    reoliCustomTags = Array.isArray(savedCustomTags) ? normalizeTags(savedCustomTags) : [];
  } catch { reoliCustomTags = []; }
  try {
    const savedMeta = JSON.parse(localStorage.getItem(TAG_META_KEY) || '{}');
    reoliTagMeta = savedMeta && typeof savedMeta === 'object' ? savedMeta : {};
  } catch { reoliTagMeta = {}; }
  const values = await ReoliStorage.get(['reolitab_shortcuts', 'reolitab_shortcut_groups']);
  reoliShortcutGroups = Array.isArray(values.reolitab_shortcut_groups)
    ? values.reolitab_shortcut_groups
      .filter(item => item && typeof item === 'object' && item.id && String(item.name || '').trim())
      .map(item => ({ id: String(item.id), name: String(item.name).trim().slice(0, 40) }))
    : [];
  const current = Array.isArray(values.reolitab_shortcuts)
    ? values.reolitab_shortcuts.map(normalizeShortcut).filter(Boolean)
    : [];
  const legacy = readLegacyShortcuts();
  let recovered = false;
  if (legacy.length && (!current.length || isReplacementDefaultList(current))) {
    reoliShortcuts = legacy;
    recovered = true;
  } else if (legacy.length && current.length) {
    reoliShortcuts = mergeShortcutLists(legacy, current);
    recovered = reoliShortcuts.length > current.length;
  } else if (!Array.isArray(values.reolitab_shortcuts) || isReplacementDefaultList(current)) {
    reoliShortcuts = DEFAULT_SHORTCUTS.map(normalizeShortcut);
  } else {
    reoliShortcuts = current;
  }
  await saveReoliShortcuts();
  if (recovered && !localStorage.getItem('reolitab_shortcuts_recovered_v58')) {
    localStorage.setItem('reolitab_shortcuts_recovered_v58', '1');
    setTimeout(() => showToast(`${legacy.length} atalhos antigos recuperados.`), 200);
  }
}

async function runDrawerIconSearch() {
  const input = document.getElementById('shortcut-icon-search-input');
  const resultsEl = document.getElementById('shortcut-icon-search-results');
  const query = input.value.trim() || document.getElementById('shortcut-name').value.trim();
  if (!query) {
    showToast('Digite algo para buscar ícones (ex.: youtube, code, ai).');
    input.focus();
    return;
  }
  resultsEl.hidden = false;
  resultsEl.innerHTML = '<p class="shortcut-icon-search-empty">Buscando ícones…</p>';
  try {
    const icons = await searchIconifyIcons(query);
    resultsEl.replaceChildren();
    if (!icons.length) {
      resultsEl.innerHTML = '<p class="shortcut-icon-search-empty">Nenhum ícone encontrado. Tente outra palavra em inglês.</p>';
      return;
    }
    icons.forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'icon-suggestion-btn';
      btn.title = item.id;
      btn.setAttribute('aria-label', `Selecionar ícone ${item.id}`);
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = '';
      img.loading = 'lazy';
      btn.append(img);
      btn.addEventListener('click', () => {
        pendingShortcutIcon = '';
        editingShortcutIcon = '';
        document.getElementById('shortcut-icon-url').value = item.url;
        document.getElementById('shortcut-file-name').textContent = 'Arquivo';
        updateShortcutDrawerPreview();
        resultsEl.querySelectorAll('.active').forEach(el => el.classList.remove('active'));
        btn.classList.add('active');
      });
      resultsEl.append(btn);
    });
  } catch {
    resultsEl.innerHTML = '<p class="shortcut-icon-search-empty">Erro ao buscar. Use o botão ao lado para abrir o Google Imagens.</p>';
  }
}

function initQuickTagCreator() {
  const openBtn = document.getElementById('quick-new-tag-btn');
  const form = document.getElementById('quick-new-tag-form');
  const input = document.getElementById('quick-new-tag-input');
  const cancelBtn = document.getElementById('quick-new-tag-cancel');
  let pendingDropIds = [];
  const close = () => { form.hidden = true; openBtn.hidden = false; input.value = ''; pendingDropIds = []; };
  openBtn.addEventListener('click', () => {
    pendingDropIds = [];
    openBtn.hidden = true;
    form.hidden = false;
    input.focus();
  });
  openBtn.addEventListener('dragover', event => {
    if (!draggedShortcutIds.length) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    openBtn.classList.add('drop-tag');
  });
  openBtn.addEventListener('dragleave', () => openBtn.classList.remove('drop-tag'));
  openBtn.addEventListener('drop', event => {
    event.preventDefault();
    pendingDropIds = [...draggedShortcutIds];
    finishShortcutDrag();
    openBtn.hidden = true;
    form.hidden = false;
    input.focus();
  });
  cancelBtn.addEventListener('click', close);
  input.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const created = addCustomTagToCatalog(input.value);
    if (!created) return;
    const idsToMove = [...pendingDropIds];
    close();
    if (idsToMove.length) {
      await moveShortcutIdsToTag(idsToMove, created);
      return;
    }
    activeShortcutTag = created;
    renderShortcutFilters();
    renderShortcuts();
    showToast(`Tag "${created}" criada.`);
  });

  const managerPopup = document.getElementById('tag-manager-popup');
  document.getElementById('manage-tags-btn')?.addEventListener('click', () => {
    renderTagManagerList();
    managerPopup.showPopover();
  });
  document.getElementById('close-tag-manager-btn')?.addEventListener('click', () => {
    if (managerPopup.matches(':popover-open')) managerPopup.hidePopover();
  });
  document.getElementById('tag-manager-add-form')?.addEventListener('submit', event => {
    event.preventDefault();
    const nameEl = document.getElementById('tag-manager-new-name');
    const colorEl = document.getElementById('tag-manager-new-color');
    const created = addCustomTagToCatalog(nameEl.value);
    if (!created) return;
    reoliTagMeta[created] = { color: colorEl.value };
    saveTagMeta();
    nameEl.value = '';
    renderShortcutFilters();
    renderTagManagerList();
    showToast(`Tag "${created}" criada.`);
  });
}

function initDrawerMediaTools() {
  const popup = document.getElementById('shortcut-popup');
  const nameInput = document.getElementById('shortcut-name');
  const urlInput = document.getElementById('shortcut-url');
  const iconUrlInput = document.getElementById('shortcut-icon-url');
  const searchInput = document.getElementById('shortcut-icon-search-input');

  nameInput.addEventListener('input', updateShortcutDrawerPreview);
  urlInput.addEventListener('input', () => {
    updateShortcutDrawerPreview();
    renderDrawerDomainIcons();
  });
  iconUrlInput.addEventListener('input', () => {
    if (iconUrlInput.value.trim()) {
      pendingShortcutIcon = '';
      editingShortcutIcon = '';
    }
    updateShortcutDrawerPreview();
  });
  document.getElementById('shortcut-clear-icon-btn').addEventListener('click', () => {
    pendingShortcutIcon = '';
    editingShortcutIcon = '';
    iconUrlInput.value = '';
    document.getElementById('shortcut-file').value = '';
    document.getElementById('shortcut-file-name').textContent = 'Arquivo';
    updateShortcutDrawerPreview();
    renderDrawerDomainIcons();
  });
  document.getElementById('shortcut-paste-image-btn').addEventListener('click', async () => {
    try {
      const dataUrl = await readClipboardImageDataUrl();
      applyPastedShortcutDataUrl(dataUrl, 'Imagem colada');
      showToast('Imagem colada da área de transferência.');
    } catch (error) {
      showToast(error.message || 'Nenhuma imagem na área de transferência.');
    }
  });
  popup.addEventListener('paste', async event => {
    const items = [...(event.clipboardData?.items || [])];
    const imageItem = items.find(item => item.type.startsWith('image/'));
    if (!imageItem) return;
    const blob = imageItem.getAsFile();
    if (!blob) return;
    event.preventDefault();
    try {
      const dataUrl = await blobToCompactDataUrl(blob);
      applyPastedShortcutDataUrl(dataUrl, 'Imagem colada');
      showToast('Imagem colada da área de transferência.');
    } catch {
      showToast('Não foi possível ler a imagem colada.');
    }
  });
  document.getElementById('shortcut-icon-search-btn').addEventListener('click', runDrawerIconSearch);
  searchInput.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    runDrawerIconSearch();
  });
}

async function initShortcutsModule() {
  await loadAndRecoverShortcuts();
  ReoliIcons.mountAll();
  renderShortcutFilters();
  setShortcutViewMode(shortcutViewMode);
  initShortcutEditing();
  initQuickTagCreator();
  initDrawerMediaTools();
  document.getElementById('add-shortcut-btn').addEventListener('click', () => openShortcutPopup());
  document.getElementById('customize-shortcuts-btn').addEventListener('click', () => setShortcutCustomizeMode(!shortcutCustomizeMode));
  document.getElementById('shortcut-group-back').addEventListener('click', () => openShortcutGroup(null));
  document.getElementById('clear-shortcut-selection-btn').addEventListener('click', clearShortcutSelection);
  document.getElementById('apply-selection-tag-btn').addEventListener('click', async () => {
    const input = document.getElementById('selection-tag-input');
    const tagsToAdd = normalizeTags(input.value);
    if (!tagsToAdd.length || !selectedShortcutIds.size) return;
    tagsToAdd.forEach(tag => addCustomTagToCatalog(tag));
    reoliShortcuts.forEach(item => {
      if (!selectedShortcutIds.has(item.id)) return;
      const merged = [...item.tags];
      tagsToAdd.forEach(tag => {
        if (merged.length < 12 && !merged.some(t => t.toLocaleLowerCase('pt-BR') === tag.toLocaleLowerCase('pt-BR'))) {
          merged.push(tag);
        }
      });
      item.tags = merged;
    });
    input.value = '';
    await saveReoliShortcuts();
    renderShortcutFilters();
    renderShortcuts();
    showToast(`Tag aplicada a ${selectedShortcutIds.size} atalho(s).`);
  });
  const createGroupButton = document.getElementById('create-shortcut-group-btn');
  createGroupButton.addEventListener('click', () => openShortcutGroupPopup(null));
  createGroupButton.addEventListener('dragover', event => { if (draggedShortcutIds.length) event.preventDefault(); });
  createGroupButton.addEventListener('drop', event => { event.preventDefault(); openShortcutGroupPopup(null, draggedShortcutIds); });
  document.querySelectorAll('.shortcut-mode-button').forEach(button => button.addEventListener('click', () => setShortcutViewMode(button.dataset.mode)));
  document.getElementById('close-shortcut-popup-btn').addEventListener('click', closeShortcutPopup);
  document.getElementById('cancel-shortcut-popup-btn').addEventListener('click', closeShortcutPopup);
  document.getElementById('shortcut-file').addEventListener('change', event => readShortcutImage(event.target.files[0]));
  const groupPopup = document.getElementById('shortcut-group-popup');
  const closeGroupPopup = () => { if (groupPopup.matches(':popover-open')) groupPopup.hidePopover(); pendingGroupShortcutIds = []; };
  document.getElementById('close-shortcut-group-popup-btn').addEventListener('click', closeGroupPopup);
  document.getElementById('cancel-shortcut-group-popup-btn').addEventListener('click', closeGroupPopup);
  document.getElementById('shortcut-group-form').addEventListener('submit', async event => {
    event.preventDefault();
    const id = document.getElementById('shortcut-group-id').value;
    const name = document.getElementById('shortcut-group-input').value.trim();
    if (!name) return;
    if (id) {
      const group = reoliShortcutGroups.find(item => item.id === id);
      if (group) group.name = name;
    } else {
      const groupId = crypto.randomUUID();
      reoliShortcutGroups.push({ id: groupId, name });
      pendingGroupShortcutIds.forEach(shortcutId => {
        const shortcut = reoliShortcuts.find(item => item.id === shortcutId);
        if (shortcut) shortcut.groupId = groupId;
      });
    }
    await saveReoliShortcuts();
    closeGroupPopup();
    clearShortcutSelection();
    renderShortcuts();
    showToast(id ? 'Grupo renomeado.' : 'Grupo criado.');
  });
  document.getElementById('shortcut-form').addEventListener('submit', async event => {
    event.preventDefault();
    const id = document.getElementById('shortcut-id').value;
    const name = document.getElementById('shortcut-name').value.trim();
    const url = normalizeShortcutUrl(document.getElementById('shortcut-url').value);
    const tags = readShortcutEditorTags();
    const typedIcon = document.getElementById('shortcut-icon-url').value.trim();
    const iconUrl = pendingShortcutIcon || normalizeShortcutIcon(typedIcon) || editingShortcutIcon || null;
    const error = document.getElementById('shortcut-form-error');
    if (!name || !url || (typedIcon && !normalizeShortcutIcon(typedIcon))) {
      error.textContent = 'Informe nome e endereço válidos. O ícone deve usar http ou https.';
      error.hidden = false;
      return;
    }
    const next = { id: id || crypto.randomUUID(), name, url, tags: tags.length ? tags : ['Geral'], iconUrl, groupId: editingShortcutGroupId };
    const index = reoliShortcuts.findIndex(item => item.id === id);
    if (index >= 0) reoliShortcuts[index] = next;
    else reoliShortcuts.push(next);
    await saveReoliShortcuts();
    if (!id && activeShortcutTag !== 'Todos' && !next.tags.includes(activeShortcutTag)) activeShortcutTag = 'Todos';
    renderShortcutFilters();
    renderShortcuts();
    closeShortcutPopup();
    showToast(id ? 'Atalho atualizado.' : 'Atalho criado.');
  });
}
