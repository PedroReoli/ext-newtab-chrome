const http = require('node:http');
const crypto = require('node:crypto');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(opcode, payloadBuffer) {
  const payload = Buffer.isBuffer(payloadBuffer) ? payloadBuffer : Buffer.from(String(payloadBuffer), 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeFrames(buffer) {
  const frames = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const opcode = first & 0x0f;
    const masked = Boolean(second & 0x80);
    let payloadLen = second & 0x7f;
    let cursor = offset + 2;

    if (payloadLen === 126) {
      if (cursor + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (payloadLen === 127) {
      if (cursor + 8 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(cursor));
      cursor += 8;
    }

    const maskLen = masked ? 4 : 0;
    if (cursor + maskLen + payloadLen > buffer.length) break;

    let maskKey = null;
    if (masked) {
      maskKey = buffer.subarray(cursor, cursor + 4);
      cursor += 4;
    }

    const payload = Buffer.from(buffer.subarray(cursor, cursor + payloadLen));
    if (maskKey) {
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= maskKey[i % 4];
      }
    }

    frames.push({ opcode, payload });
    offset = cursor + payloadLen;
  }

  return { frames, remaining: buffer.subarray(offset) };
}

class ExtensionWsBridge {
  constructor({ host = '127.0.0.1', port = 47832, token = '', requestTimeoutMs = 15000 } = {}) {
    this.host = host;
    this.port = port;
    this.token = token;
    this.requestTimeoutMs = requestTimeoutMs;
    this.server = null;
    this.activeSocket = null;
    this.authenticated = false;
    this.pending = new Map();
  }

  start() {
    if (this.server) return Promise.resolve(this.port);
    return new Promise((resolve, reject) => {
      const server = http.createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, service: 'newtab-chrome-mcp-bridge', connected: this.isConnected() }));
      });

      server.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) {
          socket.destroy();
          return;
        }
        const accept = crypto.createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
        socket.write(
          'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
        );
        this.#attachClient(socket);
      });

      server.once('error', reject);
      server.listen(this.port, this.host, () => {
        this.server = server;
        const address = server.address();
        if (address && typeof address === 'object') this.port = address.port;
        resolve(this.port);
      });
    });
  }

  #attachClient(socket) {
    if (this.activeSocket && this.activeSocket !== socket) {
      try { this.activeSocket.destroy(); } catch {}
    }
    this.activeSocket = socket;
    this.authenticated = !this.token;

    let recvBuffer = Buffer.alloc(0);

    socket.on('data', chunk => {
      recvBuffer = Buffer.concat([recvBuffer, chunk]);
      const { frames, remaining } = decodeFrames(recvBuffer);
      recvBuffer = remaining;

      for (const frame of frames) {
        if (frame.opcode === 0x8) {
          try { socket.write(encodeFrame(0x8, Buffer.alloc(0))); } catch {}
          socket.end();
          return;
        }
        if (frame.opcode === 0x9) {
          try { socket.write(encodeFrame(0xa, frame.payload)); } catch {}
          continue;
        }
        if (frame.opcode === 0x1) {
          this.#handleMessage(socket, frame.payload.toString('utf8'));
        }
      }
    });

    const cleanup = () => {
      if (this.activeSocket === socket) {
        this.activeSocket = null;
        this.authenticated = false;
        for (const [id, entry] of this.pending.entries()) {
          clearTimeout(entry.timer);
          entry.reject(new Error('Extensão desconectada durante a operação'));
          this.pending.delete(id);
        }
      }
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
  }

  #handleMessage(socket, rawText) {
    let msg;
    try { msg = JSON.parse(rawText); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'hello') {
      if (this.token && msg.token !== this.token) {
        try {
          socket.write(encodeFrame(0x8, Buffer.from('Token inválido')));
        } catch {}
        socket.destroy();
        return;
      }
      this.authenticated = true;
      return;
    }

    if (msg.type === 'ping') {
      try { socket.write(encodeFrame(0x1, JSON.stringify({ type: 'pong', ts: Date.now() }))); } catch {}
      return;
    }

    if (msg.type === 'response' && msg.id) {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(String(msg.error)));
      else entry.resolve(msg.result);
    }
  }

  isConnected() {
    return Boolean(this.activeSocket && !this.activeSocket.destroyed && this.authenticated);
  }

  call(method, params = {}) {
    if (!this.isConnected()) {
      return Promise.reject(new Error('Extensão NewTab-Chrome não está conectada ao bridge MCP (abra o Chrome com a extensão ativa).'));
    }
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout aguardando resposta da extensão para "${method}"`));
      }, this.requestTimeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      try {
        this.activeSocket.write(encodeFrame(0x1, JSON.stringify({ type: 'request', id, method, params })));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  close() {
    for (const entry of this.pending.values()) clearTimeout(entry.timer);
    this.pending.clear();
    if (this.activeSocket) {
      try { this.activeSocket.destroy(); } catch {}
      this.activeSocket = null;
    }
    if (!this.server) return Promise.resolve();
    return new Promise(resolve => {
      this.server.close(() => {
        this.server = null;
        resolve();
      });
    });
  }
}

module.exports = { ExtensionWsBridge, encodeFrame, decodeFrames };
