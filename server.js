// server.js
const http = require('http');
const WebSocket = require('ws');

const server = http.createServer();
const wss = new WebSocket.Server({ server });

const rooms = new Map();

wss.on('connection', (ws) => {
  ws.id = Math.random().toString(36).slice(2, 9);

  ws.on('message', (data) => {
    const msg = JSON.parse(data);

    if (msg.type === 'join') {
      if (!rooms.has(msg.room)) rooms.set(msg.room, new Map());
      const room = rooms.get(msg.room);
      room.set(ws.id, ws);
      ws.room = msg.room;
      ws.isHost = room.size === 1; // Первый вошедший становится хостом
      
      ws.send(JSON.stringify({ type: 'you-joined', id: ws.id, isHost: ws.isHost }));
      
      room.forEach((peer, id) => {
        if (id !== ws.id) peer.send(JSON.stringify({ type: 'new-peer', peerId: ws.id }));
      });
    }

    if (['offer', 'answer', 'ice-candidate'].includes(msg.type)) {
      const room = rooms.get(ws.room);
      const target = room.get(msg.to);
      if (target) target.send(JSON.stringify({ ...msg, from: ws.id }));
    }
  });

  ws.on('close', () => {
    const room = rooms.get(ws.room);
    if (room) {
      room.delete(ws.id);
      room.forEach(p => p.send(JSON.stringify({ type: 'peer-left', id: ws.id })));
      if (room.size === 0) rooms.delete(ws.room);
    }
  });
});

server.listen(3000, () => console.log('🟢 Signaling server running on ws://localhost:3000'));
