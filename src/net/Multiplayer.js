import Peer from 'peerjs';

export class Multiplayer {
  constructor(onMessage, onStatus) {
    this.onMessage = onMessage;
    this.onStatus = onStatus || (() => {});
    this.bc = null;
    this.peer = null;
    this.conn = null;
    this.connected = false;
    this.transport = 'local';
    this.roomId = '';
    this.clientId = Math.random().toString(36).slice(2, 8);
  }

  connectBroadcast(roomId = 'guanyin-demo') {
    this.disconnect();
    this.roomId = roomId;
    this.transport = 'broadcast';
    this.bc = new BroadcastChannel(`guanyin-tank-${roomId}`);
    this.bc.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || msg.from === this.clientId) return;
      if (msg.type === 'hello') {
        this.connected = true;
        this.onStatus(`同機雙分頁已連線 [${roomId}]`);
        this.send({ type: 'hello_ack' });
        return;
      }
      if (msg.type === 'hello_ack') {
        this.connected = true;
        this.onStatus(`同機雙分頁已連線 [${roomId}]`);
        return;
      }
      this.onMessage(msg);
    };
    this.send({ type: 'hello' });
    this.onStatus(`等待同機分頁加入 [${roomId}]...`);
  }

  hostPeer(roomId) {
    this.disconnect();
    this.roomId = roomId;
    this.transport = 'peer';
    const peerId = `guanyin-tank-${roomId}`;
    this.peer = new Peer(peerId);
    this.peer.on('open', () => this.onStatus(`房間已建立：${roomId}（等待隊友連線）`));
    this.peer.on('connection', (c) => this._bindPeerConn(c));
    this.peer.on('error', (err) => this.onStatus(`PeerJS: ${err.type}（可改用同機雙分頁）`));
  }

  joinPeer(roomId) {
    this.disconnect();
    this.roomId = roomId;
    this.transport = 'peer';
    this.peer = new Peer();
    this.peer.on('open', () => {
      this.onStatus(`連線房間 ${roomId} 中...`);
      const c = this.peer.connect(`guanyin-tank-${roomId}`);
      this._bindPeerConn(c);
    });
    this.peer.on('error', (err) => this.onStatus(`PeerJS: ${err.type}`));
  }

  _bindPeerConn(conn) {
    this.conn = conn;
    conn.on('open', () => {
      this.connected = true;
      this.onStatus(`跨裝置已連線 [${this.roomId}]`);
    });
    conn.on('data', (msg) => {
      if (msg && msg.from !== this.clientId) this.onMessage(msg);
    });
    conn.on('close', () => {
      this.connected = false;
      this.onStatus('連線已中斷');
    });
  }

  send(payload) {
    const msg = { ...payload, from: this.clientId };
    if (this.bc) this.bc.postMessage(msg);
    if (this.conn && this.conn.open) this.conn.send(msg);
  }

  disconnect() {
    if (this.bc) { this.bc.close(); this.bc = null; }
    if (this.conn) { this.conn.close(); this.conn = null; }
    if (this.peer) { this.peer.destroy(); this.peer = null; }
    this.connected = false;
  }
}
