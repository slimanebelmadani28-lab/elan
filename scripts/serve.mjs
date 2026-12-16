#!/usr/bin/env node
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC_DIR = join(ROOT_DIR, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function loadEnvFile(file) {
  if (!existsSync(file)) return;
  try {
    const text = readFileSync(file, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    // Un fichier .env illisible ne doit pas empêcher le démarrage.
  }
}

loadEnvFile(join(ROOT_DIR, '.env'));

const PORT = Number.parseInt(process.env.PORT ?? '4173', 10);
const HOST = process.env.HOST ?? '127.0.0.1';

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function resolveRequestPath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const relative = decoded.replace(/^\/+/, '');
  const target = normalize(join(PUBLIC_DIR, relative));
  if (target !== PUBLIC_DIR && !target.startsWith(PUBLIC_DIR + sep)) return null;
  return target;
}

const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(res, 405, 'Méthode non autorisée', { Allow: 'GET, HEAD' });
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    let filePath = resolveRequestPath(url.pathname);
    if (!filePath) return send(res, 400, 'Requête invalide');

    let info = null;
    try {
      info = await stat(filePath);
    } catch {
      info = null;
    }

    if (info?.isDirectory()) {
      const indexPath = join(filePath, 'index.html');
      try {
        const indexInfo = await stat(indexPath);
        if (indexInfo.isFile()) {
          filePath = indexPath;
          info = indexInfo;
        }
      } catch {
        info = null;
      }
    }

    // /historique -> /historique.html (pratique pour les liens sans extension)
    if (!info && !extname(filePath)) {
      const htmlPath = `${filePath}.html`;
      try {
        const htmlInfo = await stat(htmlPath);
        if (htmlInfo.isFile()) {
          filePath = htmlPath;
          info = htmlInfo;
        }
      } catch {
        info = null;
      }
    }

    if (!info?.isFile()) {
      const notFound = join(PUBLIC_DIR, '404.html');
      try {
        const [body, notFoundInfo] = await Promise.all([readFile(notFound), stat(notFound)]);
        res.writeHead(404, {
          'Content-Type': MIME['.html'],
          'Content-Length': notFoundInfo.size,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        return res.end(req.method === 'HEAD' ? undefined : body);
      } catch {
        return send(res, 404, 'Page introuvable');
      }
    }

    const body = await readFile(filePath);
    const type = MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': info.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    if (req.method === 'HEAD') return res.end();
    res.end(body);
  } catch (error) {
    console.error('[élan] Erreur serveur :', error);
    if (!res.headersSent) send(res, 500, 'Erreur interne du serveur');
    else res.end();
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[élan] Le port ${PORT} est déjà utilisé. Définis PORT dans .env ou lance : PORT=4174 npm run dev`);
  } else {
    console.error('[élan] Impossible de démarrer le serveur :', error.message);
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Élan est lancé : http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n  Dossier servi : public/\n  Arrêt : Ctrl+C\n`);
});
