import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Readable } from 'stream';
import net from 'net';
import compression from 'compression';
import dotenv from 'dotenv';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './src/api/config.ts';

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

const CRAWLER_UA_RE = /(googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|facebookexternalhit|twitterbot|whatsapp|telegrambot|discordbot|linkedinbot|applebot|crawler|spider)/i;

function getOrigin(req: express.Request): string {
  const envUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl;
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

async function fetchSupabaseRest<T>(restPath: string, timeoutMs = 3500): Promise<T | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${restPath}`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

interface PublicBookSeoRow {
  id: string;
  title: string;
  author?: string | null;
  description?: string | null;
  category?: string | null;
  cover_url?: string | null;
  page_count?: number | null;
  download_count?: number | null;
}

const STATIC_ROUTE_SEO: Record<string, { title: string; description: string }> = {
  '/browse': {
    title: 'Browse Books & Topics | OpenShelf',
    description: 'Search and read open-access PDF books across literature, science, and education from around the world.',
  },
  '/collections': {
    title: 'Curated Booklists & Series | OpenShelf',
    description: 'Explore curated reading lists, complete author collections, and thematic PDF booklists shared by readers worldwide.',
  },
  '/authors': {
    title: 'Authors & Works | OpenShelf',
    description: 'Discover authors from around the world and read their open-access PDF editions online.',
  },
  '/demand': {
    title: 'Book Requests | OpenShelf',
    description: 'Request PDF editions you are looking for or share open-access books requested by the global community.',
  },
};

async function injectRouteSeoHtml(html: string, req: express.Request): Promise<string> {
  const origin = getOrigin(req);
  const reqPath = (req.path || '/').replace(/\/+$/, '') || '/';
  const canonicalUrl = `${origin}${reqPath === '/' ? '/' : reqPath}`;
  const defaultImage = `${origin}/og-image.png`;

  let out = html
    .replace(/<meta property="og:url" content="[^"]*"\s*\/?>/i, `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`)
    .replace(/<meta property="og:image" content="\/og-image\.png"\s*\/?>/i, `<meta property="og:image" content="${escapeHtmlAttr(defaultImage)}" />`)
    .replace(/<meta name="twitter:image" content="\/og-image\.png"\s*\/?>/i, `<meta name="twitter:image" content="${escapeHtmlAttr(defaultImage)}" />`);

  if (/<link rel="canonical"/i.test(out)) {
    out = out.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`);
  } else {
    out = out.replace('</head>', `  <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />\n  </head>`);
  }

  const bookMatch = reqPath.match(/^\/(?:book|read)\/([a-zA-Z0-9_-]{1,80})$/);
  if (bookMatch) {
    const bookId = bookMatch[1];
    const rows = await fetchSupabaseRest<PublicBookSeoRow[]>(
      `books?select=id,title,author,description,category,cover_url,page_count,download_count&id=eq.${encodeURIComponent(bookId)}&status=eq.approved&is_private=eq.false&limit=1`
    );
    const book = rows?.[0];
    if (book) {
      const seoTitle = `${book.title}${book.author ? ` — ${book.author}` : ''} | OpenShelf`;
      const seoDesc = (book.description || `${book.title}${book.author ? ` (${book.author})` : ''} — Read online or download PDF free on OpenShelf.`)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 220);
      const seoImage = book.cover_url && /^https?:\/\//i.test(book.cover_url) ? book.cover_url : defaultImage;

      out = out
        .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlAttr(seoTitle)}</title>`)
        .replace(
          /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="description" content="${escapeHtmlAttr(seoDesc)}" />`
        )
        .replace(/<meta property="og:type" content="[^"]*"\s*\/?>/i, `<meta property="og:type" content="book" />`)
        .replace(/<meta property="og:title" content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${escapeHtmlAttr(seoTitle)}" />`)
        .replace(
          /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:description" content="${escapeHtmlAttr(seoDesc)}" />`
        )
        .replace(/<meta property="og:image" content="[^"]*"\s*\/?>/i, `<meta property="og:image" content="${escapeHtmlAttr(seoImage)}" />`)
        .replace(/<meta name="twitter:title" content="[^"]*"\s*\/?>/i, `<meta name="twitter:title" content="${escapeHtmlAttr(seoTitle)}" />`)
        .replace(
          /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="twitter:description" content="${escapeHtmlAttr(seoDesc)}" />`
        )
        .replace(/<meta name="twitter:image" content="[^"]*"\s*\/?>/i, `<meta name="twitter:image" content="${escapeHtmlAttr(seoImage)}" />`);

      const bookJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'Book',
        name: book.title,
        url: canonicalUrl,
        image: seoImage,
        description: seoDesc,
        bookFormat: 'https://schema.org/EBook',
        ...(book.author ? { author: { '@type': 'Person', name: book.author } } : {}),
        ...(book.category ? { genre: book.category } : {}),
        ...(book.page_count ? { numberOfPages: book.page_count } : {}),
        isAccessibleForFree: true,
      };
      out = out.replace(
        '</head>',
        `  <script type="application/ld+json">${safeJsonLd(bookJsonLd)}</script>\n  </head>`
      );
    }
    return out;
  }

  const staticMeta = STATIC_ROUTE_SEO[reqPath];
  if (staticMeta) {
    out = out
      .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlAttr(staticMeta.title)}</title>`)
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="description" content="${escapeHtmlAttr(staticMeta.description)}" />`
      )
      .replace(/<meta property="og:title" content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${escapeHtmlAttr(staticMeta.title)}" />`)
      .replace(
        /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:description" content="${escapeHtmlAttr(staticMeta.description)}" />`
      );
  }

  return out;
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
      return res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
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

  // Crawler robots.txt with absolute Sitemap URL
  app.get('/robots.txt', (req, res) => {
    const origin = getOrigin(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`);
  });

  // Dynamic public sitemap.xml (10-minute in-memory cache per origin)
  const sitemapCache = new Map<string, { xml: string; expiresAt: number }>();
  app.get('/sitemap.xml', async (req, res) => {
    const origin = getOrigin(req);
    const now = Date.now();
    const cached = sitemapCache.get(origin);
    if (cached && now < cached.expiresAt) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=600');
      return res.send(cached.xml);
    }

    const urls: Array<{ loc: string; lastmod?: string; changefreq: string; priority: string }> = [
      { loc: `${origin}/`, changefreq: 'daily', priority: '1.0' },
      { loc: `${origin}/browse`, changefreq: 'daily', priority: '0.9' },
      { loc: `${origin}/collections`, changefreq: 'weekly', priority: '0.8' },
      { loc: `${origin}/authors`, changefreq: 'weekly', priority: '0.8' },
      { loc: `${origin}/demand`, changefreq: 'weekly', priority: '0.6' },
    ];

    const [books, collections] = await Promise.all([
      fetchSupabaseRest<Array<{ id: string; author?: string | null; updated_at?: string | null; created_at?: string | null }>>(
        'books?select=id,author,updated_at,created_at&status=eq.approved&is_private=eq.false&order=download_count.desc&limit=1000'
      ),
      fetchSupabaseRest<Array<{ id: string; slug?: string | null; updated_at?: string | null }>>(
        'collections?select=id,slug,updated_at&visibility=eq.public&order=updated_at.desc&limit=200'
      ),
    ]);

    const seenAuthors = new Set<string>();
    if (Array.isArray(books)) {
      for (const b of books) {
        if (!b?.id) continue;
        const lastmodRaw = b.updated_at || b.created_at;
        const lastmod = lastmodRaw ? String(lastmodRaw).slice(0, 10) : undefined;
        urls.push({
          loc: `${origin}/book/${encodeURIComponent(b.id)}`,
          lastmod,
          changefreq: 'weekly',
          priority: '0.85',
        });
        const author = b.author?.trim();
        if (author && seenAuthors.size < 200 && !seenAuthors.has(author)) {
          seenAuthors.add(author);
          urls.push({
            loc: `${origin}/author/${encodeURIComponent(author)}`,
            changefreq: 'weekly',
            priority: '0.7',
          });
        }
      }
    }

    if (Array.isArray(collections)) {
      for (const c of collections) {
        const key = c?.slug?.trim() || c?.id;
        if (!key) continue;
        const lastmod = c.updated_at ? String(c.updated_at).slice(0, 10) : undefined;
        urls.push({
          loc: `${origin}/collection/${encodeURIComponent(key)}`,
          lastmod,
          changefreq: 'weekly',
          priority: '0.75',
        });
      }
    }

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      urls
        .map(
          (u) =>
            `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n` +
            (u.lastmod ? `    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n` : '') +
            `    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
        )
        .join('\n') +
      `\n</urlset>\n`;

    sitemapCache.set(origin, { xml, expiresAt: now + 600_000 });
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.send(xml);
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
      },
      appType: 'spa',
    });

    // Enrich HTML metadata for crawlers/link-previews even in dev mode
    app.use(async (req, res, next) => {
      const ua = String(req.headers['user-agent'] || '');
      const acceptsHtml = String(req.headers.accept || '').includes('text/html');
      if (
        req.method === 'GET' &&
        CRAWLER_UA_RE.test(ua) &&
        (acceptsHtml || !req.path.includes('.')) &&
        !req.path.startsWith('/api/') &&
        !req.path.startsWith('/@') &&
        !req.path.startsWith('/src/')
      ) {
        try {
          const rawTemplate = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
          const viteHtml = await vite.transformIndexHtml(req.originalUrl, rawTemplate);
          const enriched = await injectRouteSeoHtml(viteHtml, req);
          res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').end(enriched);
          return;
        } catch (err) {
          return next(err);
        }
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const distIndexPath = path.resolve(distPath, 'index.html');
    let cachedIndexHtml: string | null = null;
    try {
      cachedIndexHtml = fs.readFileSync(distIndexPath, 'utf-8');
    } catch {
      cachedIndexHtml = null;
    }

    app.use(express.static(distPath, {
      index: false,
      setHeaders: (res, p) => {
        const fileName = path.basename(p);
        const isRevalidated = fileName === 'sw.js' || fileName === 'index.html' || fileName === 'manifest.webmanifest';
        res.setHeader(
          'Cache-Control',
          p.includes(`${path.sep}assets${path.sep}`)
            ? 'public, max-age=31536000, immutable'
            : isRevalidated
              ? 'no-cache'
              : 'public, max-age=3600'
        );
      },
    }));

    app.get('*', async (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      const template = cachedIndexHtml || fs.readFileSync(distIndexPath, 'utf-8');
      try {
        const enriched = await injectRouteSeoHtml(template, req);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(enriched);
      } catch {
        res.sendFile(distIndexPath);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OpenShelf server running on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Fatal error starting server:', err);
  process.exit(1);
});
