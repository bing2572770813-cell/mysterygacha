/* 存图：卡面分享图与十连分享图，画在 canvas 上导出 PNG。 */
import { ctx } from './ctx.js';
import { toast } from './dom.js';

const pool = ctx.pool;

export async function renderCardImage(id) {
  const c = pool.card(id);
  const W = 520, H = 820;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  // 底：纸 + 细格
  x.fillStyle = '#f7f5ef'; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(74,66,48,0.10)'; x.lineWidth = 1;
  for (let i = 26; i < W; i += 26) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
  for (let j = 26; j < H; j += 26) { x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); }
  // 卡纸
  x.fillStyle = '#fffdf8';
  x.strokeStyle = '#ece2cf'; x.lineWidth = 2;
  const m = 28, top = 40;
  const r = 18;
  x.beginPath();
  x.moveTo(m + r, top); x.arcTo(W - m, top, W - m, H - top, r);
  x.arcTo(W - m, H - top, m, H - top, r); x.arcTo(m, H - top, m, top, r);
  x.arcTo(m, top, W - m, top, r); x.closePath(); x.fill(); x.stroke();
  // 顶行
  x.fillStyle = '#7a7069'; x.font = '13px "PingFang SC","Microsoft YaHei",sans-serif';
  x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  x.fillText(`${c.tradition} · ${c.system}`, m + 24, top + 40);
  x.textAlign = 'right'; x.fillStyle = '#a89e95';
  x.fillText(c.rarity, W - m - 24, top + 40);
  // 字形
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const gx = W / 2, gy = top + 250;
  if (String(c.glyph).startsWith('svg:')) {
    x.strokeStyle = '#c9bda6'; x.lineWidth = 1.4;
    for (let k = 1; k <= 3; k++) { x.beginPath(); x.arc(gx, gy, 30 * k, 0, Math.PI * 2); x.stroke(); }
    x.fillStyle = '#8a7a5c'; x.font = '28px sans-serif';
    x.fillText(c.number !== '—' ? c.number : '✧', gx, gy);
  } else {
    x.fillStyle = '#241d2a';
    x.font = '150px "Mystica Runic","Mystica Sym2","Mystica Sym1","Mystica Hebrew","Mystica Deva","Songti SC",serif';
    x.fillText(c.glyph, gx, gy + 6);
  }
  // 名字与文案
  x.fillStyle = '#241d2a'; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  x.font = '700 34px "PingFang SC","Microsoft YaHei",sans-serif';
  x.fillText(c.name_cn, m + 24, top + 400);
  x.fillStyle = '#a89e95'; x.font = '13px "PingFang SC",sans-serif';
  x.fillText(c.name_orig, m + 24, top + 424);
  x.fillStyle = '#4a3d55'; x.font = 'italic 17px "Songti SC",serif';
  wrapText(x, '「' + c.flavor + '」', m + 24, top + 470, W - 2 * m - 48, 28);
  x.fillStyle = '#574c60'; x.font = '14px "PingFang SC",sans-serif';
  wrapText(x, c.meaning, m + 24, top + 530, W - 2 * m - 48, 24, 4);
  // 底部来源
  x.fillStyle = '#a89e95'; x.font = '11px "PingFang SC",sans-serif';
  x.fillStyle = '#b8ab93'; x.font = '11px "PingFang SC",sans-serif';
  x.fillText('符号抽卡 · mystica', m + 24, H - 46);
  return cv.toDataURL('image/png');
}

export function wrapText(ctx, text, x0, y0, maxW, lineH, maxLines = 99) {
  const chars = [...String(text)];
  let line = '', lines = 0, y = y0;
  for (const ch of chars) {
    if (ctx.measureText(line + ch).width > maxW && line) {
      ctx.fillText(line, x0, y); line = ch; y += lineH; lines++;
      if (lines >= maxLines) return;
    } else line += ch;
  }
  if (line) ctx.fillText(line, x0, y);
}

export async function saveCardImage(id) {
  const url = await renderCardImage(id);
  const a = document.createElement('a');
  a.href = url;
  a.download = `symbol-${id}.png`;
  a.click();
  toast('卡面已保存');
}

export async function renderTenImage(list) {
  const W = 1080, H = 760;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.fillStyle = '#f7f5ef'; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(74,66,48,0.08)'; x.lineWidth = 1;
  for (let i = 26; i < W; i += 26) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
  for (let j = 26; j < H; j += 26) { x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); }
  x.fillStyle = '#241d2a';
  x.font = '700 34px "PingFang SC","Microsoft YaHei",sans-serif';
  x.fillText('十连', 48, 66);
  x.font = '15px "PingFang SC",sans-serif'; x.fillStyle = '#7a7069';
  x.fillText(`新收录 ${list.filter(r => r.isNew).length} 张`, 130, 64);

  const cols = 5, rows = 2, gap = 14;
  const cw = (W - 48 * 2 - gap * (cols - 1)) / cols;
  const ch = cw * 1.42;
  const top = 100;
  list.forEach((r, i) => {
    const c = pool.card(r.id);
    const cx = 48 + (i % cols) * (cw + gap);
    const cy = top + Math.floor(i / cols) * (ch + gap);
    // 卡片底
    x.fillStyle = '#fffdf8';
    x.strokeStyle = '#e7dcc6'; x.lineWidth = 2;
    const rad = 12;
    x.beginPath();
    x.moveTo(cx + rad, cy); x.arcTo(cx + cw, cy, cx + cw, cy + ch, rad);
    x.arcTo(cx + cw, cy + ch, cx, cy + ch, rad); x.arcTo(cx, cy + ch, cx, cy, rad);
    x.arcTo(cx, cy, cx + cw, cy, rad); x.closePath(); x.fill(); x.stroke();
    // 稀有度描边
    const tierColor = { N: '#c9bda6', R: '#8fb0e2', SR: '#b09ae6', SSR: '#dcb45e', UR: '#d9a9ce' }[c.rarity];
    x.strokeStyle = tierColor; x.lineWidth = 3; x.stroke();
    // 字形
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const gx = cx + cw / 2, gy = cy + ch * 0.42;
    if (String(c.glyph).startsWith('svg:')) {
      x.strokeStyle = tierColor; x.lineWidth = 1.6;
      for (let k = 1; k <= 2; k++) { x.beginPath(); x.arc(gx, gy, 12 * k + 6, 0, Math.PI * 2); x.stroke(); }
    } else {
      x.fillStyle = '#241d2a';
      x.font = `${Math.round(cw * 0.42)}px "Mystica Runic","Mystica Sym2","Mystica Sym1","Mystica Hebrew","Mystica Deva","Songti SC",serif`;
      x.fillText(c.glyph, gx, gy);
    }
    // 名字与稀有度
    x.fillStyle = '#241d2a'; x.textAlign = 'center';
    x.font = '600 20px "PingFang SC",sans-serif';
    const name = c.name_cn.length > 6 ? c.name_cn.slice(0, 6) + '…' : c.name_cn;
    x.fillText(name, cx + cw / 2, cy + ch - 46);
    x.fillStyle = tierColor; x.font = '600 13px "PingFang SC",sans-serif';
    x.fillText(c.rarity, cx + cw / 2, cy + ch - 22);
  });
  x.textAlign = 'left'; x.fillStyle = '#b8ab93'; x.font = '13px "PingFang SC",sans-serif';
  x.fillText('符号抽卡 · mystica', 48, H - 34);
  return cv.toDataURL('image/png');
}

export async function saveTenImage(list) {
  const url = await renderTenImage(list);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'symbols-ten.png';
  a.click();
  toast('十连图已保存');
}


