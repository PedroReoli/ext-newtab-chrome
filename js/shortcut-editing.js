/* global ReoliIcons, showToast, reoliShortcuts, activeShortcutGroupId, activeShortcutTag,
          orderedShortcutTags, normalizeTags, normalizeShortcutUrl, shortcutDomain,
          openShortcutPopup, saveReoliShortcuts, renderShortcutFilters, renderShortcuts, selectedShortcutIds */

function createShortcutTagEditor(container, initialTags = []) {
  const tags = [...initialTags];
  const field = document.createElement('label');
  field.className = 'field';
  const label = document.createElement('span');
  label.textContent = 'Tags';
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 160;
  input.placeholder = 'Digite ou escolha uma tag';
  const suggestions = document.createElement('datalist');
  suggestions.id = `${container.id}-suggestions`;
  input.setAttribute('list', suggestions.id);
  orderedShortcutTags().forEach(tag => suggestions.append(new Option(tag, tag)));
  field.append(label, input);

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'button button-secondary';
  add.textContent = 'Adicionar';
  const row = document.createElement('div');
  row.className = 'shortcut-tag-entry';
  row.append(field, add);
  const chips = document.createElement('div');
  chips.className = 'shortcut-tag-chips';
  chips.setAttribute('aria-live', 'polite');
  container.replaceChildren(row, suggestions, chips);

  function renderTags() {
    chips.replaceChildren();
    tags.forEach((tag, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'tag-pill';
      chip.textContent = tag;
      chip.append(ReoliIcons.create('x', 12));
      chip.setAttribute('aria-label', `Remover tag ${tag}`);
      chip.addEventListener('click', () => {
        tags.splice(index, 1);
        renderTags();
        input.focus();
      });
      chips.append(chip);
    });
  }

  function addTags() {
    const catalog = [...tags, ...orderedShortcutTags()];
    for (const tag of normalizeTags(input.value)) {
      const existing = catalog.find(item => item.toLocaleLowerCase('pt-BR') === tag.toLocaleLowerCase('pt-BR'));
      if (tags.length < 12 && !tags.includes(existing || tag)) {
        tags.push(existing || tag);
        catalog.push(existing || tag);
      }
    }
    input.value = '';
    renderTags();
  }

  add.addEventListener('click', () => { addTags(); input.focus(); });
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    addTags();
  });
  renderTags();
  return () => { addTags(); return [...tags]; };
}

function openShortcutContext(event, card, shortcut, confirmDelete = false) {
  const popup = document.getElementById('shortcut-context');
  if (popup.matches(':popover-open')) popup.hidePopover();
  card.focus({ preventScroll: true });
  const title = document.getElementById('shortcut-context-title');
  const actions = document.getElementById('shortcut-context-actions');
  title.textContent = shortcut.name;
  title.title = shortcut.name;
  const rect = card.getBoundingClientRect();
  const x = event?.clientX || rect.left;
  const y = event?.clientY || rect.bottom;

  function action(label, handler, icon, danger = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `shortcut-context-action${danger ? ' danger' : ''}`;
    if (icon) button.append(ReoliIcons.create(icon, 15));
    button.append(label);
    button.addEventListener('click', handler);
    return button;
  }

  function position() {
    popup.style.left = `${Math.max(8, Math.min(x, innerWidth - popup.offsetWidth - 8))}px`;
    popup.style.top = `${Math.max(8, Math.min(y, innerHeight - popup.offsetHeight - 8))}px`;
  }

  function confirmRemoval() {
    title.textContent = `Excluir “${shortcut.name}”?`;
    title.title = title.textContent;
    const cancel = action('Cancelar', () => { popup.hidePopover(); card.focus(); });
    const remove = action('Excluir atalho', async () => {
      remove.disabled = true;
      const previous = reoliShortcuts;
      reoliShortcuts = previous.filter(item => item.id !== shortcut.id);
      try {
        await saveReoliShortcuts();
      } catch {
        reoliShortcuts = previous;
        remove.disabled = false;
        showToast('Não foi possível excluir o atalho.');
        return;
      }
      if (popup.matches(':popover-open')) popup.hidePopover();
      selectedShortcutIds.delete(shortcut.id);
      renderShortcutFilters();
      renderShortcuts();
      document.getElementById('add-shortcut-btn').focus();
      showToast('Atalho excluído.');
    }, 'trash', true);
    actions.replaceChildren(cancel, remove);
    position();
    cancel.focus();
  }

  const edit = action('Editar atalho', () => {
    popup.hidePopover();
    card.focus();
    openShortcutPopup(shortcut);
  }, 'pencil');
  actions.replaceChildren(edit, action('Excluir…', confirmRemoval, 'trash', true));
  popup.showPopover();
  if (confirmDelete) confirmRemoval();
  else { position(); edit.focus(); }
}

function deleteShortcut(id) {
  const shortcut = reoliShortcuts.find(item => item.id === id);
  const card = document.querySelector(`[data-shortcut-id="${CSS.escape(id)}"]`);
  if (card && shortcut) openShortcutContext(null, card, shortcut, true);
}

function parsePastedShortcutLinks(text) {
  const urls = new Set();
  for (const match of text.matchAll(/(?:https?:\/\/|\bwww\.)[^\s<>"`]+/gi)) {
    let candidate = match[0].replace(/[.,;!?\]}]+$/, '');
    while (candidate.endsWith(')') && candidate.split(')').length > candidate.split('(').length) {
      candidate = candidate.slice(0, -1);
    }
    const url = normalizeShortcutUrl(candidate);
    if (url) urls.add(url);
  }
  if (!urls.size && /^(?:[\p{L}\d-]+\.)+[\p{L}]{2,}(?:[/?#][^\s]*)?$/iu.test(text.trim())) {
    const url = normalizeShortcutUrl(text);
    if (url) urls.add(url);
  }
  return [...urls];
}

function initShortcutEditing() {
  const dialog = document.getElementById('shortcut-import');
  const source = document.getElementById('shortcut-import-source');
  const review = document.getElementById('shortcut-import-review');
  const cards = document.getElementById('shortcut-import-cards');
  const title = document.getElementById('shortcut-import-title');
  const input = document.getElementById('shortcut-import-text');
  const submit = document.getElementById('shortcut-import-submit');
  const error = document.getElementById('shortcut-import-error');
  let entries = [];
  let readBatchTags;
  let saving = false;
  const showError = message => { error.textContent = message; error.hidden = false; };

  function openSource() {
    entries = [];
    title.textContent = 'Colar links';
    submit.textContent = 'Revisar links';
    input.value = '';
    source.hidden = false;
    review.hidden = true;
    error.hidden = true;
    dialog.showModal();
    input.focus();
  }

  function reviewLinks(urls) {
    if (urls.length === 1) {
      if (dialog.open) dialog.close();
      openShortcutPopup({ url: urls[0], name: shortcutDomain(urls[0]).slice(0, 60) });
      return;
    }
    if (!dialog.open) openSource();
    if (!urls.length) { showError('Cole pelo menos um link válido.'); return; }
    if (urls.length > 100) { showError('Cole até 100 links por vez.'); return; }
    error.hidden = true;
    cards.replaceChildren();
    entries = urls.map((url, index) => {
      const row = document.createElement('div');
      row.className = 'shortcut-import-card';
      const name = document.createElement('input');
      name.type = 'text';
      name.required = true;
      name.maxLength = 60;
      name.value = shortcutDomain(url).slice(0, 60);
      name.setAttribute('aria-label', `Nome do atalho ${index + 1}`);
      const address = document.createElement('small');
      address.textContent = url;
      address.title = url;
      const details = document.createElement('div');
      details.append(name, address);
      const include = document.createElement('input');
      include.type = 'checkbox';
      include.checked = true;
      include.setAttribute('aria-label', `Incluir link ${index + 1}`);
      include.addEventListener('change', () => { name.disabled = !include.checked; });
      row.append(include, details);
      cards.append(row);
      return { url, name, include };
    });
    source.hidden = true;
    review.hidden = false;
    title.textContent = urls.length === 1 ? 'Revisar atalho' : `Revisar ${urls.length} atalhos`;
    submit.textContent = 'Adicionar atalhos';
    readBatchTags = createShortcutTagEditor(document.getElementById('shortcut-import-tags'));
    entries[0].name.focus();
  }

  document.getElementById('paste-shortcuts-btn').addEventListener('click', openSource);
  document.getElementById('shortcut-import-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  document.addEventListener('paste', event => {
    if (document.getElementById('shortcuts-view').hidden || dialog.open || document.querySelector(':popover-open')) return;
    if (event.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const pasted = event.clipboardData?.getData('text/plain') || '';
    if (pasted.length > 50000) { showToast('Cole até 50 mil caracteres por vez.'); return; }
    const urls = parsePastedShortcutLinks(pasted);
    if (!urls.length) return;
    event.preventDefault();
    reviewLinks(urls);
  });

  document.getElementById('shortcut-import-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (saving) return;
    if (!entries.length) {
      reviewLinks(parsePastedShortcutLinks(input.value));
      return;
    }
    const chosen = entries.filter(entry => entry.include.checked);
    if (!chosen.length) { showError('Marque pelo menos um link para adicionar.'); return; }
    if (chosen.some(entry => !entry.name.value.trim())) { showError('Preencha os nomes dos atalhos marcados.'); return; }
    const tags = readBatchTags();
    const previous = reoliShortcuts;
    reoliShortcuts = previous.concat(chosen.map(entry => ({
      id: crypto.randomUUID(),
      name: entry.name.value.trim(),
      url: entry.url,
      tags: tags.length ? tags : ['Geral'],
      iconUrl: null,
      groupId: activeShortcutGroupId
    })));
    saving = true;
    submit.disabled = true;
    const cancel = document.getElementById('shortcut-import-cancel');
    cancel.disabled = true;
    try {
      await saveReoliShortcuts();
      activeShortcutTag = 'Todos';
      renderShortcutFilters();
      renderShortcuts();
      dialog.close();
      showToast(chosen.length === 1 ? 'Atalho adicionado.' : `${chosen.length} atalhos adicionados.`);
    } catch {
      reoliShortcuts = previous;
      showError('Não foi possível salvar os atalhos. Tente novamente.');
    } finally {
      saving = false;
      submit.disabled = false;
      cancel.disabled = false;
    }
  });
}
