// 台北的即時天氣：向 Open-Meteo（免費、不需金鑰）查台北市的公開座標，只送座標，不帶任何訪客資料。
// 每 10 分鐘最多查一次：先看這個執行個體的記憶體，再看 Cloudflare 的快取；查不到就給上一份（兩小時內），再不行就回 502，房間自己退回模擬天氣。
import { json, fail } from './util.js';

const SRC = 'https://api.open-meteo.com/v1/forecast?latitude=25.04&longitude=121.53'
  + '&current=cloud_cover,precipitation,weather_code,visibility,relative_humidity_2m'
  + '&minutely_15=precipitation&past_minutely_15=8&forecast_minutely_15=4&timezone=Asia%2FTaipei';
const KEY = 'https://innerroom.cache/weather-v1';
const FRESH = 10 * 60e3, STALE = 2 * 3600e3;
let mem = null;

const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };

// Open-Meteo 的回應 → 房間要的幾個數字（降雨一律換成每小時毫米）
export function shapeWeather(j, now) {
  const c = j && j.current;
  if (!c || num(c.cloud_cover, 0, 100) === null) fail(502, 'weather_bad_data');
  const m = j.minutely_15 || {}, times = Array.isArray(m.time) ? m.time : [], pr = Array.isArray(m.precipitation) ? m.precipitation : [];
  let recent = 0, next = 0;
  for (let i = 0; i < times.length; i++) { const p = num(pr[i], 0, 500) || 0; if (String(times[i]) <= String(c.time)) recent = Math.max(recent, p); else next = Math.max(next, p); }
  return {
    at: now, obs: String(c.time || '').slice(0, 16),
    cloud: num(c.cloud_cover, 0, 100), precip: (num(c.precipitation, 0, 500) || 0) * 4, code: num(c.weather_code, 0, 99) ?? 0,
    vis: num(c.visibility, 0, 100000), hum: num(c.relative_humidity_2m, 0, 100),
    recent: recent * 4, next: next * 4,   // 過去兩小時、接下來一小時裡最大的雨（每小時毫米）
  };
}

const reply = d => json(d, 200, { 'Cache-Control': 'public, max-age=300' });

export async function getWeather(ctx) {
  const now = Date.now();
  if (mem && now - mem.at < FRESH) return reply(mem);
  const cache = typeof caches !== 'undefined' ? caches.default : null, key = new Request(KEY);
  let old = mem;
  if (cache) { try { const hit = await cache.match(key); if (hit) { const d = await hit.json(); if (!old || d.at > old.at) old = d; if (now - d.at < FRESH) { mem = d; return reply(d); } } } catch {} }
  try {
    const r = await fetch(SRC, { headers: { 'Accept': 'application/json' } });
    if (!r.ok) throw new Error('http ' + r.status);
    const d = shapeWeather(await r.json(), now);
    mem = d;
    if (cache) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=' + STALE / 1000 } })).catch(() => {}));
    return reply(d);
  } catch (e) {
    console.error('weather fetch failed', e && e.message);
    if (old && now - old.at < STALE) return reply(old);
    fail(502, 'weather_unavailable');
  }
}
