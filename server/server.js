// NEON STRIKE — PeerServer для мультиплеера
// Разворачивается на Render, поднимает WebSocket-сигнальный сервер
// для PeerJS. Клиент подключается через wss://<ваш-домен>/peerjs

const express = require('express');
const http = require('http');
const cors = require('cors');
const { ExpressPeerServer } = require('peer');

const app = express();
app.use(cors());

// Простой health-check для Render
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'NEON STRIKE PeerServer',
    uptime: Math.floor(process.uptime()) + 's',
    peers: peerServer._clients ? peerServer._clients.peerjs.size : 0
  });
});

const server = http.createServer(app);

const PEER_PATH = process.env.PEER_PATH || '/peerjs';

const peerServer = ExpressPeerServer(server, {
  path: PEER_PATH,
  proxied: true,          // Render работает за прокси
  allow_discovery: false, // не даём клиентам видеть список всех пиров
  alive_timeout: 60000    // соединение считается мёртвым через 60с тишины
});

// Подключаем PeerServer под тем же префиксом
app.use(PEER_PATH, peerServer);

// Логирование подключений/отключений
peerServer.on('connection', (client) => {
  console.log(`[peer] connected: ${client.getId()}`);
});
peerServer.on('disconnect', (client) => {
  console.log(`[peer] disconnected: ${client.getId()}`);
});

const PORT = process.env.PORT || 10000;
server.listen(PORT, () => {
  console.log(`NEON STRIKE PeerServer listening on port ${PORT}`);
  console.log(`Path: ${PEER_PATH}`);
  console.log(`Health check: http://localhost:${PORT}/`);
});

// Аккуратное завершение при деплое
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down...');
  server.close(() => process.exit(0));
});
