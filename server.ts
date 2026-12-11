import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { Readable } from 'stream';
import net from 'net';
import compression from 'compression';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_HOSTS = (process.env.PROXY_ALLOWED_HOSTS || 'huggingface.co,hf.co,amazonaws.com,cloudfront.net')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const ENFORCE_ALLOWLIST = process.env.PROXY_ENFORCE === 'true';

function hostAllowed(h: string): boolean {
  return ALLOWED_HOSTS.some((a) => h === a || h.endsWith('.' + a));
}

function isSafeTarget(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (net.isIP(h)) return false; // no raw IPs (blocks 127.*, 10.*, 169.254.* …)
    if (!hostAllowed(h)) {
      console.warn('[proxy-upload] host not in allowlist:', h);
      if (ENFORCE_ALLOWLIST) return false;
    }
    return true;
  } catch { return false; }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);

  // 1. Force HTTPS in production
  app.use((req, res, next) => {
    if (isProd) {
      const proto = req.headers['x-forwarded-proto'];
      if (proto && proto !== 'https') {
        const host = req.headers.host;
        return res.redirect(301, `https://${host}${req.url}`);
      }
    }
    next();
  });

  // 2. Comprehensive Security Headers
  app.use((_req, res, next) => {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // 3. In-memory IP rate limiter to stop spam/abuse with auto-cleanup
  const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of rateLimitMap) {
      if (now > v.resetAt) rateLimitMap.delete(k);
    }
  }, 60_000).unref();

  app.use('/api/', (req, res, next) => {
    if (req.path === '/proxy-upload') return next(); // Handled by dedicated concurrency limiter
    const ip = req.ip || (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const entry = rateLimitMap.get(ip);

    if (!entry || now > entry.resetAt) {
      rateLimitMap.set(ip, { count: 1, resetAt: now + 60_000 });
      return next();
    }

    entry.count += 1;
    // Allow up to 120 requests per minute per IP for API operations
    if (entry.count > 120) {
      return res.status(429).json({ error: 'অতিরিক্ত অনুরোধ করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
    }
    next();
  });

  app.use(compression({
    filter: (req, res) => !req.path.startsWith('/api/') && compression.filter(req, res), // never touch PDF/range streams
  }));

  // Upload Proxy Concurrency Limiter
  let activeUploads = 0;
  const MAX_ACTIVE_UPLOADS = Number(process.env.MAX_ACTIVE_UPLOADS) || 6;

  // Endpoint to proxy Hugging Face Git LFS upload chunks
  // Uses raw buffer to ensure exact Content-Length is sent without chunked encoding corruption
  app.put(
    '/api/proxy-upload',
    (req, res, next) => {
      const sfs = req.headers['sec-fetch-site'];
      if (sfs && sfs !== 'same-origin') return res.status(403).json({ error: 'Forbidden' });
      if (activeUploads >= MAX_ACTIVE_UPLOADS) {
        res.setHeader('Retry-After', '3');
        return res.status(503).json({ error: 'busy' });
      }
      activeUploads++;
      let done = false;
      const release = () => {
        if (!done) {
          done = true;
          activeUploads--;
        }
      };
      res.on('finish', release);
      res.on('close', release);
      next();
    },
    express.raw({ limit: '128mb', type: () => true }),
    async (req, res) => {
    const targetUrl = (req.query.targetUrl as string) || (req.headers['x-target-url'] as string);
    if (!targetUrl || !isSafeTarget(targetUrl)) {
      return res.status(400).json({ error: 'Invalid upload target' });
    }

    try {
      const forwardHeaders: Record<string, string> = {};

      // 1. Forward safe plan headers passed from client (strip hop-by-hop & privileged headers)
      const rawForward = req.headers['x-forward-headers'];
      if (typeof rawForward === 'string' && rawForward.length <= 8192) {
        try {
          const parsed = JSON.parse(rawForward);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const BLOCKED_HEADERS = new Set([
              'host', 'content-length', 'connection', 'transfer-encoding', 'keep-alive',
              'upgrade', 'te', 'trailer', 'expect', 'origin', 'referer', 'cookie',
              'user-agent', 'accept-encoding', 'authorization',
            ]);
            for (const [k, v] of Object.entries(parsed)) {
              const lk = k.toLowerCase();
              if (
                BLOCKED_HEADERS.has(lk) ||
                lk.startsWith('cf-') ||
                lk.startsWith('x-forwarded') ||
                lk.startsWith('proxy-')
              ) {
                continue;
              }
              if (v === null || v === undefined || typeof v === 'object') continue;
              forwardHeaders[k] = String(v);
            }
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

  // Secure streaming / download endpoint for private PDFs (deprecated)
  // Proxies directly to the Worker's GET /file/:bookId
  app.get('/api/file/:bookId', async (req, res) => {
    console.warn('[deprecated] /api/file hit');
    const { bookId } = req.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bookId)) {
      return res.status(400).json({ error: 'Invalid book ID' });
    }
    const isDownload = req.query.dl === '1' || req.query.download === '1';
    const workerBase = process.env.VITE_WORKER_URL || 'https://e-bookbdbackend.pasamaraooo49.workers.dev';
    const fwdParams = new URLSearchParams();
    if (typeof req.query.t === 'string' && req.query.t) fwdParams.set('t', req.query.t);
    if (isDownload) fwdParams.set('dl', '1');
    const qs = fwdParams.toString();
    const targetUrl = `${workerBase.replace(/\/$/, '')}/file/${encodeURIComponent(bookId.toLowerCase())}${qs ? `?${qs}` : ''}`;

    const ac = new AbortController();
    req.on('close', () => ac.abort());

    try {
      const fetchHeaders: Record<string, string> = {};
      if (req.headers['range']) {
        fetchHeaders['Range'] = req.headers['range'] as string;
      }
      if (req.headers['authorization']) {
        fetchHeaders['Authorization'] = req.headers['authorization'] as string;
      }

      const workerRes = await fetch(targetUrl, {
        method: 'GET',
        headers: fetchHeaders,
        signal: ac.signal,
      });

      if (!workerRes.ok && workerRes.status !== 206) {
        const errorText = await workerRes.text();
        return res.status(workerRes.status).send(errorText);
      }

      res.status(workerRes.status);
      const copyHeaders = [
        'content-type',
        'content-length',
        'content-range',
        'accept-ranges',
        'content-disposition',
        'etag',
      ];
      for (const h of copyHeaders) {
        const val = workerRes.headers.get(h);
        if (val) {
          res.setHeader(h, val);
        }
      }

      if (isDownload && !res.getHeader('content-disposition')) {
        res.setHeader('Content-Disposition', `attachment; filename="book-${bookId}.pdf"`);
      }

      if (workerRes.body) {
        const nodeStream = Readable.fromWeb(workerRes.body as any);
        nodeStream.pipe(res);
      } else {
        res.end();
      }
    } catch (err: any) {
      if (err.name === 'AbortError') return;
      console.error('Error streaming PDF file:', err);
      res.status(502).json({ error: 'পিডিএফ ফাইল লোড করতে সমস্যা হয়েছে।' });
    }
  });


  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath, {
      index: false,
      setHeaders: (res, p) => {
        res.setHeader(
          'Cache-Control',
          p.includes(`${path.sep}assets${path.sep}`)
            ? 'public, max-age=31536000, immutable'   // hashed filenames
            : 'public, max-age=3600'
        );
      },
    }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');      // index.html must always revalidate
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
