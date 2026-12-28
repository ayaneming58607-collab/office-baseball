/* ============================================================================
 * 《熱血社畜棒球》WebRTC P2P 免主機 1v1 連線模組 (js/net.js)
 * 沿用 PeerJS 4 碼房號配對、邀請連結、STUN/TURN 備援、大頭照同步與即時輸入回傳
 * ========================================================================== */
(function (global) {
  'use strict';

  const ROOM_PREFIX = 'osbb-2026-room-';
  const DEFAULT_ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ];

  class BaseballNetManager {
    constructor() {
      this.peer = null;
      this.role = 'offline'; // 'offline' | 'host' | 'client'
      this.roomCode = '';
      this.conn = null;
      this.ping = 0;
      this.pingTimer = null;
      this.callbacks = {};
      this.lobby = {
        homeTeam: 'C',
        awayTeam: 'D',
        innings: 3,
        magicMode: true,
        hostNick: '房主',
        guestNick: '',
        guestConnected: false
      };
    }

    on(event, fn) {
      this.callbacks[event] = fn;
    }

    _emit(event, data) {
      if (this.callbacks[event]) this.callbacks[event](data);
    }

    _getIceConfig() {
      let extra = [];
      try {
        const saved = localStorage.getItem('osbb_custom_turn');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) extra = parsed;
        }
      } catch (e) {}
      return { iceServers: DEFAULT_ICE_SERVERS.concat(extra) };
    }

    isReady() {
      return typeof global.Peer === 'function';
    }

    createRoom(opts, myAvatar) {
      if (!this.isReady()) {
        this._emit('error', '無法載入 PeerJS 連線套件（請確認網路連線或部署至 HTTPS）。');
        return;
      }
      this.disconnect();
      const code = String(Math.floor(1000 + Math.random() * 9000));
      this.roomCode = code;
      this.role = 'host';
      this._myAvatar = myAvatar || null;
      this._emit('status', `正在建立房間 ${code}…`);

      this.peer = new global.Peer(ROOM_PREFIX + code, {
        debug: 1,
        config: this._getIceConfig()
      });

      this.peer.on('open', () => {
        this.lobby = {
          homeTeam: opts.homeTeam || 'C',
          awayTeam: opts.awayTeam || 'D',
          innings: opts.innings || 3,
          magicMode: opts.magicMode !== false,
          hostNick: opts.nick || '房主',
          guestNick: '',
          guestConnected: false
        };
        this._emit('room_ready', { code, isHost: true });
        this._emit('lobby_update', this.lobby);
      });

      this.peer.on('connection', (conn) => {
        if (this.conn && this.conn.open) {
          conn.on('open', () => {
            conn.send({ t: 'full' });
            setTimeout(() => conn.close(), 100);
          });
          return;
        }
        this.conn = conn;
        conn.on('open', () => {
          this.lobby.guestConnected = true;
          this._startPingLoop();
          if (this._myAvatar) {
            conn.send({ t: 'avatar', side: 'home', dataUrl: this._myAvatar });
          }
          this.broadcastLobby();
        });
        conn.on('data', (msg) => this._onHostMsg(msg));
        conn.on('close', () => {
          this.lobby.guestConnected = false;
          this.lobby.guestNick = '';
          this.conn = null;
          this._stopPingLoop();
          this._emit('lobby_update', this.lobby);
          this._emit('peer_left');
        });
      });

      this.peer.on('error', (err) => {
        this._emit('error', `開房失敗：${err.type || err.message}`);
      });
    }

    joinRoom(code, opts, myAvatar) {
      if (!this.isReady()) {
        this._emit('error', '無法載入 PeerJS 連線套件。');
        return;
      }
      const clean = String(code || '').replace(/\D/g, '').slice(0, 6);
      if (!clean) {
        this._emit('error', '請輸入 4 碼房間號！');
        return;
      }
      this.disconnect();
      this.roomCode = clean;
      this.role = 'client';
      this._myAvatar = myAvatar || null;
      this._emit('status', `正在連線房間 ${clean}…`);

      this.peer = new global.Peer(undefined, {
        debug: 1,
        config: this._getIceConfig()
      });

      this.peer.on('open', () => {
        const conn = this.peer.connect(ROOM_PREFIX + clean, { reliable: true });
        this.conn = conn;
        conn.on('open', () => {
          conn.send({
            t: 'hello',
            nick: opts.nick || '客隊同事',
            awayTeam: opts.awayTeam || 'D',
            avatar: myAvatar || null
          });
          this._startPingLoop();
          this._emit('room_ready', { code: clean, isHost: false });
        });
        conn.on('data', (msg) => this._onClientMsg(msg));
        conn.on('close', () => {
          this._emit('error', '與房主連線已中斷。');
          this.disconnect();
        });
        conn.on('error', (err) => {
          this._emit('error', `連線錯誤：${err.message || err}`);
        });
      });

      this.peer.on('error', (err) => {
        this._emit('error', `找不到房間 ${clean}：${err.type || err.message}`);
      });
    }

    _onHostMsg(msg) {
      if (!msg || !msg.t) return;
      if (msg.t === 'hello') {
        this.lobby.guestNick = String(msg.nick || '客隊同事').slice(0, 12);
        this.lobby.guestConnected = true;
        if (msg.awayTeam && msg.awayTeam !== this.lobby.homeTeam) {
          this.lobby.awayTeam = msg.awayTeam;
        }
        if (msg.avatar) this._emit('avatar_sync', { side: 'away', dataUrl: msg.avatar });
        this.broadcastLobby();
      } else if (msg.t === 'pick_team') {
        this.lobby.awayTeam = msg.team;
        this.broadcastLobby();
      } else if (msg.t === 'avatar') {
        this._emit('avatar_sync', { side: 'away', dataUrl: msg.dataUrl });
      } else if (msg.t === 'inp') {
        this._emit('remote_input', msg.d);
      } else if (msg.t === 'ping') {
        this._send({ t: 'pong', ts: msg.ts });
      } else if (msg.t === 'pong') {
        this.ping = Math.max(1, Date.now() - msg.ts);
        this._emit('ping_update', this.ping);
      }
    }

    _onClientMsg(msg) {
      if (!msg || !msg.t) return;
      if (msg.t === 'full') {
        this._emit('error', '該房間已滿（目前為 1v1 棒球對決）。');
        this.disconnect();
      } else if (msg.t === 'lobby') {
        this.lobby = msg.lobby;
        this._emit('lobby_update', this.lobby);
      } else if (msg.t === 'avatar') {
        this._emit('avatar_sync', { side: msg.side, dataUrl: msg.dataUrl });
      } else if (msg.t === 'start') {
        this._emit('match_start_remote', msg.opts);
      } else if (msg.t === 'snap') {
        this._emit('snapshot', msg.s);
      } else if (msg.t === 'ev') {
        this._emit('remote_events', msg.list);
      } else if (msg.t === 'ping') {
        this._send({ t: 'pong', ts: msg.ts });
      } else if (msg.t === 'pong') {
        this.ping = Math.max(1, Date.now() - msg.ts);
        this._emit('ping_update', this.ping);
      }
    }

    updateLobby(patch) {
      if (this.role === 'host') {
        Object.assign(this.lobby, patch);
        this.broadcastLobby();
      } else if (this.role === 'client' && patch.awayTeam) {
        this._send({ t: 'pick_team', team: patch.awayTeam });
      }
    }

    broadcastLobby() {
      if (this.role !== 'host') return;
      this._emit('lobby_update', this.lobby);
      this._send({ t: 'lobby', lobby: this.lobby });
    }

    sendAvatar(dataUrl) {
      this._myAvatar = dataUrl;
      this._send({ t: 'avatar', side: this.role === 'host' ? 'home' : 'away', dataUrl });
    }

    sendStart(opts) {
      if (this.role === 'host') this._send({ t: 'start', opts });
    }

    sendSnapshot(snap) {
      if (this.role === 'host') this._send({ t: 'snap', s: snap });
    }

    sendEvents(list) {
      if (this.role === 'host' && list.length) this._send({ t: 'ev', list });
    }

    sendInput(input) {
      if (this.role === 'client') this._send({ t: 'inp', d: input });
    }

    _send(payload) {
      if (this.conn && this.conn.open) {
        try { this.conn.send(payload); } catch (e) {}
      }
    }

    _startPingLoop() {
      this._stopPingLoop();
      this.pingTimer = setInterval(() => {
        this._send({ t: 'ping', ts: Date.now() });
      }, 2000);
    }

    _stopPingLoop() {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
    }

    disconnect() {
      this._stopPingLoop();
      if (this.conn) {
        try { this.conn.close(); } catch (e) {}
        this.conn = null;
      }
      if (this.peer) {
        try { this.peer.destroy(); } catch (e) {}
        this.peer = null;
      }
      this.role = 'offline';
      this.roomCode = '';
      this.ping = 0;
    }
  }

  global.BaseballNet = new BaseballNetManager();
})(window);
