// 把卡面图重下一次，按更高分辨率（480px 宽）重建，提升高清屏观感。
// 读取 img/cards/manifest.json 里记录的文件名，逐个向 Commons 取 640px 缩略图。
import fs from 'node:fs';
import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

const man = JSON.parse(fs.readFileSync('img/cards/manifest.json', 'utf8'));
const UA = { 'user-agent': 'symbol-gacha/1.1 (static symbol card game)' };
const API = 'https://commons.wikimedia.org/w/api.php';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let done = 0, failed = [];
for (const [id, v] of Object.entries(man)) {
  const dest = `img/cards/${id}.png`;
  const url = `${API}?action=query&format=json&titles=${encodeURIComponent('File:' + v.title)}&prop=imageinfo&iiprop=url&iiurlwidth=640`;
  let thumb = null;
  for (let i = 1; i <= 4 && !thumb; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      const j = await r.json();
      const page = Object.values(j.query.pages)[0];
      thumb = page && page.imageinfo && page.imageinfo[0] && page.imageinfo[0].thumburl;
    } catch { await sleep(500 * i); }
  }
  if (!thumb) { failed.push(id + ' meta'); continue; }
  let ok = false;
  for (let i = 1; i <= 4 && !ok; i++) {
    try {
      const r = await fetch(thumb, { headers: UA });
      if (!r.ok) throw new Error(r.status);
      fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
      ok = true;
    } catch { await sleep(600 * i); }
  }
  if (!ok) { failed.push(id + ' dl'); continue; }
  done++;
  if (done % 25 === 0) console.log('  ', done);
  await sleep(350);
}
console.log(`redownloaded ${done}, failed ${failed.length}`);
if (failed.length) console.log(failed.slice(0, 12).join(' '));
