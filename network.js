class Network {
  constructor() {
    this.ws = null;
    this.peers = new Map();
    this.channels = new Map();      // Надёжный (события, выстрелы)
    this.unreliable = new Map();    // Ненадёжный (позиции, как UDP)
    this.isHost = false;
    this.myId = null;
    this.remotePlayers = new Map(); // id -> { mesh, targetPos, targetRot, health }
    this.handlers = {};
  }

  connect(roomId, handlers) {
    this.handlers = handlers;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${protocol}//${window.location.host}`);
    
    this.ws.onopen = () => {
      console.log('Connected to signaling server');
      this.ws.send(JSON.stringify({ type: 'join', room: roomId }));
    };
    this.ws.onmessage = (e) => this._onSignal(JSON.parse(e.data));
  }

  async _onSignal(msg) {
    if (msg.type === 'you-joined') {
      this.myId = msg.id;
      this.isHost = msg.isHost;
      console.log(`Joined as: ${this.isHost ? 'HOST' : 'CLIENT'}`);
      this.handlers.onReady?.(this.isHost);
    }
    if (msg.type === 'new-peer' && this.isHost) {
      await this._createPeer(msg.peerId, true);
    }
    if (msg.type === 'offer' && !this.peers.has(msg.from)) {
      await this._createPeer(msg.from, false);
      await this.peers.get(msg.from).setRemoteDescription(new RTCSessionDescription(msg.offer));
      const answer = await this.peers.get(msg.from).createAnswer();
      await this.peers.get(msg.from).setLocalDescription(answer);
      this._sendSignal({ type: 'answer', to: msg.from, answer });
    }
    if (msg.type === 'answer') {
      await this.peers.get(msg.from).setRemoteDescription(new RTCSessionDescription(msg.answer));
    }
    if (msg.type === 'ice-candidate' && this.peers.has(msg.from)) {
      await this.peers.get(msg.from).addIceCandidate(new RTCIceCandidate(msg.candidate));
    }
    if (msg.type === 'peer-left') {
      this._removePeer(msg.id);
    }
  }

  async _createPeer(peerId, isInitiator) {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    this.peers.set(peerId, pc);

    const reliable = isInitiator ? pc.createDataChannel('reliable', { ordered: true }) : null;
    const unreliable = isInitiator ? pc.createDataChannel('unreliable', { ordered: false, maxRetransmits: 0 }) : null;

    pc.ondatachannel = (e) => {
      if (e.channel.label === 'reliable') this._setupReliable(peerId, e.channel);
      if (e.channel.label === 'unreliable') this._setupUnreliable(peerId, e.channel);
    };

    if (reliable) this._setupReliable(peerId, reliable);
    if (unreliable) this._setupUnreliable(peerId, unreliable);

    pc.onicecandidate = (e) => {
      if (e.candidate) this._sendSignal({ type: 'ice-candidate', to: peerId, candidate: e.candidate });
    };

    if (isInitiator) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this._sendSignal({ type: 'offer', to: peerId, offer });
    }
  }

  _setupReliable(peerId, ch) {
    this.channels.set(peerId, ch);
    ch.onmessage = (e) => this.handlers.onMessage?.(peerId, JSON.parse(e.data));
  }

  _setupUnreliable(peerId, ch) {
    this.unreliable.set(peerId, ch);
    ch.onmessage = (e) => this.handlers.onPosition?.(peerId, e.data);
  }

  _removePeer(peerId) {
    const p = this.remotePlayers.get(peerId);
    if (p && p.mesh) p.mesh.scene.remove(p.mesh);
    this.remotePlayers.delete(peerId);
    this.peers.delete(peerId);
    this.channels.delete(peerId);
    this.unreliable.delete(peerId);
  }

  sendReliable(data) {
    const msg = JSON.stringify(data);
    this.channels.forEach(ch => ch.readyState === 'open' && ch.send(msg));
  }

  sendPosition(float32Array) {
    this.unreliable.forEach(ch => ch.readyState === 'open' && ch.send(float32Array.buffer));
  }

  _sendSignal(msg) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}

window.net = new Network();
