/* global chrome, ReoliStorage, ReoliIcons, BookmarkBridge, showToast */
let bookmarkTree = [];
let bookmarkCustomizations = {};
let activeBookmarkFolderId = '1';
let bookmarkSearchQuery = '';
let draggedBookmarkId = null;

function hasChromeBookmarks() {
  return typeof chrome !== 'undefined' && Boolean(chrome.bookmarks);
}

function findNodeInTree(nodes, id) {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (Array.isArray(node.children)) {
      const hit = findNodeInTree(node.children, id);
      if (hit) return hit;
    }
  }
  return null;
}

function buildFolderPath(nodes, targetId, trail = []) {
  for (const node of nodes) {
    if (node.id === targetId) return [...trail, node];
    if (Array.isArray(node.children)) {
      const found = buildFolderPath(node.children, targetId, [...trail, node]);
      if (found) return found;
    }
  }
  return null;
}

function flattenFolders(nodes, depth = 0, excludeId = null, out = []) {
  for (const node of nodes) {
    if (node.id === excludeId) continue;
    if (!node.url) {
      if (node.id !== '0') out.push({ id: node.id, title: node.title || 'Pasta', depth });
      if (Array.isArray(node.children)) flattenFolders(node.children, node.id === '0' ? depth : depth + 1, excludeId, out);
    }
  }
  return out;
}

function getDefaultFolderId(tree) {
  if (findNodeInTree(tree, '1')) return '1';
  const root = tree[0];
  const firstChild = root?.children?.find(child => !child.url);
  return firstChild?.id || root?.id || '1';
}

function populateFolderSelect(selectEl, selectedId, excludeId = null) {
  const folders = flattenFolders(bookmarkTree, 0, excludeId);
  selectEl.replaceChildren();
  folders.forEach(folder => {
    const indent = '\u00A0\u00A0'.repeat(folder.depth);
    const option = new Option(`${indent}${folder.title}`, folder.id);
    if (folder.id === selectedId) option.selected = true;
    selectEl.append(option);
  });
}

function renderBookmarkBreadcrumbs() {
  const nav = document.getElementById('bookmarks-breadcrumbs');
  if (!nav) return;
  if (bookmarkSearchQuery.trim()) {
    const label = document.createElement('span');
    label.className = 'breadcrumb-btn';
    label.setAttribute('aria-current', 'location');
    label.textContent = `Resultados para "${bookmarkSearchQuery.trim()}"`;
    nav.replaceChildren(label);
    return;
  }
  const path = (buildFolderPath(bookmarkTree, activeBookmarkFolderId) || []).filter(node => node.id !== '0');
  nav.replaceChildren();
  path.forEach((node, index) => {
    if (index > 0) {
      const sep = document.createElement('span');
      sep.className = 'breadcrumb-sep';
      sep.textContent = '/';
      nav.append(sep);
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'breadcrumb-btn';
    btn.textContent = node.title || 'Pasta';
    if (index === path.length - 1) btn.setAttribute('aria-current', 'location');
    btn.addEventListener('click', () => {
      activeBookmarkFolderId = node.id;
      renderBookmarksView();
    });
    nav.append(btn);
  });
}

function renderBookmarkTree() {
  const container = document.getElementById('bookmarks-tree');
  if (!container) return;
  const folders = flattenFolders(bookmarkTree);
  if (!folders.length) {
    container.replaceChildren();
    return;
  }
  container.replaceChildren();
  folders.forEach(folder => {
    const node = findNodeInTree(bookmarkTree, folder.id);
    const custom = bookmarkCustomizations[folder.id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tree-folder-btn${folder.id === activeBookmarkFolderId && !bookmarkSearchQuery ? ' active' : ''}`;
    btn.style.paddingLeft = `${8 + folder.depth * 14}px`;
    btn.setAttribute('role', 'treeitem');
    if (custom?.emoji) {
      const em = document.createElement('span');
      em.textContent = custom.emoji;
      btn.append(em);
    } else {
      btn.append(ReoliIcons.create('folder', 15));
    }
    const name = document.createElement('span');
    name.textContent = folder.title;
    const count = document.createElement('span');
    count.className = 'tree-folder-count';
    count.textContent = String(node?.children?.length || 0);
    btn.append(name, count);
    btn.addEventListener('click', () => {
      bookmarkSearchQuery = '';
      const searchInput = document.getElementById('bookmarks-search');
      if (searchInput) searchInput.value = '';
      activeBookmarkFolderId = folder.id;
      renderBookmarksView();
    });

    btn.addEventListener('dragover', event => {
      if (!draggedBookmarkId || draggedBookmarkId === folder.id) return;
      event.preventDefault();
      btn.classList.add('drop-target');
    });
    btn.addEventListener('dragleave', () => btn.classList.remove('drop-target'));
    btn.addEventListener('drop', async event => {
      event.preventDefault();
      btn.classList.remove('drop-target');
      if (!draggedBookmarkId || draggedBookmarkId === folder.id) return;
      await moveBookmarkTo(draggedBookmarkId, folder.id);
    });
    container.append(btn);
  });
}

function faviconForBookmark(url) {
  try {
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(url).hostname)}&sz=64`;
  } catch {
    return '';
  }
}

function createActionButton(iconName, label, onClick, danger = false) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `bookmark-action-btn${danger ? ' danger' : ''}`;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.append(ReoliIcons.create(iconName, 14));
  btn.addEventListener('click', event => {
    event.stopPropagation();
    onClick();
  });
  return btn;
}

async function moveBookmarkTo(id, parentId, index) {
  try {
    await BookmarkBridge.execute('bookmarks_move', { id, parentId, index }, chrome.bookmarks, chrome.storage.local);
    await refreshBookmarksData();
    showToast('Favorito reorganizado.');
  } catch (error) {
    showToast(`Erro ao mover: ${error.message}`);
  }
}

async function deleteBookmarkItem(item) {
  const isFolder = !item.url;
  const childCount = item.children?.length || 0;
  const msg = isFolder && childCount > 0
    ? `Excluir a pasta "${item.title}" e todos os ${childCount} itens dentro dela?`
    : `Excluir "${item.title}" dos favoritos do Chrome?`;
  if (!confirm(msg)) return;
  try {
    await BookmarkBridge.execute('bookmarks_delete', { id: item.id, recursive: isFolder && childCount > 0 }, chrome.bookmarks, chrome.storage.local);
    if (activeBookmarkFolderId === item.id) activeBookmarkFolderId = item.parentId || getDefaultFolderId(bookmarkTree);
    await refreshBookmarksData();
    showToast(isFolder ? 'Pasta excluída.' : 'Favorito excluído.');
  } catch (error) {
    showToast(`Não foi possível excluir: ${error.message}`);
  }
}

function openBookmarkPopup({ mode, kind, item = null, parentId = activeBookmarkFolderId }) {
  const popup = document.getElementById('bookmark-popup');
  const titleEl = document.getElementById('bookmark-popup-title');
  const idInput = document.getElementById('bookmark-id');
  const kindInput = document.getElementById('bookmark-kind');
  const nameInput = document.getElementById('bookmark-title');
  const urlField = document.getElementById('bookmark-url-field');
  const urlInput = document.getElementById('bookmark-url');
  const parentField = document.getElementById('bookmark-parent-field');
  const parentSelect = document.getElementById('bookmark-parent');
  const emojiInput = document.getElementById('bookmark-emoji');
  const colorInput = document.getElementById('bookmark-color');
  const useColorInput = document.getElementById('bookmark-use-color');
  const iconField = document.getElementById('bookmark-icon-url-field');
  const iconInput = document.getElementById('bookmark-icon-url');
  const tagsInput = document.getElementById('bookmark-tags');
  const noteInput = document.getElementById('bookmark-note');
  const errorEl = document.getElementById('bookmark-form-error');

  errorEl.hidden = true;
  const isFolder = kind === 'folder';
  idInput.value = item ? item.id : '';
  kindInput.value = kind;
  titleEl.textContent = mode === 'edit'
    ? (isFolder ? 'Editar / Customizar pasta' : 'Editar / Customizar favorito')
    : (isFolder ? 'Nova pasta' : 'Novo favorito');

  urlField.hidden = isFolder;
  urlInput.required = !isFolder;
  iconField.hidden = isFolder;
  parentField.hidden = mode === 'edit';

  const custom = item ? (bookmarkCustomizations[item.id] || {}) : {};
  nameInput.value = item ? item.title : '';
  urlInput.value = item?.url || '';
  emojiInput.value = custom.emoji || '';
  useColorInput.checked = Boolean(custom.color);
  colorInput.value = custom.color || '#4c8dff';
  iconInput.value = custom.iconUrl || '';
  tagsInput.value = Array.isArray(custom.tags) ? custom.tags.join(', ') : '';
  noteInput.value = custom.note || '';

  if (mode !== 'edit') populateFolderSelect(parentSelect, parentId);
  popup.showPopover();
  nameInput.focus();
}

function openBookmarkMovePopup(item) {
  const popup = document.getElementById('bookmark-move-popup');
  document.getElementById('bookmark-move-id').value = item.id;
  document.getElementById('bookmark-move-title').textContent = `Mover "${item.title}"`;
  populateFolderSelect(document.getElementById('bookmark-move-parent'), item.parentId, !item.url ? item.id : null);
  popup.showPopover();
}

function bookmarkHostname(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

function renderBookmarksList() {
  const listEl = document.getElementById('bookmarks-list');
  const summaryEl = document.getElementById('bookmarks-summary');
  if (!listEl) return;

  if (!hasChromeBookmarks()) {
    if (summaryEl) summaryEl.textContent = '';
    listEl.innerHTML = '<div class="empty-state"><strong>API de favoritos indisponível</strong><span>Abra esta página como extensão do Chrome com a permissão "bookmarks".</span></div>';
    return;
  }

  let items = [];
  if (bookmarkSearchQuery.trim()) {
    const q = bookmarkSearchQuery.trim().toLocaleLowerCase('pt-BR');
    const walk = nodes => {
      for (const node of nodes) {
        if (node.id !== '0') {
          const custom = bookmarkCustomizations[node.id];
          const hit = (node.title || '').toLocaleLowerCase('pt-BR').includes(q)
            || (node.url || '').toLocaleLowerCase('pt-BR').includes(q)
            || (custom?.note || '').toLocaleLowerCase('pt-BR').includes(q)
            || (Array.isArray(custom?.tags) && custom.tags.some(t => t.toLocaleLowerCase('pt-BR').includes(q)));
          if (hit) items.push(node);
        }
        if (Array.isArray(node.children)) walk(node.children);
      }
    };
    walk(bookmarkTree);
  } else {
    const folder = findNodeInTree(bookmarkTree, activeBookmarkFolderId);
    items = folder?.children ? [...folder.children] : [];
  }

  if (summaryEl) {
    const folderCount = items.filter(item => !item.url).length;
    const linkCount = items.length - folderCount;
    summaryEl.textContent = `${folderCount} pasta${folderCount === 1 ? '' : 's'} · ${linkCount} favorito${linkCount === 1 ? '' : 's'}`;
  }

  if (!items.length) {
    listEl.innerHTML = '<div class="empty-state"><strong>Pasta vazia</strong><span>Crie uma subpasta ou adicione um novo favorito.</span></div>';
    return;
  }

  listEl.replaceChildren();
  items.forEach((item, idx) => {
    const isFolder = !item.url;
    const custom = bookmarkCustomizations[item.id] || {};
    const card = document.createElement('article');
    card.className = `bookmark-card${isFolder ? ' is-folder' : ''}`;
    card.draggable = !bookmarkSearchQuery.trim();
    if (custom.color) card.style.setProperty('--bm-accent', custom.color);

    card.addEventListener('dragstart', () => {
      draggedBookmarkId = item.id;
      card.classList.add('dragging');
    });
    card.addEventListener('dragend', () => {
      draggedBookmarkId = null;
      card.classList.remove('dragging');
      document.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
    });
    card.addEventListener('dragover', event => {
      if (!draggedBookmarkId || draggedBookmarkId === item.id) return;
      event.preventDefault();
      card.classList.add('drop-target');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drop-target'));
    card.addEventListener('drop', async event => {
      event.preventDefault();
      card.classList.remove('drop-target');
      if (!draggedBookmarkId || draggedBookmarkId === item.id) return;
      if (isFolder) {
        await moveBookmarkTo(draggedBookmarkId, item.id);
      } else if (!bookmarkSearchQuery.trim()) {
        await moveBookmarkTo(draggedBookmarkId, item.parentId, idx);
      }
    });

    const main = document.createElement(isFolder ? 'button' : 'a');
    main.className = 'bookmark-card-main';
    if (isFolder) {
      main.type = 'button';
      main.addEventListener('click', () => {
        bookmarkSearchQuery = '';
        const searchInput = document.getElementById('bookmarks-search');
        if (searchInput) searchInput.value = '';
        activeBookmarkFolderId = item.id;
        renderBookmarksView();
      });
    } else {
      main.href = item.url;
    }

    const iconBox = document.createElement('span');
    iconBox.className = 'bookmark-icon-box';
    if (custom.emoji) {
      iconBox.textContent = custom.emoji;
    } else if (isFolder) {
      iconBox.append(ReoliIcons.create('folder', 18));
    } else {
      const img = document.createElement('img');
      img.alt = '';
      img.src = custom.iconUrl || faviconForBookmark(item.url);
      img.addEventListener('error', () => {
        iconBox.replaceChildren(ReoliIcons.create('bookmark', 16));
      });
      iconBox.append(img);
    }

    const meta = document.createElement('span');
    meta.className = 'bookmark-meta';
    const titleEl = document.createElement('span');
    titleEl.className = 'bookmark-title';
    titleEl.textContent = item.title || (isFolder ? 'Pasta sem nome' : item.url);
    titleEl.title = item.title || item.url || '';
    const subEl = document.createElement('span');
    subEl.className = 'bookmark-sub';
    subEl.textContent = isFolder
      ? `${item.children?.length || 0} ${(item.children?.length || 0) === 1 ? 'item' : 'itens'}`
      : bookmarkHostname(item.url);
    if (!isFolder) subEl.title = item.url;
    meta.append(titleEl, subEl);
    if (Array.isArray(custom.tags) && custom.tags.length) {
      const tagsEl = document.createElement('span');
      tagsEl.className = 'bookmark-tags';
      custom.tags.slice(0, 3).forEach(tag => {
        const pill = document.createElement('span');
        pill.className = 'bookmark-tag';
        pill.textContent = tag;
        tagsEl.append(pill);
      });
      meta.append(tagsEl);
    }
    main.append(iconBox, meta);
    card.append(main);

    const actions = document.createElement('div');
    actions.className = 'bookmark-actions';
    actions.append(
      createActionButton('move', 'Mover para pasta', () => openBookmarkMovePopup(item)),
      createActionButton('pencil', 'Editar / Customizar', () => openBookmarkPopup({ mode: 'edit', kind: isFolder ? 'folder' : 'bookmark', item })),
      createActionButton('trash', 'Excluir', () => deleteBookmarkItem(item), true)
    );
    card.append(actions);
    listEl.append(card);
  });
}

function renderBookmarksView() {
  renderBookmarkBreadcrumbs();
  renderBookmarkTree();
  renderBookmarksList();
}

async function refreshBookmarksData() {
  if (!hasChromeBookmarks()) {
    renderBookmarksView();
    return;
  }
  const [tree, storage] = await Promise.all([
    chrome.bookmarks.getTree(),
    ReoliStorage.get(BookmarkBridge.CUSTOM_KEY)
  ]);
  bookmarkTree = tree;
  bookmarkCustomizations = storage[BookmarkBridge.CUSTOM_KEY] || {};
  if (!findNodeInTree(bookmarkTree, activeBookmarkFolderId)) {
    activeBookmarkFolderId = getDefaultFolderId(bookmarkTree);
  }
  renderBookmarksView();
}

function updateMcpStatusUi(state, error = '') {
  const pill = document.getElementById('mcp-status-pill');
  const statusEl = document.getElementById('mcp-settings-status');
  const quickStatusEl = document.getElementById('mcp-quick-status-text');
  const labels = {
    connected: 'MCP: conectado',
    connecting: 'MCP: conectando…',
    disconnected: 'MCP: offline'
  };
  const label = labels[state] || labels.disconnected;
  if (pill) {
    pill.dataset.state = state || 'disconnected';
    pill.textContent = label;
    pill.title = error || `${label} (clique para configurar)`;
  }
  const fullStatus = state === 'connected'
    ? 'Conectado ao servidor MCP local.'
    : `Estado: ${label}${error ? ` (${error})` : ''}`;
  if (statusEl) statusEl.textContent = fullStatus;
  if (quickStatusEl) quickStatusEl.textContent = fullStatus;
}

async function copyMcpConfigSnippet(token = '') {
  const cleanToken = String(token || '').trim();
  const snippet = {
    mcpServers: {
      'chrome-bookmarks': {
        command: 'node',
        args: ['F:/Projetos/Pessoais/NewTab-Chrome/mcp-server/index.js'],
        ...(cleanToken ? { env: { NEWTAB_MCP_TOKEN: cleanToken } } : {})
      }
    }
  };
  await navigator.clipboard.writeText(JSON.stringify(snippet, null, 2));
  showToast('Configuração MCP copiada para a área de transferência.');
}

async function reconnectMcpBridge() {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    showToast('Ponte MCP disponível apenas na extensão do Chrome.');
    return;
  }
  updateMcpStatusUi('connecting');
  chrome.runtime.sendMessage({ type: 'RECONNECT_MCP' }, response => {
    if (chrome.runtime.lastError) {
      updateMcpStatusUi('disconnected', chrome.runtime.lastError.message);
      return;
    }
    if (response?.state) updateMcpStatusUi(response.state, response.error);
  });
}

async function initMcpSettingsUi() {
  const form = document.getElementById('mcp-settings-form');
  if (!form) return;
  const enabledInput = document.getElementById('mcp-enabled-toggle');
  const urlInput = document.getElementById('mcp-url-input');
  const tokenInput = document.getElementById('mcp-token-input');
  const genBtn = document.getElementById('mcp-generate-token-btn');
  const copyBtn = document.getElementById('mcp-copy-config-btn');

  const data = await ReoliStorage.get('reolitab_mcp_config');
  const cfg = data.reolitab_mcp_config || ReoliStorage.DEFAULTS.reolitab_mcp_config;
  enabledInput.checked = cfg.enabled !== false;
  urlInput.value = cfg.url || 'ws://127.0.0.1:47832';
  tokenInput.value = cfg.token || '';

  genBtn.addEventListener('click', () => {
    tokenInput.value = crypto.randomUUID().replace(/-/g, '');
  });

  copyBtn.addEventListener('click', () => copyMcpConfigSnippet(tokenInput.value));

  const quickPopup = document.getElementById('mcp-quick-popup');
  document.getElementById('close-mcp-quick-btn')?.addEventListener('click', () => {
    if (quickPopup?.matches(':popover-open')) quickPopup.hidePopover();
  });
  document.getElementById('mcp-quick-copy-btn')?.addEventListener('click', () => copyMcpConfigSnippet(tokenInput.value));
  document.getElementById('mcp-quick-reconnect-btn')?.addEventListener('click', async () => {
    if (!enabledInput.checked) {
      enabledInput.checked = true;
      await ReoliStorage.set({
        reolitab_mcp_config: {
          enabled: true,
          url: urlInput.value.trim() || 'ws://127.0.0.1:47832',
          token: tokenInput.value.trim()
        }
      });
    }
    await reconnectMcpBridge();
    showToast('Reconectando ao servidor MCP…');
  });
  document.getElementById('mcp-open-settings-btn')?.addEventListener('click', () => {
    if (quickPopup?.matches(':popover-open')) quickPopup.hidePopover();
    if (typeof activateView === 'function') activateView('settings-view');
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const nextCfg = {
      enabled: enabledInput.checked,
      url: urlInput.value.trim() || 'ws://127.0.0.1:47832',
      token: tokenInput.value.trim()
    };
    await ReoliStorage.set({ reolitab_mcp_config: nextCfg });
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'RECONNECT_MCP' }, response => {
        if (response?.state) updateMcpStatusUi(response.state);
      });
    }
    showToast('Configuração MCP salva.');
  });

  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    chrome.runtime.sendMessage({ type: 'GET_MCP_STATUS' }, response => {
      if (chrome.runtime.lastError || !response) return;
      updateMcpStatusUi(response.state, response.error);
    });
    chrome.runtime.onMessage.addListener(message => {
      if (message?.type === 'MCP_STATUS_CHANGED') {
        updateMcpStatusUi(message.state, message.error);
      }
    });
  }
}

async function initBookmarksModule() {
  const addFolderBtn = document.getElementById('add-bookmark-folder-btn');
  const addBookmarkBtn = document.getElementById('add-bookmark-btn');
  const searchInput = document.getElementById('bookmarks-search');
  const popup = document.getElementById('bookmark-popup');
  const form = document.getElementById('bookmark-form');
  const movePopup = document.getElementById('bookmark-move-popup');
  const moveForm = document.getElementById('bookmark-move-form');

  if (addFolderBtn) addFolderBtn.addEventListener('click', () => openBookmarkPopup({ mode: 'create', kind: 'folder' }));
  if (addBookmarkBtn) addBookmarkBtn.addEventListener('click', () => openBookmarkPopup({ mode: 'create', kind: 'bookmark' }));
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      bookmarkSearchQuery = searchInput.value;
      renderBookmarksView();
    });
  }

  document.getElementById('close-bookmark-popup-btn')?.addEventListener('click', () => popup.hidePopover());
  document.getElementById('cancel-bookmark-popup-btn')?.addEventListener('click', () => popup.hidePopover());
  document.getElementById('close-bookmark-move-btn')?.addEventListener('click', () => movePopup.hidePopover());
  document.getElementById('cancel-bookmark-move-btn')?.addEventListener('click', () => movePopup.hidePopover());

  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const errorEl = document.getElementById('bookmark-form-error');
    errorEl.hidden = true;

    const id = document.getElementById('bookmark-id').value;
    const kind = document.getElementById('bookmark-kind').value;
    const title = document.getElementById('bookmark-title').value.trim();
    const url = document.getElementById('bookmark-url').value.trim();
    const parentId = document.getElementById('bookmark-parent').value;
    const emoji = document.getElementById('bookmark-emoji').value.trim();
    const useColor = document.getElementById('bookmark-use-color').checked;
    const color = useColor ? document.getElementById('bookmark-color').value : '';
    const iconUrl = document.getElementById('bookmark-icon-url').value.trim();
    const tags = document.getElementById('bookmark-tags').value;
    const note = document.getElementById('bookmark-note').value.trim();

    try {
      if (id) {
        const updateParams = { id, title };
        if (kind !== 'folder') updateParams.url = url;
        await BookmarkBridge.execute('bookmarks_update', updateParams, chrome.bookmarks, chrome.storage.local);
        await BookmarkBridge.execute('bookmarks_customize', { id, emoji, color, iconUrl, tags, note }, chrome.bookmarks, chrome.storage.local);
        showToast('Favorito atualizado.');
      } else if (kind === 'folder') {
        await BookmarkBridge.execute('bookmarks_create_folder', { title, parentId, emoji, color, tags, note }, chrome.bookmarks, chrome.storage.local);
        showToast('Pasta criada.');
      } else {
        await BookmarkBridge.execute('bookmarks_create_bookmark', { title, url, parentId, emoji, color, iconUrl, tags, note }, chrome.bookmarks, chrome.storage.local);
        showToast('Favorito criado.');
      }
      popup.hidePopover();
      await refreshBookmarksData();
    } catch (error) {
      errorEl.textContent = error.message;
      errorEl.hidden = false;
    }
  });

  moveForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const id = document.getElementById('bookmark-move-id').value;
    const parentId = document.getElementById('bookmark-move-parent').value;
    await moveBookmarkTo(id, parentId);
    movePopup.hidePopover();
  });

  if (hasChromeBookmarks()) {
    const syncHandler = () => { refreshBookmarksData().catch(console.error); };
    chrome.bookmarks.onCreated.addListener(syncHandler);
    chrome.bookmarks.onRemoved.addListener(syncHandler);
    chrome.bookmarks.onChanged.addListener(syncHandler);
    chrome.bookmarks.onMoved.addListener(syncHandler);
    chrome.bookmarks.onChildrenReordered?.addListener(syncHandler);
  }

  await Promise.all([refreshBookmarksData(), initMcpSettingsUi()]);
}
