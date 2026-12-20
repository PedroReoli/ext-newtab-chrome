/* global globalThis */
(function exposeBookmarkBridge(global) {
  const CUSTOM_KEY = 'reolitab_bookmark_customizations';

  function normalizeTags(value) {
    if (!value) return [];
    const list = Array.isArray(value) ? value : String(value).split(',');
    return [...new Set(list.map(item => String(item).trim()).filter(Boolean))].slice(0, 12);
  }

  function normalizeHttpUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const parsed = new URL(candidate);
      return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : null;
    } catch {
      return null;
    }
  }

  async function readCustomizations(storageApi) {
    const data = await storageApi.get(CUSTOM_KEY);
    const map = data && data[CUSTOM_KEY];
    return map && typeof map === 'object' && !Array.isArray(map) ? { ...map } : {};
  }

  async function writeCustomizations(storageApi, map) {
    await storageApi.set({ [CUSTOM_KEY]: map });
  }

  function enrichNode(node, customMap, depth = 0, maxDepth = Infinity) {
    const copy = {
      id: node.id,
      parentId: node.parentId,
      index: node.index,
      title: node.title,
      url: node.url,
      dateAdded: node.dateAdded
    };
    if (customMap[node.id]) copy.custom = customMap[node.id];
    if (Array.isArray(node.children)) {
      if (depth < maxDepth) {
        copy.children = node.children.map(child => enrichNode(child, customMap, depth + 1, maxDepth));
      } else {
        copy.childCount = node.children.length;
      }
    }
    return copy;
  }

  function extractCustomizationPatch(params) {
    const patch = {};
    let hasAny = false;
    for (const key of ['color', 'emoji', 'iconUrl', 'note']) {
      if (key in params) {
        hasAny = true;
        const val = params[key] === null ? '' : String(params[key]).trim();
        patch[key] = val || null;
      }
    }
    if ('tags' in params) {
      hasAny = true;
      const tags = normalizeTags(params.tags);
      patch.tags = tags.length ? tags : null;
    }
    if ('pinned' in params) {
      hasAny = true;
      patch.pinned = params.pinned ? true : null;
    }
    return { hasAny, patch };
  }

  async function applyCustomization(storageApi, id, params) {
    const customMap = await readCustomizations(storageApi);
    if (params.reset) {
      delete customMap[id];
      await writeCustomizations(storageApi, customMap);
      return null;
    }
    const { hasAny, patch } = extractCustomizationPatch(params);
    if (!hasAny) return customMap[id] || null;
    const current = { ...(customMap[id] || {}) };
    for (const [key, val] of Object.entries(patch)) {
      if (val === null) delete current[key];
      else current[key] = val;
    }
    if (Object.keys(current).length === 0) delete customMap[id];
    else customMap[id] = current;
    await writeCustomizations(storageApi, customMap);
    return customMap[id] || null;
  }

  function collectIds(node, into = new Set()) {
    into.add(node.id);
    if (Array.isArray(node.children)) node.children.forEach(c => collectIds(c, into));
    return into;
  }

  async function execute(method, params = {}, bookmarksApi, storageApi) {
    if (!bookmarksApi) throw new Error('chrome.bookmarks API indisponível');
    if (!storageApi) throw new Error('chrome.storage.local API indisponível');

    switch (method) {
      case 'bookmarks_get_tree': {
        const customMap = await readCustomizations(storageApi);
        const maxDepth = Number.isFinite(Number(params.maxDepth)) && Number(params.maxDepth) >= 0
          ? Number(params.maxDepth)
          : Infinity;
        const nodes = params.folderId
          ? await bookmarksApi.getSubTree(String(params.folderId))
          : await bookmarksApi.getTree();
        return nodes.map(node => enrichNode(node, customMap, 0, maxDepth));
      }

      case 'bookmarks_search': {
        const query = String(params.query || '').trim();
        if (!query) throw new Error('Parâmetro "query" é obrigatório');
        const customMap = await readCustomizations(storageApi);
        const nativeHits = await bookmarksApi.search(query);
        const seen = new Set(nativeHits.map(item => item.id));
        const lower = query.toLocaleLowerCase('pt-BR');
        const extraIds = Object.entries(customMap)
          .filter(([id, custom]) => !seen.has(id) && (
            (Array.isArray(custom.tags) && custom.tags.some(t => t.toLocaleLowerCase('pt-BR').includes(lower))) ||
            (custom.note && custom.note.toLocaleLowerCase('pt-BR').includes(lower))
          ))
          .map(([id]) => id);
        const extraNodes = extraIds.length ? await bookmarksApi.get(extraIds).catch(() => []) : [];
        return [...nativeHits, ...extraNodes].map(node => enrichNode(node, customMap));
      }

      case 'bookmarks_create_folder': {
        const title = String(params.title || '').trim();
        if (!title) throw new Error('Parâmetro "title" é obrigatório');
        const details = {
          parentId: params.parentId ? String(params.parentId) : '1',
          title
        };
        if (Number.isInteger(params.index) && params.index >= 0) details.index = params.index;
        const node = await bookmarksApi.create(details);
        const custom = await applyCustomization(storageApi, node.id, params);
        return { node, custom };
      }

      case 'bookmarks_create_bookmark': {
        const title = String(params.title || '').trim();
        const url = normalizeHttpUrl(params.url);
        if (!title) throw new Error('Parâmetro "title" é obrigatório');
        if (!url) throw new Error('Parâmetro "url" inválido (use http:// ou https://)');
        const details = {
          parentId: params.parentId ? String(params.parentId) : '1',
          title,
          url
        };
        if (Number.isInteger(params.index) && params.index >= 0) details.index = params.index;
        const node = await bookmarksApi.create(details);
        const custom = await applyCustomization(storageApi, node.id, params);
        return { node, custom };
      }

      case 'bookmarks_update': {
        const id = String(params.id || '').trim();
        if (!id) throw new Error('Parâmetro "id" é obrigatório');
        const changes = {};
        if (params.title !== undefined) {
          const title = String(params.title).trim();
          if (!title) throw new Error('"title" não pode ser vazio');
          changes.title = title;
        }
        if (params.url !== undefined) {
          const url = normalizeHttpUrl(params.url);
          if (!url) throw new Error('"url" inválido');
          changes.url = url;
        }
        if (!Object.keys(changes).length) throw new Error('Informe "title" ou "url" para atualizar');
        return bookmarksApi.update(id, changes);
      }

      case 'bookmarks_move': {
        const id = String(params.id || '').trim();
        if (!id) throw new Error('Parâmetro "id" é obrigatório');
        const destination = {};
        if (params.parentId !== undefined) destination.parentId = String(params.parentId);
        if (Number.isInteger(params.index) && params.index >= 0) destination.index = params.index;
        if (!Object.keys(destination).length) throw new Error('Informe "parentId" ou "index"');
        return bookmarksApi.move(id, destination);
      }

      case 'bookmarks_move_batch': {
        const items = Array.isArray(params.items) ? params.items : [];
        if (!items.length) throw new Error('Parâmetro "items" deve ser uma lista não vazia');
        const moved = [];
        const errors = [];
        for (const item of items) {
          try {
            const destination = {};
            if (item.parentId !== undefined) destination.parentId = String(item.parentId);
            if (Number.isInteger(item.index) && item.index >= 0) destination.index = item.index;
            const node = await bookmarksApi.move(String(item.id), destination);
            moved.push(node);
          } catch (error) {
            errors.push({ id: item?.id, error: error instanceof Error ? error.message : String(error) });
          }
        }
        return { moved, errors };
      }

      case 'bookmarks_delete': {
        const id = String(params.id || '').trim();
        if (!id) throw new Error('Parâmetro "id" é obrigatório');
        let idsToClean = new Set([id]);
        if (params.recursive) {
          const sub = await bookmarksApi.getSubTree(id).catch(() => []);
          if (sub[0]) idsToClean = collectIds(sub[0]);
          await bookmarksApi.removeTree(id);
        } else {
          await bookmarksApi.remove(id);
        }
        const customMap = await readCustomizations(storageApi);
        let changed = false;
        idsToClean.forEach(targetId => {
          if (targetId in customMap) {
            delete customMap[targetId];
            changed = true;
          }
        });
        if (changed) await writeCustomizations(storageApi, customMap);
        return { deletedId: id, recursive: Boolean(params.recursive) };
      }

      case 'bookmarks_customize': {
        const id = String(params.id || '').trim();
        if (!id) throw new Error('Parâmetro "id" é obrigatório');
        const found = await bookmarksApi.get(id);
        if (!found || !found.length) throw new Error(`Favorito ou pasta "${id}" não encontrado`);
        const custom = await applyCustomization(storageApi, id, params);
        return { id, custom };
      }

      case 'bookmarks_get_customizations': {
        return readCustomizations(storageApi);
      }

      default:
        throw new Error(`Método desconhecido: ${method}`);
    }
  }

  const api = { execute, CUSTOM_KEY };
  global.BookmarkBridge = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(globalThis);
