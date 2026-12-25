// Worker 自動測試：用假的 GitHub、Notion、Google 和 KV，在 Node.js 裡直接呼叫 Worker。
// 執行：npm test（需要 Node.js 22 以上，不需要網路，也不會碰到真的帳號）
import assert from 'node:assert/strict';

/* ---------- Workers 才有的東西 ---------- */
globalThis.FixedLengthStream = class extends TransformStream { constructor() { super(); } };
const cacheStore = new Map();
globalThis.caches = { default: { async match(k) { const r = cacheStore.get(k.url); return r ? r.clone() : undefined; }, async put(k, r) { cacheStore.set(k.url, r); } } };

/* ---------- 假的 Google：自己產生金鑰簽 ID token ---------- */
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const pubJwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64u = buf => Buffer.from(buf).toString('base64url');
async function idToken(claims = {}, { kid = 'k1', tamper = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const p = b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '1001', email: 'owner@gmail.com', email_verified: true, iat: now, exp: now + 3600, ...claims }));
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(h + '.' + p)));
  if (tamper) sig[0] ^= 1;
  return `${h}.${p}.${b64u(sig)}`;
}

/* ---------- 假的 GitHub repo ---------- */
let gid = 0; const sha = () => 'sha' + (++gid).toString(16).padStart(6, '0');
const gh = { files: new Map(), head: null, commits: new Map(), blobs: new Map(), log: [] };
function ghCommit(message) { const c = sha(); gh.commits.set(c, { message, files: new Map(gh.files) }); gh.head = c; gh.log.push(message); return c; }
gh.files.set('content.json', { sha: sha(), text: JSON.stringify({ texts: { items: {}, fire: 46 }, exhibits: { items: {} }, tv: { src: 'media/tv-adventure.mp4', name: 'adventure.mp4' }, music: { tracks: [], links: [] }, savedAt: 1 }) });
gh.files.set('media/tv-adventure.mp4', { sha: sha(), text: 'VIDEO', size: 5 });
gh.files.set('media/old-unused.mp4', { sha: sha(), text: 'OLD', size: 3 });
ghCommit('init');

async function githubFetch(url, init) {
  const u = new URL(url), p = u.pathname.replace(/^\/repos\/me\/innerroom/, ''), m = init.method || 'GET';
  assert.equal(init.headers.Authorization, 'Bearer gh-token');
  const J = (s, o) => new Response(JSON.stringify(o), { status: s });
  if (p === '/contents/content.json' && m === 'GET') { const f = gh.files.get('content.json'); return J(200, { sha: f.sha, content: Buffer.from(f.text).toString('base64') }); }
  if (p === '/contents/content.json' && m === 'PUT') {
    const b = JSON.parse(init.body);
    if (b.sha !== gh.files.get('content.json').sha) return J(409, { message: 'does not match' });
    gh.files.set('content.json', { sha: sha(), text: Buffer.from(b.content, 'base64').toString() });
    const c = ghCommit(b.message);
    return J(200, { content: { sha: gh.files.get('content.json').sha }, commit: { html_url: 'https://github.com/me/innerroom/commit/' + c } });
  }
  if (p.startsWith('/git/trees/main') && m === 'GET') return J(200, { tree: [...gh.files].map(([path, f]) => ({ path, type: 'blob', size: f.size || f.text.length })) });
  if (p === '/git/blobs' && m === 'POST') {
    const text = await new Response(init.body).text();   // 串流進來的內容
    const b = JSON.parse(text); assert.equal(b.encoding, 'base64');
    const s = sha(); gh.blobs.set(s, Buffer.from(b.content, 'base64')); return J(201, { sha: s });
  }
  if (p === '/git/ref/heads/main') return J(200, { object: { sha: gh.head } });
  if (p.startsWith('/git/commits/') && m === 'GET') return J(200, { tree: { sha: 'tree-' + p.split('/').pop() } });
  if (p === '/git/trees' && m === 'POST') {
    const b = JSON.parse(init.body); const files = new Map(gh.files);
    for (const e of b.tree) {
      if (e.sha === null) { if (!files.has(e.path)) return J(422, { message: 'path not found' }); files.delete(e.path); }
      else { const buf = gh.blobs.get(e.sha); files.set(e.path, { sha: e.sha, text: buf.toString('latin1'), size: buf.length, bytes: buf }); }
    }
    const t = sha(); gh.pendingTree = { t, files }; return J(201, { sha: t });
  }
  if (p === '/git/commits' && m === 'POST') { const b = JSON.parse(init.body); const c = sha(); gh.pendingCommit = { c, message: b.message, files: gh.pendingTree.files }; return J(201, { sha: c, html_url: 'https://github.com/me/innerroom/commit/' + c }); }
  if (p === '/git/refs/heads/main' && m === 'PATCH') { gh.files = gh.pendingCommit.files; gh.head = gh.pendingCommit.c; gh.log.push(gh.pendingCommit.message); return J(200, {}); }
  return J(404, { message: 'not mocked ' + m + ' ' + p });
}

/* ---------- 假的 Notion ---------- */
const notion = { pages: new Map(), n: 0 };
async function notionFetch(url, init) {
  const u = new URL(url), p = u.pathname.replace('/v1', ''), m = init.method || 'GET';
  assert.equal(init.headers['Notion-Version'], '2025-09-03');
  const J = (s, o) => new Response(JSON.stringify(o), { status: s });
  if (p === '/databases/db123') return J(200, { data_sources: [{ id: 'ds-1', name: '留言' }] });
  // 夢境紀錄、心情筆記
  if (p === '/databases/dreamdb') return J(200, { data_sources: [{ id: 'ds-dream' }] });
  if (p === '/databases/mooddb') return J(200, { data_sources: [{ id: 'ds-mood' }] });
  if (p === '/databases/photodb') return J(200, { data_sources: [{ id: 'ds-photo' }] });
  if (p === '/data_sources/ds-photo/query') { const b = JSON.parse(init.body); assert.equal(b.filter.property, '公開'); return J(200, { results: photoPages.filter(x => x.properties['公開'].checkbox), has_more: false }); }
  { const pp = /^\/pages\/([0-9a-f]{32})$/.exec(p); if (pp) { const pg = photoPages.find(x => x.id === pp[1]); if (pg) return J(200, pg); } }
  { const q = /^\/data_sources\/(ds-dream|ds-mood)\/query$/.exec(p);
    if (q) { journalQueries++; return J(200, { results: journal[q[1]], has_more: false }); } }
  { const c = /^\/blocks\/([^/]+)\/children$/.exec(p); if (c) { journalBlockReads++; return J(200, { results: journalBlocks[c[1]] || [], has_more: false }); } }
  { const jp = /^\/pages\/(d1|g1)$/.exec(p); if (jp) return J(200, jp[1] === 'd1' ? journal['ds-dream'][0] : { id: 'g1', parent: { type: 'data_source_id', data_source_id: 'ds-1' }, properties: {} }); }
  { const b = /^\/blocks\/([^/]+)$/.exec(p); if (b) { const blk = journalImageBlocks[b[1]]; return blk ? J(200, blk) : J(404, { code: 'object_not_found' }); } }
  if (p === '/data_sources/ds-1/query' && m === 'POST') {
    const b = JSON.parse(init.body);
    let list = [...notion.pages.values()].filter(x => !x.in_trash);
    const fs = b.filter ? (b.filter.and || [b.filter]) : [];
    for (const f of fs) {
      if (f.checkbox) list = list.filter(x => !!(x.properties[f.property] || {}).checkbox === f.checkbox.equals);
      if (f.rich_text) list = list.filter(x => ((x.properties['留言者 Google ID'].rich_text[0] || {}).text || {}).content === f.rich_text.equals);
    }
    list.sort((a, z) => z.properties['時間'].date.start.localeCompare(a.properties['時間'].date.start));
    return J(200, { results: list.slice(0, b.page_size), has_more: false });
  }
  if (p === '/pages' && m === 'POST') {
    const b = JSON.parse(init.body); assert.equal(b.parent.data_source_id, 'ds-1');
    const id = `0000000${++notion.n}-0000-0000-0000-000000000000`.slice(-36);
    const page = { id, created_time: new Date().toISOString(), properties: JSON.parse(JSON.stringify(b.properties)) };
    for (const [k, v] of Object.entries(page.properties)) { (v.title || v.rich_text || []).forEach(t => t.plain_text = t.text.content); }
    notion.pages.set(id, page); return J(200, page);
  }
  const pm = /^\/pages\/(.+)$/.exec(p);
  if (pm && m === 'GET') { const page = notion.pages.get(pm[1]); return page ? J(200, page) : J(404, { code: 'object_not_found' }); }
  if (pm && m === 'PATCH') {
    const page = notion.pages.get(pm[1]); if (!page) return J(404, { code: 'object_not_found' });
    const b = JSON.parse(init.body); if (b.in_trash) page.in_trash = true;
    if (b.properties) { for (const v of Object.values(b.properties)) (v.title || v.rich_text || []).forEach(t => t.plain_text = t.text.content); Object.assign(page.properties, b.properties); }
    return J(200, page);
  }
  return J(404, { message: 'not mocked ' + p });
}

let weatherCalls = 0, weatherDown = false;
globalThis.fetch = async (url, init = {}) => {
  const s = String(url);
  if (s.startsWith('https://www.googleapis.com/oauth2/v3/certs')) return new Response(JSON.stringify({ keys: [pubJwk] }), { headers: { 'cache-control': 'public, max-age=20000' } });
  if (s.startsWith('https://api.github.com/')) return githubFetch(s, init);
  if (s.startsWith('https://api.notion.com/')) return notionFetch(s, init);
  if (s === 'https://files.notion.test/v.mp4') return new Response('VIDEODATA12', { headers: { 'Content-Type': 'video/mp4' } });
  if (s.startsWith('https://files.notion.test/')) return new Response('PNGDATA', { headers: { 'Content-Type': 'image/png' } });
  if (s.startsWith('https://api.open-meteo.com/')) { weatherCalls++; if (weatherDown) return new Response('down', { status: 503 });
    assert.ok(s.includes('latitude=25.04') && s.includes('longitude=121.53'));
    return new Response(JSON.stringify({ current: { time: '2026-12-25T14:45', cloud_cover: 100, precipitation: 0.05, weather_code: 51, visibility: 6020, relative_humidity_2m: 83 },
      minutely_15: { time: ['2026-12-25T14:15', '2026-12-25T14:30', '2026-12-25T14:45', '2026-12-25T15:00'], precipitation: [0.4, 0.1, 0.05, 0.2] } })); }
  throw new Error('unexpected fetch ' + s);
};

/* ---------- 假的夢境紀錄與心情筆記 ---------- */
let journalQueries = 0, journalBlockReads = 0;
const rt = t => [{ plain_text: t }];
const jpage = (id, title, date, extra = {}, parent = 'ds-dream') => ({ id, created_time: '2026-11-01T00:00:00.000Z', last_edited_time: '2026-11-02T00:00:00.000Z', parent: { type: 'data_source_id', data_source_id: parent },
  properties: { '標題': { title: rt(title) }, '日期': { date: date ? { start: date } : null }, ...extra } });
const journal = {
  'ds-dream': [jpage('d1', '會飛的鯨魚', '2026-11-01', { '夢的色調': { select: { name: '奇幻' } } }), jpage('d2', '', null, {}), jpage('d3', '沒寫日期的夢', null, {})],
  'ds-mood': [jpage('m1', '今天', '2026-11-03', {}, 'ds-mood')],
};
const journalBlocks = {
  d1: [{ id: 'b0', type: 'paragraph', paragraph: { rich_text: [] } }, { id: 'b1', type: 'paragraph', paragraph: { rich_text: rt('我在海上飛。') } },
       { id: '11111111111111111111111111111111', type: 'image', image: { type: 'file', file: { url: 'https://files.notion.test/a.png' }, caption: rt('鯨魚') } }, { id: 'b3', type: 'heading_2', heading_2: { rich_text: rt('醒來') } }],
  m1: [{ id: 'm1b', type: 'quote', quote: { rich_text: rt('慢慢來。') } }],
};
const journalImageBlocks = {
  '11111111111111111111111111111111': { id: '1111', type: 'image', last_edited_time: '2026-11-03T00:00:00.000Z', parent: { type: 'page_id', page_id: 'd1' }, image: { type: 'file', file: { url: 'https://files.notion.test/a.png' } } },
  '22222222222222222222222222222222': { id: '2222', type: 'image', parent: { type: 'page_id', page_id: 'g1' }, image: { type: 'file', file: { url: 'https://files.notion.test/b.png' } } },
};

const ppage = (id, title, cap, pub, url, name) => ({ id, created_time: '2026-11-05T00:00:00.000Z', last_edited_time: '2026-11-06T00:00:00.000Z', parent: { type: 'data_source_id', data_source_id: 'ds-photo' },
  properties: { '標題': { title: rt(title) }, '說明': { rich_text: rt(cap) }, '公開': { checkbox: pub }, '照片': { files: url ? [{ type: 'file', name: name || 'a.png', file: { url } }] : [] } } });
const photoPages = [ppage('33333333333333333333333333333333', '海邊', '傍晚的光', true, 'https://files.notion.test/a.png'),
  ppage('44444444444444444444444444444444', '私人', '', false, 'https://files.notion.test/b.png'),
  ppage('55555555555555555555555555555555', '還沒放照片', '', true, null),
  ppage('66666666666666666666666666666666', '浪', '', true, 'https://files.notion.test/v.mp4', 'wave.mp4')];

/* ---------- 假的 KV ---------- */
const kvStore = new Map(), kvMeta = new Map(); let kvWrites = 0;
const KV = {
  async get(k, type) { const v = kvStore.get(k); return v === undefined ? null : type === 'json' ? JSON.parse(v) : v; },
  async put(k, v, o) { kvWrites++; kvStore.set(k, v); if (o && o.metadata) kvMeta.set(k, o.metadata); else kvMeta.delete(k); },
  async getWithMetadata(k, type) { const v = kvStore.get(k); return { value: v === undefined ? null : v, metadata: kvMeta.get(k) || null }; },
  async list({ prefix = '' } = {}) { return { keys: [...kvStore.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name, metadata: kvMeta.get(name) })), list_complete: true }; },
  async delete(k) { kvStore.delete(k); },
};

const env = {
  GITHUB_REPO: 'me/innerroom', GITHUB_BRANCH: 'main', GITHUB_TOKEN: 'gh-token', GOOGLE_CLIENT_ID: CLIENT_ID,
  OWNER_EMAILS: 'Owner@gmail.com', NOTION_TOKEN: 'nt', NOTION_DATABASE_ID: 'db123', NOTION_VERSION: '2025-09-03',
  NOTION_DREAM_DB: 'dreamdb', NOTION_MOOD_DB: 'mooddb', NOTION_PHOTO_DB: 'photodb',
  HASH_SECRET: 'x'.repeat(40), ALLOWED_ORIGINS: 'https://me.github.io,http://localhost:8000', KV,
};
const { default: worker } = await import('../src/index.js');
const ORIGIN = 'https://me.github.io';
async function call(method, path, { token, body, raw, headers = {}, origin = ORIGIN, ip = '1.2.3.4' } = {}) {
  const h = { ...headers, 'CF-Connecting-IP': ip };
  if (origin) h.Origin = origin;
  if (token) h.Authorization = 'Bearer ' + token;
  let b;
  if (body !== undefined) { b = JSON.stringify(body); h['Content-Type'] = 'application/json'; h['Content-Length'] = String(Buffer.byteLength(b)); }
  if (raw !== undefined) b = raw;
  const waits = [];
  const res = await worker.fetch(new Request('https://api.example' + path, { method, headers: h, body: b, duplex: 'half' }), env, { waitUntil: p => waits.push(p) });
  await Promise.all(waits);
  let data = null; try { data = await res.json(); } catch {}
  return { status: res.status, data, headers: res.headers };
}

/* ---------- 測試 ---------- */
let passed = 0; const results = [];
async function test(name, fn) { try { await fn(); passed++; results.push('✓ ' + name); } catch (e) { results.push('✗ ' + name + '\n    ' + (e && e.stack || e)); } }

const owner = await idToken();
const visitor = await idToken({ sub: '2002', email: 'visitor@gmail.com' });

await test('health：不需要 Origin，只回報有沒有設定', async () => {
  const r = await call('GET', '/api/health', { origin: null });
  assert.equal(r.status, 200); assert.equal(r.data.configured.GITHUB_TOKEN, true);
  assert.ok(!JSON.stringify(r.data).includes('gh-token'));
});
await test('CORS：不允許的網域被擋，允許的網域有正確標頭', async () => {
  assert.equal((await call('GET', '/api/comments', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('GET', '/api/comments', { origin: null })).status, 403);
  const pre = await worker.fetch(new Request('https://api.example/api/content', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), env, {});
  assert.equal(pre.status, 204); assert.equal(pre.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const bad = await worker.fetch(new Request('https://api.example/api/content', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env, {});
  assert.equal(bad.status, 403); assert.equal(bad.headers.get('Access-Control-Allow-Origin'), null);
});
await test('房主驗證：沒有 token、非房主、過期、aud 不對、簽章被改都會被擋', async () => {
  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('GET', '/api/me', { token: visitor })).status, 403);
  assert.equal((await call('GET', '/api/me', { token: await idToken({ exp: Math.floor(Date.now() / 1000) - 120 }) })).status, 401);
  assert.equal((await call('GET', '/api/me', { token: await idToken({ aud: 'other' }) })).status, 401);
  assert.equal((await call('GET', '/api/me', { token: await idToken({}, { tamper: true }) })).status, 401);
  assert.equal((await call('GET', '/api/me', { token: await idToken({ email_verified: false }) })).status, 403);
  const ok = await call('GET', '/api/me', { token: owner });
  assert.equal(ok.status, 200); assert.equal(ok.data.email, 'owner@gmail.com');
});
await test('內容：讀取、儲存並產生 commit 訊息、sha 過期時回報衝突', async () => {
  const g = await call('GET', '/api/content', { token: owner });
  assert.equal(g.status, 200); assert.equal(g.data.content.texts.fire, 46);
  const c = { ...g.data.content, texts: { items: { tv: { t: '我的電視' } }, fire: 70 } };
  const p = await call('PUT', '/api/content', { token: owner, body: { content: c, sha: g.data.sha, sections: ['物件說明', '房間設定', '<惡意>'] } });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal(gh.log.at(-1), '後台更新：物件說明、房間設定');
  assert.equal(JSON.parse(gh.files.get('content.json').text).texts.fire, 70);
  const stale = await call('PUT', '/api/content', { token: owner, body: { content: c, sha: g.data.sha, sections: ['物件說明'] } });
  assert.equal(stale.status, 409); assert.equal(stale.data.error, 'conflict');
});
await test('內容：創作分頁的作品設定會保存，未知欄位被去掉、不合理的值被拒絕', async () => {
  const g = await call('GET', '/api/content', { token: owner });
  const c = { ...g.data.content, works: { items: { goldfish: { title: '金魚酒杯', year: '2012', medium: '玻璃、樹脂', desc: '大學時期的雕塑', pod: 3, motion: false, hover: true, evil: '<x>' } } } };
  const p = await call('PUT', '/api/content', { token: owner, body: { content: c, sha: g.data.sha, sections: ['創作'] } });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal(gh.log.at(-1), '後台更新：創作');
  const w = JSON.parse(gh.files.get('content.json').text).works.items.goldfish;
  assert.deepEqual(w, { title: '金魚酒杯', year: '2012', medium: '玻璃、樹脂', desc: '大學時期的雕塑', pod: 3, motion: false, hover: true });
  { const g3 = await call('GET', '/api/content', { token: owner });   // 底座的 QR code：接受上傳的圖片路徑
    const r = await call('PUT', '/api/content', { token: owner, body: { content: { ...g3.data.content, works: { items: { omo: { qr: 'media/qr-omo-20261217.png', plate: 'OMO 年度夢友' } } } }, sha: g3.data.sha, sections: ['創作'] } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const o = JSON.parse(gh.files.get('content.json').text).works.items.omo; assert.equal(o.qr, 'media/qr-omo-20261217.png'); assert.equal(o.plate, 'OMO 年度夢友'); }
  const g2 = await call('GET', '/api/content', { token: owner });
  for (const bad of [{ pod: 1.5 }, { pod: -1 }, { motion: 'no' }, { title: 'x'.repeat(81) }, { qr: 'https://evil.example/x.png' }, { qr: 'media/../index.html' }, { qr: 'media/qr.mp4' }, { plate: 'x'.repeat(31) }]) {
    const r = await call('PUT', '/api/content', { token: owner, body: { content: { ...g2.data.content, works: { items: { goldfish: bad } } }, sha: g2.data.sha, sections: ['創作'] } });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});
await test('內容檢查：拒絕危險的網址和不合理的值', async () => {
  const { data } = await call('GET', '/api/content', { token: owner });
  const bad = [
    { ...data.content, tv: { src: 'javascript:alert(1)' } },
    { ...data.content, tv: { src: 'media/../index.html' } },
    { ...data.content, music: { tracks: [], links: [{ title: 'x', url: 'https://evil.example/' }] } },
    { ...data.content, texts: { items: {}, fire: 900 } },
    { ...data.content, texts: { items: { a: { t: 'x'.repeat(500) } }, fire: 1 } },
  ];
  for (const c of bad) { const r = await call('PUT', '/api/content', { token: owner, body: { content: c, sha: data.sha } }); assert.equal(r.status, 400, JSON.stringify(c).slice(0, 80)); }
  const okRef = { ...data.content, tv: { src: 'media/中文 檔名.mp4', name: 'x' } };
  assert.equal((await call('PUT', '/api/content', { token: owner, body: { content: okRef, sha: data.sha } })).status, 200);
  const back = await call('GET', '/api/content', { token: owner });
  await call('PUT', '/api/content', { token: owner, body: { content: { ...back.data.content, tv: { src: 'media/tv-adventure.mp4', name: 'adventure.mp4' } }, sha: back.data.sha } });
});
await test('展品：後台新增的照片／影片展品可以儲存，檔案受保護不能刪', async () => {
  const { data } = await call('GET', '/api/content', { token: owner });
  const withEx = items => ({ ...data.content, exhibits: { items } });
  const good = { custom: true, img: 'media/ex-sea-20261109-120000.jpg', video: 'media/ex-sea-20261109-120000.mp4', W: .7, H: .39, kind: '影像', title: '海', mode: 'hang', along: 0, height: 1.5, extra: 'x' };
  for (const bad of [{ ...good, img: 'javascript:1' }, { ...good, img: 'media/a.mp4' }, { ...good, video: 'media/a.jpg' }, { ...good, W: 9 }, { custom: true, title: '沒有圖' }]) {
    assert.equal((await call('PUT', '/api/content', { token: owner, body: { content: withEx({ ex1: bad }), sha: data.sha } })).status, 400, JSON.stringify(bad));
  }
  const r = await call('PUT', '/api/content', { token: owner, body: { content: withEx({ ex1: good, cougar: { title: '美洲獅', img: 'media/x.jpg' } }), sha: data.sha, sections: ['展品'] } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const back = await call('GET', '/api/content', { token: owner });
  const e = back.data.content.exhibits.items;
  assert.equal(e.ex1.img, good.img); assert.equal(e.ex1.video, good.video); assert.equal(e.ex1.W, .7); assert.equal(e.ex1.extra, undefined);
  assert.equal(e.cougar.img, undefined);   // 原本就有的展品不能被換圖
  const del = await call('DELETE', '/api/media?path=' + encodeURIComponent(good.img), { token: owner });
  assert.equal(del.status, 409); assert.equal(del.data.error, 'in_use');
  await call('PUT', '/api/content', { token: owner, body: { content: { ...back.data.content, exhibits: { items: {} } }, sha: back.data.sha } });
});
await test('夢境與心情：讀出標題、日期、色調與內文，空白頁略過，清單與內容都有快取', async () => {
  const r = await call('GET', '/api/journal/dream');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.items.length, 2);
  const d = r.data.items[0];
  assert.equal(r.data.items[1].title, '沒寫日期的夢'); assert.equal(r.data.items[1].date, '');   // 沒填日期：留白
  assert.equal(d.title, '會飛的鯨魚'); assert.equal(d.date, '2026-11-01'); assert.equal(d.tone, '奇幻');
  assert.deepEqual(d.blocks.map(b => b.t), ['p', 'img', 'h']);   // 開頭的空段落去掉
  assert.equal(d.blocks[1].cap, '鯨魚');
  const q0 = journalQueries; await call('GET', '/api/journal/dream'); assert.equal(journalQueries, q0);   // 第二次走快取
  cacheStore.clear(); const b0 = journalBlockReads; await call('GET', '/api/journal/dream'); assert.equal(journalBlockReads, b0);   // 內容沒改過：不再讀頁面
  const mood = await call('GET', '/api/journal/mood');
  assert.equal(mood.data.items[0].title, '今天'); assert.equal(mood.data.items[0].tone, undefined); assert.equal(mood.data.items[0].blocks[0].t, 'q');
  assert.equal((await call('GET', '/api/journal/dream', { origin: 'https://evil.example' })).status, 403);
  assert.notEqual((await call('GET', '/api/journal/secret')).status, 200);   // 其他名稱不會被當成公開內容
});
await test('夢境圖片：只轉送這兩個資料庫裡的圖片', async () => {
  const res = await worker.fetch(new Request('https://api.example/api/journal/img/11111111111111111111111111111111'), env, { waitUntil() {} });
  assert.equal(res.status, 200); assert.equal(res.headers.get('Content-Type'), 'image/png'); assert.equal(await res.text(), 'PNGDATA');
  const other = await worker.fetch(new Request('https://api.example/api/journal/img/22222222222222222222222222222222'), env, { waitUntil() {} });
  assert.equal(other.status, 404);
  const bad = await worker.fetch(new Request('https://api.example/api/journal/img/..%2Fpages'), env, { waitUntil() {} });
  assert.equal(bad.status, 404);
});
await test('攝影作品：只列出勾了公開、有照片的；照片只轉送公開的那幾張', async () => {
  const r = await call('GET', '/api/photos');
  assert.equal(r.status, 200);
  const { items } = r.data;
  assert.deepEqual(items.map(x => [x.title, x.cap, x.kind]), [['海邊', '傍晚的光', 'image'], ['浪', '', 'video']]);
  const img = id => worker.fetch(new Request('https://api.example/api/journal/img/' + id), env, { waitUntil() {} });
  const ok = await img('33333333333333333333333333333333'); assert.equal(ok.status, 200); assert.equal(await ok.text(), 'PNGDATA');
  assert.equal((await img('44444444444444444444444444444444')).status, 404);   // 沒公開的不給
  assert.equal((await img('55555555555555555555555555555555')).status, 404);   // 沒有照片
  assert.equal((await call('GET', '/api/photos', { origin: 'https://evil.example' })).status, 403);
});
await test('攝影作品短片：整支或分段讀取，只轉送公開的影片', async () => {
  const vid = (id, range) => worker.fetch(new Request('https://api.example/api/photos/video/' + id, { headers: range ? { Range: range } : {} }), env, { waitUntil() {} });
  const all = await vid('66666666666666666666666666666666'); assert.equal(all.status, 200); assert.equal(all.headers.get('Accept-Ranges'), 'bytes'); assert.equal(await all.text(), 'VIDEODATA12');
  const part = await vid('66666666666666666666666666666666', 'bytes=2-5'); assert.equal(part.status, 206); assert.equal(part.headers.get('Content-Range'), 'bytes 2-5/11'); assert.equal(await part.text(), 'DEOD');
  assert.equal((await vid('66666666666666666666666666666666', 'bytes=50-')).status, 416);
  assert.equal((await vid('33333333333333333333333333333333')).status, 404);   // 照片不是影片
  assert.equal((await vid('44444444444444444444444444444444')).status, 404);   // 沒公開
});
await test('夢境圖片壓縮版：房主存上來後訪客拿到小檔，換過圖就改回原始檔', async () => {
  const ID = '11111111111111111111111111111111', get = (q = '', origin) => worker.fetch(new Request('https://api.example/api/journal/img/' + ID + q, { headers: origin ? { Origin: origin } : {} }), env, { waitUntil() {} });
  const jpg = new Uint8Array([0xff, 0xd8, 1, 2, 3]);
  assert.equal((await call('PUT', '/api/admin/journal-img/' + ID, { raw: jpg, headers: { 'Content-Type': 'image/jpeg' } })).status, 401);   // 要房主
  assert.equal((await call('PUT', '/api/admin/journal-img/' + ID, { token: owner, raw: jpg, headers: { 'Content-Type': 'text/html' } })).status, 400);
  assert.equal((await call('PUT', '/api/admin/journal-img/22222222222222222222222222222222', { token: owner, raw: jpg, headers: { 'Content-Type': 'image/jpeg' } })).status, 404);   // 別的資料庫的圖
  const big = await call('PUT', '/api/admin/journal-img/' + ID, { token: owner, raw: jpg, headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(3 * 1048576) } });
  assert.equal(big.status, 413);
  const ok = await call('PUT', '/api/admin/journal-img/' + ID, { token: owner, raw: jpg, headers: { 'Content-Type': 'image/jpeg' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.v, '2026-11-03T00:00:00.000Z');
  const list = await call('GET', '/api/admin/journal-img', { token: owner });
  assert.equal(list.data.done[ID], '2026-11-03T00:00:00.000Z');
  let r = await get('?v=2026-11-03T00:00:00.000Z');
  assert.equal(r.headers.get('Content-Type'), 'image/jpeg'); assert.deepEqual(new Uint8Array(await r.arrayBuffer()), jpg);
  r = await get();   assert.equal(r.headers.get('Content-Type'), 'image/jpeg');   // 舊的清單沒有版本：也給小檔
  r = await get('?v=2026-12-01T00:00:00.000Z');   assert.equal(await r.text(), 'PNGDATA');   // 換過圖：給原始檔
  r = await get('?orig=1', ORIGIN);   assert.equal(await r.text(), 'PNGDATA'); assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);   // 後台拿原始檔
  r = await get('?orig=1', 'https://evil.example');   assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
});
await test('上傳：串流轉交給 GitHub、內容不變、檔名和大小有限制', async () => {
  const bytes = Buffer.from(Array.from({ length: 3000 }, (_, i) => i % 256));
  const raw = JSON.stringify({ encoding: 'base64', content: bytes.toString('base64') });
  const r = await call('PUT', '/api/media?path=media/music-test-20261105-120000.mp4', { token: owner, raw, headers: { 'Content-Type': 'application/json', 'Content-Length': String(raw.length) } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(gh.files.get('media/music-test-20261105-120000.mp4').bytes.equals(bytes));
  assert.equal(gh.log.at(-1), '後台上傳：media/music-test-20261105-120000.mp4');
  for (const p of ['index.html', 'media/../index.html', 'media/a.html', 'media/Upper.mp4', 'media/x/y.mp4']) {
    assert.equal((await call('PUT', '/api/media?path=' + encodeURIComponent(p), { token: owner, raw, headers: { 'Content-Type': 'application/json', 'Content-Length': String(raw.length) } })).status, 400, p);
  }
  const big = await call('PUT', '/api/media?path=media/big.mp4', { token: owner, raw: '{}', headers: { 'Content-Type': 'application/json', 'Content-Length': String(40 * 1048576) } });
  assert.equal(big.status, 413);
  const list = await call('GET', '/api/media', { token: owner });
  assert.ok(list.data.files.some(f => f.path === 'media/music-test-20261105-120000.mp4'));
  assert.ok(!list.data.files.some(f => f.path === 'content.json'));
});
await test('刪除檔案：使用中的不能刪，未使用的可以刪', async () => {
  assert.equal((await call('DELETE', '/api/media?path=media/tv-adventure.mp4', { token: owner })).status, 409);
  const r = await call('DELETE', '/api/media?path=media/old-unused.mp4', { token: owner });
  assert.equal(r.status, 200); assert.ok(!gh.files.has('media/old-unused.mp4'));
  assert.equal(gh.log.at(-1), '後台刪除：media/old-unused.mp4');
  assert.equal((await call('DELETE', '/api/media?path=media/old-unused.mp4', { token: owner })).status, 404);
});

let googleId, otherId;
const other = await idToken({ sub: '3003', email: 'other@gmail.com' });
await test('沒有登入不能留言', async () => {
  const r = await call('POST', '/api/comments', { body: { nickname: '路人', content: '你好', elapsed: 9000 }, ip: '5.5.5.5' });
  assert.equal(r.status, 401); assert.equal(r.data.error, 'login_required');
  assert.equal(notion.pages.size, 0);
});
await test('登入留言：先等房主審核（審核中、房間看不到），房主公開後才出現；只存雜湊代號、不公開 Google 名字、內容原樣存成純文字', async () => {
  const r = await call('POST', '/api/comments', { body: { nickname: ' 小樹 ', content: '<script>alert(1)</script>\n\n\n\n謝謝你的房間', credential: visitor, elapsed: 9000 }, ip: '6.6.6.6' });
  assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.public, false); assert.equal(r.data.comment.status, 'reviewing');
  const page = notion.pages.get(r.data.comment.id); googleId = page.id;
  assert.equal(page.properties['暱稱'].title[0].text.content, '小樹');
  assert.equal(page.properties['內容'].rich_text[0].text.content, '<script>alert(1)</script>\n\n謝謝你的房間');
  assert.equal(page.properties['登入方式'].select.name, 'Google 登入');
  const author = page.properties['留言者 Google ID'].rich_text[0].text.content;
  assert.match(author, /^[0-9a-f]{32}$/); assert.ok(!JSON.stringify(page).includes('visitor@gmail.com')); assert.ok(!JSON.stringify(page).includes('2002'));
  assert.deepEqual((await call('GET', '/api/comments')).data.comments, []);   // 還沒審核：房間看不到
  const mine0 = await call('POST', '/api/comments/mine', { body: { credential: visitor } });
  assert.equal(mine0.data.comments.find(c => c.id === googleId).status, 'reviewing');
  assert.equal((await call('PATCH', '/api/admin/comments/' + googleId, { token: owner, body: { public: true } })).status, 200);   // 房主公開
  const pub = await call('GET', '/api/comments');
  assert.deepEqual(pub.data.comments.map(c => c.nickname), ['小樹']);
  assert.equal(pub.data.comments[0].author, undefined);
  const o = await call('POST', '/api/comments', { body: { nickname: '別人', content: '我也來了', credential: other, elapsed: 9000 }, ip: '6.6.6.9' });
  otherId = o.data.comment.id;
  await call('PATCH', '/api/admin/comments/' + otherId, { token: owner, body: { public: true } });
});
await test('留言檢查：太長、空白、太多連結、太快送出、隱藏欄位、偽造登入', async () => {
  const t = { credential: visitor, elapsed: 9000 };
  assert.equal((await call('POST', '/api/comments', { body: { ...t, content: 'x'.repeat(501) }, ip: '7.7.7.1' })).status, 400);
  assert.equal((await call('POST', '/api/comments', { body: { ...t, content: '   ' }, ip: '7.7.7.2' })).status, 400);
  assert.equal((await call('POST', '/api/comments', { body: { ...t, nickname: 'n'.repeat(21), content: 'hi' }, ip: '7.7.7.3' })).status, 400);
  assert.equal((await call('POST', '/api/comments', { body: { ...t, content: 'http://a.com http://b.com http://c.com http://d.com' }, ip: '7.7.7.4' })).status, 400);
  assert.equal((await call('POST', '/api/comments', { body: { ...t, content: 'hi', elapsed: 500 }, ip: '7.7.7.5' })).status, 400);
  const before = notion.pages.size;
  const hp = await call('POST', '/api/comments', { body: { content: 'buy now', website: 'http://spam', elapsed: 9000 }, ip: '7.7.7.6' });
  assert.equal(hp.status, 200); assert.equal(notion.pages.size, before);
  assert.equal((await call('POST', '/api/comments', { body: { content: 'hi', credential: await idToken({}, { tamper: true }), elapsed: 9000 }, ip: '7.7.7.7' })).status, 401);
});
await test('頻率限制：同一個 IP 10 分鐘內第 4 則被擋', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/api/comments', { body: { content: '第 ' + i + ' 則', credential: await idToken({ sub: 'rl' + i }), elapsed: 9000 }, ip: '9.9.9.9' })).status, 201);
  const r = await call('POST', '/api/comments', { body: { content: '第 4 則', credential: await idToken({ sub: 'rl9' }), elapsed: 9000 }, ip: '9.9.9.9' });
  assert.equal(r.status, 429); assert.equal(r.data.error, 'rate_limited');
});
await test('自己的留言：列出、別人看不到我的', async () => {
  assert.equal((await call('POST', '/api/comments/mine', { body: {} })).status, 401);
  const mine = await call('POST', '/api/comments/mine', { body: { credential: visitor } });
  assert.equal(mine.status, 200); assert.deepEqual(mine.data.comments.map(c => c.id), [googleId]);
  assert.equal(mine.data.comments[0].editable, true);
  const theirs = await call('POST', '/api/comments/mine', { body: { credential: other } });
  assert.deepEqual(theirs.data.comments.map(c => c.id), [otherId]);
});
await test('編輯：只能改自己的，改完從房間移除並標示審核中，房主審核後重新公開', async () => {
  assert.equal((await call('PATCH', '/api/comments/' + otherId, { body: { credential: visitor, content: '亂改別人的' } })).status, 403);
  assert.equal((await call('PATCH', '/api/comments/' + googleId, { body: { content: '沒登入' } })).status, 401);
  const r = await call('PATCH', '/api/comments/' + googleId, { body: { credential: visitor, content: '謝謝你的房間（修改過）' } });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.comment.status, 'reviewing'); assert.ok(r.data.comment.editedAt);
  const page = notion.pages.get(googleId);
  assert.equal(page.properties['公開'].checkbox, false); assert.ok(page.properties['編輯時間'].date.start);
  let pub = await call('GET', '/api/comments'); assert.ok(!pub.data.comments.some(c => c.id === googleId));
  const mine = await call('POST', '/api/comments/mine', { body: { credential: visitor } });
  assert.equal(mine.data.comments[0].status, 'reviewing'); assert.equal(mine.data.comments[0].content, '謝謝你的房間（修改過）');
  assert.equal((await call('PATCH', '/api/admin/comments/' + googleId, { token: owner, body: { public: true } })).status, 200);
  pub = await call('GET', '/api/comments'); assert.ok(pub.data.comments.some(c => c.id === googleId && c.editedAt));
});
await test('編輯期限：送出超過 7 天就不能編輯，但還能刪除', async () => {
  notion.pages.get(otherId).properties['時間'].date.start = new Date(Date.now() - 8 * 86400e3).toISOString();
  const r = await call('PATCH', '/api/comments/' + otherId, { body: { credential: other, content: '太久了' } });
  assert.equal(r.status, 403); assert.equal(r.data.error, 'edit_window_closed');
  const mine = await call('POST', '/api/comments/mine', { body: { credential: other } });
  assert.equal(mine.data.comments[0].editable, false);
  assert.equal((await call('POST', '/api/comments/' + otherId + '/delete', { body: { credential: visitor } })).status, 403);
  assert.equal((await call('POST', '/api/comments/' + otherId + '/delete', { body: { credential: other } })).status, 200);
  assert.equal(notion.pages.get(otherId).in_trash, true);
  assert.equal((await call('POST', '/api/comments/' + otherId + '/delete', { body: { credential: other } })).status, 404);
});
await test('房主管理：取消公開時留言者看到「未公開」、刪除', async () => {
  assert.equal((await call('GET', '/api/admin/comments')).status, 401);
  assert.equal((await call('GET', '/api/admin/comments', { token: visitor })).status, 403);
  const all = await call('GET', '/api/admin/comments', { token: owner });
  assert.ok(all.data.comments.some(c => c.id === googleId && c.editedAt));
  await call('PATCH', '/api/admin/comments/' + googleId, { token: owner, body: { public: false } });
  notion.pages.get(googleId).properties['編輯時間'] = { date: null };
  const mine = await call('POST', '/api/comments/mine', { body: { credential: visitor } });
  assert.equal(mine.data.comments[0].status, 'hidden');
  assert.equal((await call('DELETE', '/api/admin/comments/' + googleId, { token: owner })).status, 200);
  assert.ok(!(await call('GET', '/api/comments')).data.comments.some(c => c.id === googleId));
  assert.equal((await call('PATCH', '/api/admin/comments/not-an-id', { token: owner, body: { public: true } })).status, 400);
});
await test('悄悄話：不公開、本人看得到、房主不能公開、可以切換', async () => {
  const r = await call('POST', '/api/comments', { body: { nickname: '小聲', content: '只想跟你說', whisper: true, credential: other, elapsed: 9000 }, ip: '8.8.8.1' });
  assert.equal(r.status, 201); assert.equal(r.data.public, false); assert.equal(r.data.comment.status, 'whisper');
  const id = r.data.comment.id, page = notion.pages.get(id);
  assert.equal(page.properties['悄悄話'].checkbox, true); assert.equal(page.properties['公開'].checkbox, false);
  assert.ok(!(await call('GET', '/api/comments')).data.comments.some(c => c.id === id));
  page.properties['公開'].checkbox = true;   // 就算在 Notion 誤勾「公開」
  kvStore.delete('comments:public');
  assert.ok(!(await call('GET', '/api/comments')).data.comments.some(c => c.id === id));
  page.properties['公開'].checkbox = false;
  const mine = await call('POST', '/api/comments/mine', { body: { credential: other } });
  assert.equal(mine.data.comments.find(c => c.id === id).status, 'whisper');
  const pubTry = await call('PATCH', '/api/admin/comments/' + id, { token: owner, body: { public: true } });
  assert.equal(pubTry.status, 400); assert.equal(pubTry.data.error, 'is_whisper');
  const e = await call('PATCH', '/api/comments/' + id, { body: { credential: other, content: '想讓大家看到', whisper: false } });
  assert.equal(e.status, 200); assert.equal(e.data.comment.status, 'reviewing');
  assert.equal((await call('PATCH', '/api/admin/comments/' + id, { token: owner, body: { public: true } })).status, 200);
  assert.ok((await call('GET', '/api/comments')).data.comments.some(c => c.id === id));
  const back = await call('PATCH', '/api/comments/' + id, { body: { credential: other, content: '還是悄悄說就好', whisper: true } });
  assert.equal(back.data.comment.status, 'whisper');
  assert.ok(!(await call('GET', '/api/comments')).data.comments.some(c => c.id === id));
});
await test('封鎖：被封鎖的 Google 帳號不能留言，解除後可以', async () => {
  const author = notion.pages.get(googleId).properties['留言者 Google ID'].rich_text[0].text.content;
  assert.equal((await call('PUT', '/api/admin/blocks/' + author, { token: owner, body: { note: '小樹' } })).status, 200);
  assert.equal((await call('GET', '/api/admin/blocks', { token: owner })).data.blocks[0].author, author);
  const r = await call('POST', '/api/comments', { body: { content: '我又來了', credential: visitor, elapsed: 9000 }, ip: '6.6.6.7' });
  assert.equal(r.status, 403); assert.equal(r.data.error, 'blocked');
  assert.equal((await call('DELETE', '/api/admin/blocks/' + author, { token: owner })).status, 200);
  assert.equal((await call('POST', '/api/comments', { body: { content: '我又來了', credential: visitor, elapsed: 9000 }, ip: '6.6.6.8' })).status, 201);
});
await test('快取：3 分鐘內重複讀取不會再查 Notion', async () => {
  let queries = 0; const orig = globalThis.fetch;
  globalThis.fetch = (u, i) => { if (String(u).includes('/query')) queries++; return orig(u, i); };
  kvStore.delete('comments:public');
  await call('GET', '/api/comments'); await call('GET', '/api/comments'); await call('GET', '/api/comments');
  globalThis.fetch = orig;
  assert.equal(queries, 1);
});

await test('天氣：只回台北的幾個數字，10 分鐘內不重查；查不到時給上一份', async () => {
  const r = await call('GET', '/api/weather');
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.cloud, r.data.precip, r.data.code, r.data.recent, r.data.next], [100, 0.2, 51, 1.6, 0.8]);
  assert.equal(r.data.obs, '2026-12-25T14:45');
  await call('GET', '/api/weather'); assert.equal(weatherCalls, 1);
  assert.equal((await call('GET', '/api/weather', { origin: 'https://evil.example' })).status, 403);
  weatherDown = true; const real = Date.now; Date.now = () => real() + 11 * 60e3;
  const stale = await call('GET', '/api/weather'); Date.now = real; weatherDown = false;
  assert.equal(stale.status, 200); assert.equal(stale.data.cloud, 100);
});

console.log(results.join('\n'));
console.log(`\n${passed}/${results.length} 項通過；測試期間 KV 寫入 ${kvWrites} 次`);
process.exit(passed === results.length ? 0 : 1);
