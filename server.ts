import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import {createServer as createViteServer} from 'vite';
import {createApiApp} from './server/apiApp.ts';
import {getDb, UPLOADS_DIR} from './server/db.ts';
import {ensureBuiltinKnowledgeDocuments} from './server/knowledgeService.ts';
import {buildSecurityHeaders} from './shared/securityCore.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const db = getDb();
  await ensureBuiltinKnowledgeDocuments(db, UPLOADS_DIR);
  const isProd = process.env.NODE_ENV === 'production';
  const app = createApiApp(db, UPLOADS_DIR, {
    disableAuthForLocalDev: !isProd,
  });

  // Frontend middleware / static serving

  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) {
      const isHttps =
        req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
      const secHeaders = buildSecurityHeaders({
        isApi: false,
        isHttps,
        isDevHtml: !isProd,
      });
      for (const [k, v] of Object.entries(secHeaders)) {
        res.setHeader(k, v);
      }
    }
    next();
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path === '/@vite/client' || req.path === '/bundledDevClient.mjs') {
        delete req.headers['if-none-match'];
        const chunks: Buffer[] = [];
        const origWrite = res.write.bind(res);
        const origEnd = res.end.bind(res);
        res.write = ((chunk: unknown, ...args: unknown[]) => {
          if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          const cb = args.find((a) => typeof a === 'function') as (() => void) | undefined;
          if (cb) cb();
          return true;
        }) as typeof res.write;
        res.end = ((chunk?: unknown, ...args: unknown[]) => {
          if (chunk && typeof chunk !== 'function') {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          const raw = Buffer.concat(chunks).toString('utf-8');
          const patched = raw.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in preview runtime */',
          );
          res.removeHeader('Content-Length');
          res.removeHeader('ETag');
          res.setHeader('Cache-Control', 'no-store');
          res.write = origWrite;
          res.end = origEnd;
          return origEnd(patched, ...(args.filter((a) => typeof a === 'function') as [() => void]));
        }) as typeof res.end;
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`COLOUR CAT server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start COLOUR CAT server:', err);
  process.exit(1);
});
