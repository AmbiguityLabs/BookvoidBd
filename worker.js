/**
 * PDFGate v4.1 (Cloudflare Worker) — e-bookBd
 * Handles private Hugging Face Git LFS upload, moderation, book read/view events,
 * and secure streaming/download of PDFs from PRIVATE Hugging Face datasets.
 * 
 * Endpoints:
 * - GET  /health               -> Server health check
 * - POST /upload/init          -> Initiate Git LFS upload session
 * - POST /upload/complete      -> Verify uploaded PDF and insert record into Supabase
 * - GET  /file/:book_id        -> Stream approved PDF from private HF dataset (supports Range requests)
 * - GET  /file/:book_id?dl=1   -> Download approved PDF as attachment
 * - POST /admin/approve        -> Approve pending book (admin/moderator)
 * - POST /admin/reject         -> Reject pending book (admin/moderator)
 * - POST /book/event           -> Record view, download, or read event + progress
 *
 * Secrets required in Cloudflare Worker dashboard:
 * - HF_TOKEN: Hugging Face access token with Write/Read access to the dataset repo
 * - SIGN_KEY: Random 32+ character string for HMAC-SHA256 session token signing
 * - SUPABASE_SERVICE_KEY: Supabase service_role secret key
 *
 * Environment variables:
 * - HF_REPO: "mdmahbub2024/e-bookBd" (or your dataset repo)
 * - SUPABASE_URL: "https://msuetondmaoivismldpy.supabase.co"
 * - SUPABASE_ANON_KEY: anon key
 * - ALLOWED_ORIGINS: "*" or comma-separated list of allowed frontend origins
 * - ALLOW_ANON: "false"
 * - MAX_UPLOAD_MB: "1024"
 * - STRICT_EOF: "true"
 */

const DEFAULTS = {
  HF_REPO: "mdmahbub2024/e-bookBd",
  ALLOW_ANON: "false",
  ALLOWED_ORIGINS: "*",
  SUPABASE_URL: "https://msuetondmaoivismldpy.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1zdWV0b25kbWFvaXZpc21sZHB5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5MTgwODMsImV4cCI6MjEwODQ5NDA4M30.WfZtHf2N6mV7uGnXQIVWRbSjK4jEcgPN_z_TrNgMpWo",
};

const LFS = "application/vnd.git-lfs+json";
const HEX64 = /^[0-9a-f]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const enc = new TextEncoder();

class HttpError extends Error {
  constructor(code, detail) {
    super(detail);
    this.code = code;
    this.detail = detail;
  }
}

const J = (code, body, h = {}) =>
  new Response(JSON.stringify(body), {
    status: code,
    headers: { "Content-Type": "application/json", ...h },
  });

function conf(env) {
  return {
    ep: (env.HF_ENDPOINT || "https://huggingface.co").replace(/\/+$/, ""),
    repo: env.HF_REPO || DEFAULTS.HF_REPO,
    token: env.HF_TOKEN,
    maxBytes: (parseInt(env.MAX_UPLOAD_MB) || 1024) * 1024 * 1024,
    strictEOF: (env.STRICT_EOF || "true").toLowerCase() === "true",
    origins: (env.ALLOWED_ORIGINS || "*").split(",").map((s) => s.trim()).filter(Boolean),
    allowAnon: (env.ALLOW_ANON || "false").toLowerCase() === "true",
    sessionSec: 3 * 3600,
  };
}

// ───────── HMAC-SHA256 Token Helpers ─────────
const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const unb64u = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const hmacKey = (secret, usage) =>
  crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usage
  );

async function sign(env, payload) {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(env.SIGN_KEY, ["sign"]),
    enc.encode(body)
  );
  return body + "." + b64u(sig);
}

async function unsign(env, tok) {
  const [body, sig] = String(tok || "").split(".");
  if (!body || !sig) throw new HttpError(400, "সেশন টোকেন ভুল");
  let ok = false;
  try {
    ok = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(env.SIGN_KEY, ["verify"]),
      unb64u(sig),
      enc.encode(body)
    );
  } catch {}
  if (!ok) throw new HttpError(400, "সেশন টোকেন ভুল");
  const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
  if (Date.now() / 1000 > p.exp) throw new HttpError(410, "সেশনের মেয়াদ শেষ, আবার শুরু করুন");
  return p;
}

// ───────── Authentication ─────────
async function authUser(req, env, c) {
  if (c.allowAnon && !(req.headers.get("Authorization") || "").startsWith("Bearer ")) return "anon";
  if (!env.SUPABASE_URL) {
    if (c.allowAnon) return "anon";
    throw new HttpError(500, "সার্ভার কনফিগ অসম্পূর্ণ (SUPABASE_URL)");
  }
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) throw new HttpError(401, "লগইন করুন");
  const r = await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/auth/v1/user", {
    headers: { Authorization: auth, apikey: env.SUPABASE_ANON_KEY || DEFAULTS.SUPABASE_ANON_KEY },
  });
  if (!r.ok) throw new HttpError(401, "লগইন মেয়াদোত্তীর্ণ বা ভুল");
  const u = await r.json();
  if (!u.id) throw new HttpError(401, "লগইন ভুল");
  return u.id;
}

// ───────── Supabase REST (service_role) ─────────
async function sb(env, path, init = {}) {
  const key = env.SUPABASE_SERVICE_KEY;
  return fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

async function sbGet(env, path) {
  const r = await sb(env, path);
  if (!r.ok) throw new Error(`Supabase ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

async function findBySha(env, oid) {
  const rows = await sbGet(env, `books?sha256=eq.${oid}&select=id,status&limit=1`);
  return rows[0] || null;
}

async function insertBook(env, c, s, total) {
  const row = {
    title: s.meta.title || s.name.replace(/\.pdf$/i, ""),
    author: s.meta.author || null,
    category: s.cname || s.meta.category || null,
    category_id: s.cid || null,
    description: s.meta.description || null,
    cover_url: s.cover_url || s.meta.cover_url || null,
    size_bytes: total,
    sha256: s.oid,
    file_url: `${c.ep}/datasets/${c.repo}/resolve/main/${s.path}`,
    source_type: "file",
    status: "pending",
    uploader_id: s.uid === "anon" ? null : s.uid,
    hf_repo: c.repo,
    hf_path: s.path,
    rights_confirmed: true,
  };
  const r = await sb(env, "books", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(row),
  });
  if (r.status === 409) throw new HttpError(409, "এই বইটি আগে থেকেই আছে");
  if (!r.ok) throw new Error(`Supabase insert ${r.status} ${(await r.text()).slice(0, 300)}`);
  const book = (await r.json())[0];
  if (s.tids && s.tids.length) {
    const tr = await sb(env, "book_tags", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: JSON.stringify(s.tids.map((t) => ({ book_id: book.id, tag_id: t }))),
    });
    if (!tr.ok) console.log("ট্যাগ বসেনি", await tr.text());
  }
  return book;
}

// ───────── Hugging Face LFS & Storage ─────────
async function hfFetch(c, url, init = {}, auth = true) {
  const headers = { ...(init.headers || {}) };
  if (auth && c.token) headers.Authorization = "Bearer " + c.token;
  return fetch(url, { ...init, headers });
}

async function hfJSON(c, url, body, headers, auth = true) {
  const r = await hfFetch(
    c,
    url,
    {
      method: "POST",
      headers: { "Content-Type": LFS, Accept: LFS, ...headers },
      body: JSON.stringify(body),
    },
    auth
  );
  if (!r.ok) throw new Error(`HF ${r.status} ${(await r.text()).slice(0, 300)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

async function lfsBatch(c, oid, size) {
  const out = await hfJSON(c, `${c.ep}/datasets/${c.repo}.git/info/lfs/objects/batch`, {
    operation: "upload",
    transfers: ["basic", "multipart"],
    objects: [{ oid, size }],
    hash_algo: "sha256",
    ref: { name: "main" },
  });
  const o = out && out.objects && out.objects[0];
  if (!o) throw new Error("HF LFS: খালি রেসপন্স");
  if (o.error) throw new Error(`HF LFS: ${o.error.code} ${o.error.message}`);
  return o;
}

function planFrom(o, size) {
  const up = o.actions && o.actions.upload;
  if (!up) return { plan: { mode: "exists" }, multi: false, completeHref: null };
  const h = up.header || {};
  if (h.chunk_size !== undefined) {
    const chunk = parseInt(h.chunk_size);
    if (!(chunk > 0)) throw new Error("HF LFS: chunk_size ভুল");
    const urls = Object.keys(h)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => a - b)
      .map((k) => String(h[k]));
    const need = Math.ceil(size / chunk);
    if (urls.length < need) throw new Error("HF LFS: পার্টের সংখ্যা অপর্যাপ্ত");
    return { plan: { mode: "multi", chunk, urls: urls.slice(0, need) }, multi: true, completeHref: up.href };
  }
  const headers = {};
  for (const [k, v] of Object.entries(h)) headers[k] = String(v);
  return { plan: { mode: "single", url: up.href, headers }, multi: false, completeHref: null };
}

async function lfsFinish(c, s, etags) {
  if (s.multi) {
    const parts = etags.map((etag, i) => ({ partNumber: i + 1, etag }));
    await hfJSON(c, s.completeHref, { oid: s.oid, parts }, {}, false);
  }
  if (s.verify) await hfJSON(c, s.verify.href, { oid: s.oid, size: s.size }, s.verify.header || {}, false);
}

async function commitOps(c, msg, ...ops) {
  const body =
    [{ key: "header", value: { summary: msg, description: "" } }, ...ops]
      .map((o) => JSON.stringify(o))
      .join("\n") + "\n";
  let last;
  for (let i = 0; i < 6; i++) {
    const r = await hfFetch(c, `${c.ep}/api/datasets/${c.repo}/commit/main`, {
      method: "POST",
      headers: { "Content-Type": "application/x-ndjson" },
      body,
    });
    if (r.ok) {
      await r.arrayBuffer();
      return;
    }
    last = `HF commit ${r.status} ${(await r.text()).slice(0, 200)}`;
    if (![409, 412, 429, 500, 502, 503].includes(r.status)) break;
    await new Promise((res) => setTimeout(res, 400 * 2 ** i + Math.random() * 300));
  }
  throw new Error(last);
}

const commitLFS = (c, path, oid, size) =>
  commitOps(c, "add " + path, { key: "lfsFile", value: { path, algo: "sha256", oid, size } });

const deleteFile = (c, path) =>
  commitOps(c, "remove " + path, { key: "deletedFile", value: { path } });

async function readUpTo(resp, n) {
  const reader = resp.body.getReader();
  const chunks = [];
  let got = 0;
  while (got < n) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
  }
  reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(got, n));
  let o = 0;
  for (const ch of chunks) {
    const part = ch.subarray(0, out.length - o);
    out.set(part, o);
    o += part.length;
    if (o >= out.length) break;
  }
  return out;
}

async function peek(c, path) {
  const url = `${c.ep}/datasets/${c.repo}/resolve/main/${path}`;
  const get = async (rng) => {
    const r = await hfFetch(c, url, { headers: { Range: rng } });
    if (r.status !== 200 && r.status !== 206) throw new Error(`HF peek ${r.status}`);
    return { r, b: await readUpTo(r, 1024) };
  };
  const { r, b: head } = await get("bytes=0-1023");
  let total = 0;
  const cr = r.headers.get("Content-Range");
  if (r.status === 206 && cr && cr.includes("/")) total = parseInt(cr.split("/").pop());
  else total = parseInt(r.headers.get("Content-Length") || "0");
  if (!(total > 0)) throw new Error("সাইজ জানা যায়নি");
  if (total <= 1024) return { head, tail: head, total };
  const t = await get("bytes=-1024");
  return { head, tail: t.r.status === 206 ? t.b : null, total };
}

// ───────── Validation Helpers ─────────
const has = (buf, str) => {
  const n = enc.encode(str);
  outer: for (let i = 0; i + n.length <= buf.length; i++) {
    for (let j = 0; j < n.length; j++) if (buf[i + j] !== n[j]) continue outer;
    return true;
  }
  return false;
};

function validatePDF(head, tail, strictEOF) {
  if (!has(head.subarray(0, 1024), "%PDF-")) return "এটি PDF ফাইল নয়";
  if (strictEOF && tail && !has(tail, "%%EOF")) return "PDF অসম্পূর্ণ বা নষ্ট (শেষ অংশ পাওয়া যায়নি)";
  return null;
}

const validName = (n) =>
  typeof n === "string" && n.length > 4 && n.length <= 255 && n.toLowerCase().endsWith(".pdf");
const clip = (s, n) => Array.from(String(s ?? "").trim()).slice(0, n).join("");
const randId = () => b64u(crypto.getRandomValues(new Uint8Array(12))).replace(/[-_]/g, "x");

async function readJSON(req) {
  const t = await req.text();
  if (t.length > 65536) throw new HttpError(413, "অনুরোধ বড়");
  let v;
  try {
    v = JSON.parse(t);
  } catch {
    throw new HttpError(400, "অনুরোধ ভুল");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "অনুরোধ ভুল");
  return v;
}

// ───────── Route: /upload/init ─────────
async function uploadInit(req, env, c) {
  const uid = await authUser(req, env, c);
  const b = await readJSON(req);
  const size = b.size;
  if (!validName(b.name)) throw new HttpError(400, "শুধু .pdf ফাইল গ্রহণযোগ্য");
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, "ফাইল খালি বা সাইজ ভুল");
  if (size > c.maxBytes) throw new HttpError(413, `ফাইল সর্বোচ্চ ${Math.floor(c.maxBytes / 1048576)} MB পর্যন্ত`);
  const oid = String(b.sha256 || "").toLowerCase();
  if (!HEX64.test(oid)) throw new HttpError(400, "sha256 ভুল");
  if (b.head) {
    let hb;
    try {
      hb = Uint8Array.from(atob(b.head), (ch) => ch.charCodeAt(0));
    } catch {
      hb = new Uint8Array();
    }
    if (validatePDF(hb, null, false)) throw new HttpError(415, "এটি PDF ফাইল নয়");
  }
  if (b.rights_confirmed !== true) throw new HttpError(400, "আপলোডের অধিকার/কপিরাইট নিশ্চিত করতে হবে");
  if (await findBySha(env, oid)) throw new HttpError(409, "এই বইটি আগে থেকেই আছে");

  let cid = null, cname = null;
  if (b.category_id !== undefined && b.category_id !== null) {
    if (!Number.isInteger(b.category_id) || b.category_id <= 0) throw new HttpError(400, "category_id ভুল");
    const [cat] = await sbGet(env, `categories?id=eq.${b.category_id}&is_active=eq.true&select=id,name&limit=1`);
    if (!cat) throw new HttpError(400, "ক্যাটাগরি পাওয়া যায়নি");
    cid = cat.id;
    cname = cat.name;
  }

  let tids = [];
  if (b.tag_ids !== undefined && b.tag_ids !== null) {
    if (!Array.isArray(b.tag_ids) || b.tag_ids.length > 5 || !b.tag_ids.every((n) => Number.isInteger(n) && n > 0)) {
      throw new HttpError(400, "tag_ids ভুল (সর্বোচ্চ ৫টি)");
    }
    tids = [...new Set(b.tag_ids)];
    if (tids.length) {
      const found = await sbGet(env, `tags?id=in.(${tids.join(",")})&select=id`);
      if (found.length !== tids.length) throw new HttpError(400, "কোনো ট্যাগ পাওয়া যায়নি");
    }
  }

  if (uid !== "anon") {
    const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`);
    if (me && me.banned) throw new HttpError(403, "আপনার অ্যাকাউন্ট নিষিদ্ধ");
    if (!me || !["admin", "moderator"].includes(me.role)) {
      const maxPending = parseInt(env.MAX_PENDING) || 10;
      const pend = await sbGet(env, `books?uploader_id=eq.${uid}&status=eq.pending&select=id&limit=${maxPending}`);
      if (pend.length >= maxPending) throw new HttpError(429, `অনুমোদনের অপেক্ষায় ${maxPending}টি বই আছে; অনুমোদন হলে আবার আপলোড করুন`);
    }
  }

  const o = await lfsBatch(c, oid, size);
  const { plan, multi, completeHref } = planFrom(o, size);
  const id = randId();
  const session = {
    uid,
    oid,
    size,
    multi,
    completeHref,
    parts: plan.urls ? plan.urls.length : 0,
    verify: o.actions && o.actions.verify ? { href: o.actions.verify.href, header: o.actions.verify.header || {} } : null,
    cid,
    cname,
    tids,
    path: `pdf/${id}.pdf`,
    name: clip(b.name, 255),
    meta: {
      title: clip(b.title, 200),
      author: clip(b.author, 100),
      category: clip(b.category, 50),
      description: clip(b.description, 1000),
      cover_url: typeof b.cover_url === "string" && (b.cover_url.startsWith("http://") || b.cover_url.startsWith("https://") || b.cover_url.startsWith("data:image/")) ? b.cover_url : null,
    },
    exp: Math.floor(Date.now() / 1000) + c.sessionSec,
  };
  return J(200, { token: await sign(env, session), plan });
}

// ───────── Route: /upload/complete ─────────
async function uploadComplete(req, env, c) {
  const uid = await authUser(req, env, c);
  const b = await readJSON(req);
  const s = await unsign(env, b.token);
  if (s.uid !== uid) throw new HttpError(403, "এই সেশন আপনার নয়");
  const etags = Array.isArray(b.etags) ? b.etags.map(String) : [];
  if (s.multi && etags.length !== s.parts) throw new HttpError(400, "পার্টের ETag সংখ্যা মেলেনি");

  await lfsFinish(c, s, etags);
  await commitLFS(c, s.path, s.oid, s.size);
  const { head, tail, total } = await peek(c, s.path);
  let bad = null;
  if (total !== s.size) bad = "সাইজ মেলেনি, আপলোড অসম্পূর্ণ";
  else bad = validatePDF(head, tail, c.strictEOF);
  if (bad) {
    try {
      await deleteFile(c, s.path);
    } catch (e) {
      console.log("খারাপ ফাইল মোছা যায়নি", s.path, String(e));
    }
    throw new HttpError(422, bad);
  }
  let book;
  try {
    book = await insertBook(env, c, s, total);
  } catch (e) {
    try {
      await deleteFile(c, s.path);
    } catch (e2) {
      console.log("রোলব্যাকে ফাইল মোছা যায়নি", s.path, String(e2));
    }
    throw e;
  }
  return J(200, {
    ok: true,
    book_id: book.id,
    status: book.status,
    repo: c.repo,
    path: s.path,
    size: total,
    sha256: s.oid,
    name: s.name,
    meta: s.meta,
    url: book.file_url,
  });
}

// ───────── Route: /file/:book_id (Private Dataset Stream / Download) ─────────
async function streamBookFile(req, env, c, bookId, isDownload) {
  if (!UUID.test(bookId)) throw new HttpError(400, "বইয়ের আইডি সঠিক নয়");

  // Fetch book record from Supabase via service_role key
  const [book] = await sbGet(
    env,
    `books?id=eq.${bookId}&select=id,title,status,hf_repo,hf_path,file_url,size_bytes,uploader_id&limit=1`
  );
  if (!book) throw new HttpError(404, "বইটি খুঁজে পাওয়া যায়নি");

  // Access check: If not approved, only uploader or staff can access
  if (book.status !== "approved") {
    let authorized = false;
    const authHeader = req.headers.get("Authorization") || "";
    if (authHeader.startsWith("Bearer ")) {
      try {
        const uid = await authUser(req, env, c);
        if (uid === book.uploader_id) {
          authorized = true;
        } else {
          const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=role&limit=1`);
          if (me && ["admin", "moderator"].includes(me.role)) {
            authorized = true;
          }
        }
      } catch {}
    }
    if (!authorized) {
      throw new HttpError(403, "বইটি এখনও অনুমোদনের অপেক্ষায় আছে");
    }
  }

  // Resolve private Hugging Face dataset download URL
  const repo = book.hf_repo || c.repo;
  const path = book.hf_path || (book.file_url ? book.file_url.split("/resolve/main/").pop() : null);
  if (!path) throw new HttpError(404, "ফাইল পাথ পাওয়া যায়নি");

  const hfUrl = `${c.ep}/datasets/${repo}/resolve/main/${path}`;

  // Forward Range headers for PDF seeking/streaming
  const reqHeaders = {};
  const range = req.headers.get("Range");
  if (range) reqHeaders["Range"] = range;

  // Crucial: Server-side Hugging Face token authentication for PRIVATE dataset access
  const hfRes = await hfFetch(c, hfUrl, { headers: reqHeaders });
  if (!hfRes.ok && hfRes.status !== 206) {
    throw new HttpError(hfRes.status, "হাগিং ফেস প্রাইভেট স্টোরেজ থেকে ফাইল লোড করা যায়নি");
  }

  // Prepare response headers
  const resHeaders = new Headers();
  resHeaders.set("Content-Type", "application/pdf");
  resHeaders.set("Accept-Ranges", "bytes");

  const contentLength = hfRes.headers.get("Content-Length");
  if (contentLength) resHeaders.set("Content-Length", contentLength);

  const contentRange = hfRes.headers.get("Content-Range");
  if (contentRange) resHeaders.set("Content-Range", contentRange);

  const etag = hfRes.headers.get("ETag");
  if (etag) resHeaders.set("ETag", etag);

  // Set attachment disposition if ?dl=1 requested
  if (isDownload) {
    const encodedTitle = encodeURIComponent(book.title || "book");
    resHeaders.set(
      "Content-Disposition",
      `attachment; filename="${encodedTitle}.pdf"; filename*=UTF-8''${encodedTitle}.pdf`
    );
  } else {
    resHeaders.set("Content-Disposition", "inline");
  }

  return new Response(hfRes.body, {
    status: hfRes.status,
    headers: resHeaders,
  });
}

// ───────── Route: /book/event (Analytics & Reading Progress) ─────────
async function bookEvent(req, env, c) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const b = await readJSON(req);
  if (!UUID.test(String(b.book_id || ""))) throw new HttpError(400, "book_id ভুল");
  if (!["view", "download", "read"].includes(b.action)) throw new HttpError(400, "action ভুল");
  const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=banned&limit=1`);
  if (!me || me.banned) throw new HttpError(403, "অনুমতি নেই");
  const [bk] = await sbGet(env, `books?id=eq.${b.book_id}&status=eq.approved&select=id&limit=1`);
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  let page = null;
  if (b.action === "read") {
    page = b.last_page;
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new HttpError(400, "last_page ভুল");
  }
  let count = false;
  if (b.action !== "read") {
    const since = encodeURIComponent(new Date(Date.now() - 3600 * 1000).toISOString());
    const dup = await sbGet(
      env,
      `history?user_id=eq.${uid}&book_id=eq.${b.book_id}&action=eq.${b.action}&created_at=gt.${since}&select=id&limit=1`
    );
    count = dup.length === 0;
  }
  const r = await sb(env, "history", {
    method: "POST",
    body: JSON.stringify({ user_id: uid, book_id: b.book_id, action: b.action, last_page: page }),
  });
  if (!r.ok) throw new Error(`Supabase history ${r.status} ${(await r.text()).slice(0, 200)}`);
  if (count) {
    const col = b.action === "view" ? "view_count" : "download_count";
    const rr = await sb(env, "rpc/inc_book_counter", {
      method: "POST",
      body: JSON.stringify({ bid: b.book_id, col }),
    });
    if (!rr.ok) console.log("কাউন্টার বাড়েনি", await rr.text());
  }
  return J(200, { ok: true });
}

// ───────── Route: /admin/approve & /admin/reject ─────────
async function moderate(req, env, c, action) {
  const uid = await authUser(req, env, c);
  if (uid === "anon") throw new HttpError(401, "লগইন করুন");
  const [me] = await sbGet(env, `profiles?id=eq.${uid}&select=role,banned&limit=1`);
  if (!me || me.banned || !["admin", "moderator"].includes(me.role)) throw new HttpError(403, "অনুমতি নেই");
  const b = await readJSON(req);
  if (!UUID.test(String(b.book_id || ""))) throw new HttpError(400, "book_id ভুল");
  const [bk] = await sbGet(env, `books?id=eq.${b.book_id}&select=id,status&limit=1`);
  if (!bk) throw new HttpError(404, "বই পাওয়া যায়নি");
  const now = new Date().toISOString();
  let patch;
  if (action === "approve") {
    patch = { status: "approved", reject_reason: null, approved_at: now, moderated_by: uid, moderated_at: now };
  } else {
    const reason = clip(b.reason, 500);
    if (!reason) throw new HttpError(400, "প্রত্যাখ্যানের কারণ লিখুন");
    patch = { status: "rejected", reject_reason: reason, moderated_by: uid, moderated_at: now };
  }
  const r = await sb(env, `books?id=eq.${b.book_id}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(patch),
  });
  if (!r.ok) throw new Error(`Supabase update ${r.status} ${(await r.text()).slice(0, 300)}`);
  const [out] = await r.json();
  return J(200, { ok: true, book_id: out.id, status: out.status });
}

// ───────── Cloudflare Worker Main Fetch Router ─────────
export default {
  async fetch(req, env0) {
    const env = { ...DEFAULTS, ...env0 };
    const c = conf(env);
    const origin = req.headers.get("Origin");
    const okOrigin = origin && (c.origins.includes("*") || c.origins.includes(origin));
    const cors = okOrigin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
    const url = new URL(req.url);

    // Handle CORS Preflight
    if (req.method === "OPTIONS" && req.headers.get("Access-Control-Request-Method")) {
      if (!okOrigin) return new Response("Disallowed CORS origin", { status: 400 });
      return new Response(null, {
        status: 204,
        headers: {
          ...cors,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, Range",
          "Access-Control-Expose-Headers": "Content-Range, Content-Length, Content-Disposition, ETag, Accept-Ranges",
          "Access-Control-Max-Age": "3600",
        },
      });
    }

    try {
      const missing = [
        !c.repo && "HF_REPO",
        !c.token && "HF_TOKEN",
        !env.SIGN_KEY && "SIGN_KEY",
        !env.SUPABASE_URL && "SUPABASE_URL",
        !env.SUPABASE_SERVICE_KEY && "SUPABASE_SERVICE_KEY",
      ].filter(Boolean);
      if (missing.length) throw new HttpError(500, "সার্ভার কনফিগ অসম্পূর্ণ, নেই: " + missing.join(", "));

      // Health Check
      if (req.method === "GET" && url.pathname === "/health") {
        return J(200, { ok: true, version: "PDFGate v4.1", timestamp: new Date().toISOString() }, cors);
      }

      // Stream / Download Book File (GET /file/:book_id)
      const fileMatch = url.pathname.match(/^\/file\/([0-9a-f-]{36})$/i);
      if (req.method === "GET" && fileMatch) {
        const bookId = fileMatch[1];
        const isDownload = url.searchParams.get("dl") === "1" || url.searchParams.get("download") === "1";
        const res = await streamBookFile(req, env, c, bookId, isDownload);
        Object.entries(cors).forEach(([k, v]) => res.headers.set(k, v));
        return res;
      }

      // Upload Init
      if (req.method === "POST" && url.pathname === "/upload/init") {
        const r = await uploadInit(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Upload Complete
      if (req.method === "POST" && url.pathname === "/upload/complete") {
        const r = await uploadComplete(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Admin Approvals
      if (req.method === "POST" && (url.pathname === "/admin/approve" || url.pathname === "/admin/reject")) {
        const r = await moderate(req, env, c, url.pathname.endsWith("approve") ? "approve" : "reject");
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      // Book Interaction Events
      if (req.method === "POST" && url.pathname === "/book/event") {
        const r = await bookEvent(req, env, c);
        Object.entries(cors).forEach(([k, v]) => r.headers.set(k, v));
        return r;
      }

      return J(404, { detail: "Not Found" }, cors);
    } catch (e) {
      if (e instanceof HttpError) return J(e.code, { detail: e.detail }, cors);
      console.log("এরর:", String(e));
      return J(502, { detail: "স্টোরেজে সমস্যা হয়েছে, কিছুক্ষণ পরে আবার চেষ্টা করুন" }, cors);
    }
  },
};
