// network.js
class Network {
  constructor() {
    this.ws = null;
    this.peers = new Map();
    this.channels = new Map();      // Надёжный (выстрелы, события)
    this.unreliable = new Map();    // Ненадёжный (позиции, 30 раз/сек)
    this.isHost = false;
    this.myId = null;
    this.remotePlayers = new Map(); // id -> { mesh, yaw, pitch, health, team }
    this.handlers = {};
  }

  connect(roomId, handlers) {
    this.handlers = handlers;
    this.ws = new WebSocket('ws://localhost:3000');
    this.ws.onopen = () => this.ws.send(JSON.stringify({ type: 'join', room: roomId }));
    this.ws.onmessage = (e) => this._onSignal(JSON.parse(e.data));
  }

  async _onSignal(msg) {
    if (msg.type === 'you-joined') {
      this.myId = msg.id;
      this.isHost = msg.isHost;
      this.handlers.onReady?.(this.isHost);
    }
    if (msg.type === 'new-peer' && this.isHost) {
      await this._createPeer(msg.peerId, true);
    }
    if (msg.type === 'offer' && !this.peers.has(msg.from)) {
      await this._createPeer(msg.from, false);
      await this.peers.get(msg.from).setRemoteDescription(msg.offer);
      const answer = await this.peers.get(msg.from).createAnswer();
      await this.peers.get(msg.from).setLocalDescription(answer);
      this._sendSignal({ type: 'answer', to: msg.from, answer });
    }
    if (msg.type === 'answer') {
      await this.peers.get(msg.from).setRemoteDescription(msg.answer);
    }
    if (msg.type === 'ice-candidate') {
      await this.peers.get(msg.from).addIceCandidate(msg.candidate);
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
