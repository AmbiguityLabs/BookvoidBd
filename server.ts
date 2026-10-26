import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { Readable } from 'stream';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  // Endpoint to proxy Hugging Face Git LFS upload chunks
  // Uses raw buffer to ensure exact Content-Length is sent without chunked encoding corruption
  app.put('/api/proxy-upload', express.raw({ limit: '1024mb', type: () => true }), async (req, res) => {
    const targetUrl = (req.query.targetUrl as string) || (req.headers['x-target-url'] as string);
    if (!targetUrl) {
      return res.status(400).json({ error: 'Missing targetUrl parameter' });
    }

    try {
      const forwardHeaders: Record<string, string> = {};

      // 1. Forward any plan headers passed from client
      if (req.headers['x-forward-headers']) {
        try {
          const parsed = JSON.parse(req.headers['x-forward-headers'] as string);
          if (parsed && typeof parsed === 'object') {
            Object.assign(forwardHeaders, parsed);
          }
        } catch (e) {
          console.warn('Could not parse x-forward-headers:', e);
        }
      }

      // 2. Set Content-Type
      if (!forwardHeaders['Content-Type']) {
        forwardHeaders['Content-Type'] = (req.headers['content-type'] as string) || 'application/octet-stream';
      }

      // 3. Obtain body as Buffer or stream fallback
      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : null;

      let hfRes: Response;
      if (bodyBuffer && bodyBuffer.length > 0) {
        forwardHeaders['Content-Length'] = String(bodyBuffer.length);
        hfRes = await fetch(targetUrl, {
          method: 'PUT',
          headers: forwardHeaders,
          body: bodyBuffer as unknown as BodyInit,
        });
      } else {
        if (req.headers['content-length']) {
          forwardHeaders['Content-Length'] = req.headers['content-length'] as string;
        }
        const webStream = Readable.toWeb(req) as unknown as BodyInit;
        hfRes = await fetch(targetUrl, {
          method: 'PUT',
          headers: forwardHeaders,
          body: webStream,
          ...({ duplex: 'half' } as Record<string, unknown>),
        });
      }

      const etag = hfRes.headers.get('etag');
      if (etag) {
        res.setHeader('ETag', etag);
        res.setHeader('Access-Control-Expose-Headers', 'ETag');
      }

      if (!hfRes.ok) {
        const errorText = await hfRes.text();
        console.warn(`Hugging Face proxy upload returned status ${hfRes.status}:`, errorText);
        return res.status(hfRes.status).send(errorText);
      }

      res.status(hfRes.status).end();
    } catch (err: any) {
      console.error('Proxy upload exception:', err);
      res.status(502).json({ error: err.message || 'Proxy upload to storage failed' });
    }
  });

  // Basic API Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`e-bookBd server running on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Fatal error starting server:', err);
  process.exit(1);
});
