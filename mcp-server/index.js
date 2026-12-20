#!/usr/bin/env node
const readline = require('node:readline');
const { ExtensionWsBridge } = require('./ws-bridge.js');

const PORT = Number(process.env.NEWTAB_MCP_PORT || 47832);
const HOST = process.env.NEWTAB_MCP_HOST || '127.0.0.1';
const TOKEN = String(process.env.NEWTAB_MCP_TOKEN || '').trim();

const TOOLS = [
  {
    name: 'bookmarks_get_tree',
    description: 'Retorna a árvore completa de favoritos e pastas do Chrome (ou de uma pasta específica), incluindo customizações (cor, emoji, tags, nota).',
    inputSchema: {
      type: 'object',
      properties: {
        folderId: { type: 'string', description: 'ID opcional da pasta raiz para retornar apenas sua subárvore.' },
        maxDepth: { type: 'number', description: 'Profundidade máxima opcional da árvore.' }
      }
    }
  },
  {
    name: 'bookmarks_search',
    description: 'Busca favoritos e pastas do Chrome por título, URL, tags ou notas personalizadas.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', description: 'Texto de busca.' }
      }
    }
  },
  {
    name: 'bookmarks_create_folder',
    description: 'Cria uma nova pasta ou subpasta nos favoritos do Chrome, opcionalmente com customizações.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string', description: 'Nome da pasta.' },
        parentId: { type: 'string', description: 'ID da pasta pai (padrão "1" = Barra de favoritos).' },
        index: { type: 'integer', description: 'Posição opcional dentro da pasta pai.' },
        color: { type: 'string', description: 'Cor hex opcional (ex.: #8b5cf6).' },
        emoji: { type: 'string', description: 'Emoji ou ícone curto opcional.' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags opcionais.' },
        note: { type: 'string', description: 'Nota opcional.' }
      }
    }
  },
  {
    name: 'bookmarks_create_bookmark',
    description: 'Cria um novo favorito no Chrome dentro de uma pasta/subpasta, opcionalmente com customizações.',
    inputSchema: {
      type: 'object',
      required: ['title', 'url'],
      properties: {
        title: { type: 'string', description: 'Título do favorito.' },
        url: { type: 'string', description: 'URL do favorito (http:// ou https://).' },
        parentId: { type: 'string', description: 'ID da pasta pai (padrão "1" = Barra de favoritos).' },
        index: { type: 'integer', description: 'Posição opcional dentro da pasta pai.' },
        color: { type: 'string', description: 'Cor hex opcional.' },
        emoji: { type: 'string', description: 'Emoji opcional.' },
        iconUrl: { type: 'string', description: 'URL customizada do ícone.' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags opcionais.' },
        note: { type: 'string', description: 'Nota opcional.' }
      }
    }
  },
  {
    name: 'bookmarks_update',
    description: 'Renomeia um favorito/pasta do Chrome ou altera sua URL.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'ID do favorito ou pasta.' },
        title: { type: 'string', description: 'Novo título.' },
        url: { type: 'string', description: 'Nova URL (apenas para favoritos).' }
      }
    }
  },
  {
    name: 'bookmarks_move',
    description: 'Move um favorito ou pasta para outra pasta/subpasta e/ou altera sua posição (index).',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'ID do item a mover.' },
        parentId: { type: 'string', description: 'ID da pasta de destino.' },
        index: { type: 'integer', description: 'Nova posição (0-based) na pasta de destino.' }
      }
    }
  },
  {
    name: 'bookmarks_move_batch',
    description: 'Move vários favoritos ou pastas em sequência para reorganizar grandes listas de forma previsível.',
    inputSchema: {
      type: 'object',
      required: ['items'],
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id'],
            properties: {
              id: { type: 'string' },
              parentId: { type: 'string' },
              index: { type: 'integer' }
            }
          }
        }
      }
    }
  },
  {
    name: 'bookmarks_delete',
    description: 'Exclui um favorito ou pasta do Chrome. Para pastas não vazias, passe recursive: true.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'ID do favorito ou pasta.' },
        recursive: { type: 'boolean', description: 'Se true, remove a pasta e todo o conteúdo.' }
      }
    }
  },
  {
    name: 'bookmarks_customize',
    description: 'Define ou remove customizações visuais (cor, emoji, iconUrl, tags, nota) de um favorito ou pasta sem alterar o Chrome.',
    inputSchema: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'ID do favorito ou pasta.' },
        color: { type: ['string', 'null'], description: 'Cor hex ou null para remover.' },
        emoji: { type: ['string', 'null'], description: 'Emoji ou null para remover.' },
        iconUrl: { type: ['string', 'null'], description: 'URL de ícone ou null para remover.' },
        tags: { type: ['array', 'null'], items: { type: 'string' }, description: 'Lista de tags ou null para remover.' },
        note: { type: ['string', 'null'], description: 'Nota ou null para remover.' },
        reset: { type: 'boolean', description: 'Se true, remove todas as customizações deste item.' }
      }
    }
  },
  {
    name: 'bookmarks_get_customizations',
    description: 'Lista todas as customizações visuais salvas na extensão.',
    inputSchema: { type: 'object', properties: {} }
  }
];

const bridge = new ExtensionWsBridge({ host: HOST, port: PORT, token: TOKEN });

function sendJsonRpc(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;

  try {
    if (method === 'initialize') {
      if (hasId) {
        sendJsonRpc({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: params?.protocolVersion || '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'newtab-chrome-bookmarks-mcp', version: '1.0.0' }
          }
        });
      }
      return;
    }

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return;
    }

    if (method === 'ping') {
      if (hasId) sendJsonRpc({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      if (hasId) sendJsonRpc({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const args = params?.arguments || {};
      const toolExists = TOOLS.some(tool => tool.name === toolName);
      if (!toolExists) {
        if (hasId) {
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Ferramenta desconhecida: ${toolName}` }
          });
        }
        return;
      }

      try {
        const result = await bridge.call(toolName, args);
        if (hasId) {
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }]
            }
          });
        }
      } catch (error) {
        if (hasId) {
          sendJsonRpc({
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }]
            }
          });
        }
      }
      return;
    }

    if (hasId) {
      sendJsonRpc({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Método não suportado: ${method}` }
      });
    }
  } catch (error) {
    if (hasId) {
      sendJsonRpc({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: error instanceof Error ? error.message : String(error) }
      });
    }
  }
}

async function main() {
  await bridge.start();
  process.stderr.write(`[newtab-chrome-mcp] WebSocket bridge listening on ws://${HOST}:${bridge.port}\n`);

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', line => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      handleRequest(parsed);
    } catch {
      sendJsonRpc({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } });
    }
  });

  rl.on('close', async () => {
    await bridge.close();
    process.exit(0);
  });
}

main().catch(error => {
  process.stderr.write(`[newtab-chrome-mcp] Fatal: ${error.stack || error}\n`);
  process.exit(1);
});
