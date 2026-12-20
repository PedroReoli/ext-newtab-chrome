const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const BookmarkBridge = require('../js/bookmark-bridge.js');

function createMockChromeApis() {
  let nextId = 100;
  const root = {
    id: '0',
    title: '',
    children: [
      { id: '1', parentId: '0', index: 0, title: 'Barra de favoritos', children: [] },
      { id: '2', parentId: '0', index: 1, title: 'Outros favoritos', children: [] }
    ]
  };
  const storageData = {};

  function findNode(id, node = root) {
    if (node.id === id) return node;
    if (!Array.isArray(node.children)) return null;
    for (const child of node.children) {
      const hit = findNode(id, child);
      if (hit) return hit;
    }
    return null;
  }

  function cloneNode(node) {
    const copy = {
      id: node.id,
      parentId: node.parentId,
      index: node.index,
      title: node.title,
      ...(node.url ? { url: node.url } : {}),
      dateAdded: node.dateAdded || 1700000000000
    };
    if (Array.isArray(node.children)) {
      copy.children = node.children.map(cloneNode);
    }
    return copy;
  }

  function reindex(parent) {
    parent.children.forEach((child, idx) => {
      child.index = idx;
      child.parentId = parent.id;
    });
  }

  const bookmarksApi = {
    async getTree() {
      return [cloneNode(root)];
    },
    async getSubTree(id) {
      const node = findNode(id);
      if (!node) throw new Error(`Pasta ${id} não encontrada`);
      return [cloneNode(node)];
    },
    async get(idOrIds) {
      const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
      return ids.map(id => findNode(id)).filter(Boolean).map(cloneNode);
    },
    async search(query) {
      const q = query.toLowerCase();
      const hits = [];
      const walk = node => {
        if (node.id !== '0' && ((node.title || '').toLowerCase().includes(q) || (node.url || '').toLowerCase().includes(q))) {
          hits.push(cloneNode(node));
        }
        if (Array.isArray(node.children)) node.children.forEach(walk);
      };
      walk(root);
      return hits;
    },
    async create({ parentId = '1', index, title, url }) {
      const parent = findNode(parentId);
      if (!parent || !Array.isArray(parent.children)) throw new Error(`Pasta pai ${parentId} inválida`);
      const node = {
        id: String(++nextId),
        parentId,
        index: 0,
        title,
        ...(url ? { url } : { children: [] }),
        dateAdded: Date.now()
      };
      const targetIndex = Number.isInteger(index) ? Math.min(index, parent.children.length) : parent.children.length;
      parent.children.splice(targetIndex, 0, node);
      reindex(parent);
      return cloneNode(node);
    },
    async update(id, changes) {
      const node = findNode(id);
      if (!node) throw new Error(`Item ${id} não encontrado`);
      if (changes.title !== undefined) node.title = changes.title;
      if (changes.url !== undefined && node.url !== undefined) node.url = changes.url;
      return cloneNode(node);
    },
    async move(id, { parentId, index }) {
      const node = findNode(id);
      if (!node) throw new Error(`Item ${id} não encontrado`);
      const oldParent = findNode(node.parentId);
      const newParent = findNode(parentId || node.parentId);
      if (!newParent || !Array.isArray(newParent.children)) throw new Error('Destino inválido');
      const oldIdx = oldParent.children.indexOf(node);
      oldParent.children.splice(oldIdx, 1);
      reindex(oldParent);
      const insertAt = Number.isInteger(index) ? Math.min(index, newParent.children.length) : newParent.children.length;
      newParent.children.splice(insertAt, 0, node);
      reindex(newParent);
      return cloneNode(node);
    },
    async remove(id) {
      const node = findNode(id);
      if (!node) throw new Error(`Item ${id} não encontrado`);
      if (Array.isArray(node.children) && node.children.length > 0) throw new Error('Pasta não está vazia');
      const parent = findNode(node.parentId);
      parent.children.splice(parent.children.indexOf(node), 1);
      reindex(parent);
    },
    async removeTree(id) {
      const node = findNode(id);
      if (!node) throw new Error(`Item ${id} não encontrado`);
      const parent = findNode(node.parentId);
      parent.children.splice(parent.children.indexOf(node), 1);
      reindex(parent);
    }
  };

  const storageApi = {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const key of list) {
        if (key in storageData) out[key] = structuredClone(storageData[key]);
      }
      return out;
    },
    async set(values) {
      for (const [k, v] of Object.entries(values)) {
        storageData[k] = structuredClone(v);
      }
    }
  };

  return { bookmarksApi, storageApi };
}

test('BookmarkBridge: cria pastas/subpastas, favoritos, move, customiza, busca e exclui', async () => {
  const { bookmarksApi, storageApi } = createMockChromeApis();

  const devFolder = await BookmarkBridge.execute(
    'bookmarks_create_folder',
    { title: 'Dev', parentId: '1', emoji: '💻', color: '#4c8dff' },
    bookmarksApi,
    storageApi
  );
  assert.equal(devFolder.node.title, 'Dev');
  assert.equal(devFolder.custom.emoji, '💻');

  const iaSubfolder = await BookmarkBridge.execute(
    'bookmarks_create_folder',
    { title: 'IA', parentId: devFolder.node.id, color: '#a66cff' },
    bookmarksApi,
    storageApi
  );
  assert.equal(iaSubfolder.node.parentId, devFolder.node.id);

  const bm1 = await BookmarkBridge.execute(
    'bookmarks_create_bookmark',
    { title: 'ChatGPT', url: 'chatgpt.com', parentId: '1', tags: ['LLM', 'Produtividade'] },
    bookmarksApi,
    storageApi
  );
  assert.equal(bm1.node.url, 'https://chatgpt.com/');

  const moved = await BookmarkBridge.execute(
    'bookmarks_move',
    { id: bm1.node.id, parentId: iaSubfolder.node.id, index: 0 },
    bookmarksApi,
    storageApi
  );
  assert.equal(moved.parentId, iaSubfolder.node.id);

  const searchHits = await BookmarkBridge.execute('bookmarks_search', { query: 'LLM' }, bookmarksApi, storageApi);
  assert.equal(searchHits.length, 1);
  assert.equal(searchHits[0].title, 'ChatGPT');

  const updated = await BookmarkBridge.execute(
    'bookmarks_update',
    { id: bm1.node.id, title: 'ChatGPT Plus' },
    bookmarksApi,
    storageApi
  );
  assert.equal(updated.title, 'ChatGPT Plus');

  const tree = await BookmarkBridge.execute('bookmarks_get_tree', {}, bookmarksApi, storageApi);
  const bar = tree[0].children[0];
  assert.equal(bar.children[0].title, 'Dev');
  assert.equal(bar.children[0].children[0].title, 'IA');
  assert.equal(bar.children[0].children[0].children[0].custom.tags[0], 'LLM');

  await BookmarkBridge.execute('bookmarks_delete', { id: devFolder.node.id, recursive: true }, bookmarksApi, storageApi);
  const customMap = await BookmarkBridge.execute('bookmarks_get_customizations', {}, bookmarksApi, storageApi);
  assert.deepEqual(customMap, {});
});

test('MCP Server E2E: stdio JSON-RPC + WebSocket bridge com extensão simulada', async () => {
  const { bookmarksApi, storageApi } = createMockChromeApis();
  const port = 47955;
  const token = 'test-secret-token';
  const serverPath = path.resolve(__dirname, '../mcp-server/index.js');

  const proc = spawn(process.execPath, [serverPath], {
    env: { ...process.env, NEWTAB_MCP_PORT: String(port), NEWTAB_MCP_TOKEN: token },
    stdio: ['pipe', 'pipe', 'pipe']
  });

  const pendingRpc = new Map();
  let stdoutBuf = '';
  proc.stdout.on('data', chunk => {
    stdoutBuf += chunk.toString('utf8');
    const lines = stdoutBuf.split('\n');
    stdoutBuf = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pendingRpc.has(msg.id)) {
        pendingRpc.get(msg.id)(msg);
        pendingRpc.delete(msg.id);
      }
    }
  });

  function rpc(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`RPC timeout for ${method}`)), 5000);
      pendingRpc.set(id, msg => {
        clearTimeout(timer);
        resolve(msg);
      });
      proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('MCP server startup timeout')), 5000);
    proc.stderr.on('data', chunk => {
      if (chunk.toString('utf8').includes('WebSocket bridge listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
  });

  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'hello', client: 'NewTab-Chrome-Test', token }));
      resolve();
    });
    ws.addEventListener('error', reject);
  });

  ws.addEventListener('message', async event => {
    const msg = JSON.parse(String(event.data));
    if (msg.type === 'request') {
      try {
        const result = await BookmarkBridge.execute(msg.method, msg.params, bookmarksApi, storageApi);
        ws.send(JSON.stringify({ type: 'response', id: msg.id, result }));
      } catch (err) {
        ws.send(JSON.stringify({ type: 'response', id: msg.id, error: err.message }));
      }
    }
  });

  const initRes = await rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } });
  assert.equal(initRes.result.serverInfo.name, 'newtab-chrome-bookmarks-mcp');

  const listRes = await rpc(2, 'tools/list');
  assert.equal(listRes.result.tools.length, 10);

  const createFolderRes = await rpc(3, 'tools/call', {
    name: 'bookmarks_create_folder',
    arguments: { title: 'Tecnologia', parentId: '1', emoji: '⚡' }
  });
  const folderPayload = JSON.parse(createFolderRes.result.content[0].text);
  assert.equal(folderPayload.node.title, 'Tecnologia');

  const createBmRes = await rpc(4, 'tools/call', {
    name: 'bookmarks_create_bookmark',
    arguments: { title: 'MDN Docs', url: 'https://developer.mozilla.org/', parentId: folderPayload.node.id, tags: ['Docs'] }
  });
  const bmPayload = JSON.parse(createBmRes.result.content[0].text);
  assert.equal(bmPayload.node.parentId, folderPayload.node.id);

  const treeRes = await rpc(5, 'tools/call', { name: 'bookmarks_get_tree', arguments: {} });
  const tree = JSON.parse(treeRes.result.content[0].text);
  assert.equal(tree[0].children[0].children[0].children[0].title, 'MDN Docs');

  ws.close();
  proc.stdin.end();
  await new Promise(resolve => proc.on('exit', resolve));
});

test('Manifest e arquivos do projeto são válidos', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../manifest.json'), 'utf8'));
  assert.ok(manifest.permissions.includes('bookmarks'));
  assert.ok(manifest.permissions.includes('storage'));
  const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
  assert.ok(html.includes('js/bookmark-bridge.js'));
  assert.ok(html.includes('js/bookmarks.js'));
  assert.ok(html.includes('css/bookmarks.css'));
});
