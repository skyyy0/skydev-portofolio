const path = require('path');
const express = require('express');
const chatHandler = require('./api/chat.js');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Serverless API route migrated from Vercel /api/chat.js
app.all('/api/chat', (req, res) => chatHandler(req, res));
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

// Prevent exposing server/config files as static assets
const BLOCKED_FILES = new Set([
  '/server.js',
  '/package.json',
  '/package-lock.json',
  '/vercel.json',
  '/README.md',
]);

app.use((req, res, next) => {
  if (BLOCKED_FILES.has(req.path) || req.path.startsWith('/.')) {
    return res.status(404).send('Not found');
  }
  next();
});

app.get('/llms.txt', (_req, res) => {
  res.type('text/plain; charset=utf-8');
  res.sendFile(path.join(__dirname, 'llms.txt'));
});

app.get('/llms-full.txt', (_req, res) => {
  res.type('text/plain; charset=utf-8');
  res.sendFile(path.join(__dirname, 'llms-full.txt'));
});

app.use(
  express.static(__dirname, {
    extensions: ['html'],
    dotfiles: 'ignore',
  })
);

if (!process.env.VERCEL) {
  app.listen(PORT, HOST, () => {
    console.log(`Server running at http://${HOST}:${PORT}`);
  });
}

module.exports = app;
