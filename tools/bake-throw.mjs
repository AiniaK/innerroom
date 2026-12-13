// 把扶手椅上那條針織毯「垂下來的樣子」先算好，存進 index.html（THROW_BAKE）。
// 以前每次打開網頁都要跑一次布料模擬（100 步 × 14 次），手機上要好幾秒、網頁會凍住；結果每次都一樣，所以先算好。
// 毯子的形狀（index.html 裡 tilt / PATH / NU / NV 那一段）或模擬有改動時，在專案資料夾執行：
//   node tools/bake-throw.mjs
// 它會從 index.html 讀出毯子的起始形狀和模擬程式（<throw-sim> 標記之間）來算，再把結果寫回 THROW_BAKE。
import { readFile, writeFile } from 'node:fs/promises';
const FILE = new URL('../index.html', import.meta.url);
let html = await readFile(FILE, 'utf8');
const shape = html.match(/\/\/ <throw-shape>\n([\s\S]*?)\/\/ <\/throw-shape>/), sim = html.match(/ <throw-sim>\n([\s\S]*?)\n <\/throw-sim> \*\//);
if (!shape || !sim) throw new Error('index.html 裡找不到 <throw-shape> 或 <throw-sim> 標記');
const pos = new Function(shape[1] + '\n' + sim[1].replace(/\*\\\//g, '*/') + '\nreturn pos;')();   // 模擬程式放在註解裡，裡面的註解結尾寫成 *\\/，這裡換回來
// 壓縮：每個軸各自的最小值和範圍，再存成 0～65535 的整數（誤差不到 0.01 公釐）
const mn = [0, 1, 2].map((c) => Math.min(...pos.filter((_, i) => i % 3 === c))), mx = [0, 1, 2].map((c) => Math.max(...pos.filter((_, i) => i % 3 === c)));
const u16 = new Uint16Array(pos.length); pos.forEach((v, i) => { const c = i % 3; u16[i] = Math.round((v - mn[c]) / (mx[c] - mn[c] || 1) * 65535); });
const b64 = Buffer.from(u16.buffer).toString('base64'), bake = JSON.stringify({ mn, sc: mx.map((v, c) => v - mn[c]), d: b64 });
html = html.replace(/const THROW_BAKE=.*?;\/\/ <\/throw-bake>/, () => `const THROW_BAKE=${bake};// </throw-bake>`);
await writeFile(FILE, html); console.log('已寫入 THROW_BAKE：', pos.length / 3, '個點，', b64.length, '字元');
