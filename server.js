'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 8080;
const ROOT = path.resolve(__dirname);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject'
};

const ALLOWED_ROOT_HTML = new Set([
  'index.html',
  'login.html',
  'register.html',
  'dashboard.html',
  'admin.html',
  'branches.html',
  'policy.html',
  'contact.html'
]);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://*.smartsuppchat.com https://*.smartsuppcdn.com; style-src 'self' 'unsafe-inline' https://*.smartsuppcdn.com; img-src 'self' data: https://*.smartsuppcdn.com; font-src 'self' data: https://*.smartsuppcdn.com; media-src 'self' https://*.smartsuppcdn.com; connect-src 'self' https://bzrctbmqltznbkdnkjyz.supabase.co https://*.smartsupp.com https://*.smartsuppchat.com https://*.smartsuppcdn.com wss://*.smartsupp.com wss://*.smartsuppchat.com; frame-src 'self' https://*.smartsuppchat.com https://*.smartsuppcdn.com https://www.smartsupp.com; object-src 'none'; base-uri 'self'; frame-ancestors 'self';"
};

function sendError(res, status, message) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8'
  });
  res.end(message);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendError(res, 405, 'Method Not Allowed');
  }

  let pathname;
  try {
    const parsedUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    return sendError(res, 400, 'Bad Request');
  }

  if (pathname.includes('\0')) {
    return sendError(res, 400, 'Bad Request');
  }

  if (pathname === '/') {
    pathname = '/index.html';
  }

  const relativePath = pathname.replace(/^[/\\]+/, '');
  const resolved = path.resolve(ROOT, relativePath);

  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
    return sendError(res, 403, 'Forbidden');
  }

  const normalizedRel = path.relative(ROOT, resolved).replace(/\\/g, '/');
  if (normalizedRel.split('/').some((seg) => seg.startsWith('.'))) {
    return sendError(res, 403, 'Forbidden');
  }

  const isAllowedRootPage = ALLOWED_ROOT_HTML.has(normalizedRel);
  const isAsset = normalizedRel.startsWith('assets/');

  if (!isAllowedRootPage && !isAsset) {
    if (normalizedRel === 'server.js' || normalizedRel === 'start-localhost.bat') {
      return sendError(res, 403, 'Forbidden');
    }
    return sendError(res, 404, 'Not Found');
  }

  const ext = path.extname(resolved).toLowerCase();
  const contentType = MIME_TYPES[ext];
  if (!contentType) {
    return sendError(res, 403, 'Forbidden');
  }

  fs.stat(resolved, (err, stats) => {
    if (err || !stats.isFile()) {
      return sendError(res, 404, 'Not Found');
    }

    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Cache-Control': 'no-cache'
    });

    if (req.method === 'HEAD') {
      return res.end();
    }

    const stream = fs.createReadStream(resolved);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendError(res, 500, 'Internal Server Error');
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Local site running at http://${HOST}:${PORT}/`);
  console.log('Press Ctrl+C to stop the server.');
});
