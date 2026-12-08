// Ảnh để khoe (cây, cấp...): vẽ bằng canvas 1080×1350 (tỉ lệ 4:5, đẹp trên X, Facebook, Instagram), rồi mở hộp chia sẻ:
// điện thoại: chia sẻ thẳng ảnh qua bảng chia sẻ của máy (X, Messenger, Zalo, LINE...); máy tính: tải ảnh + đăng lên X kèm link.
import { $, esc, openModal, closeModal, toast } from './core.js';
import { t } from './i18n.js';

export const W = 1080, H = 1350;
const FONT = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
export const font = (px, weight = 700) => `${weight} ${px}px ${FONT}`;

export function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

// khung chung: nền tím, chữ đầu trang nhỏ (eyebrow), chân trang có tên app + địa chỉ
export async function baseCanvas(eyebrow) {
  try { await document.fonts?.ready; } catch { /* bỏ qua */ }
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, '#3B1A8F'); g.addColorStop(0.55, '#6A3BD9'); g.addColorStop(1, '#B07CF2');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // vài đốm sáng mờ cho đỡ phẳng
  for (const [cx, cy, r, a] of [[930, 170, 260, 0.13], [120, 1180, 320, 0.1], [980, 1050, 180, 0.08]]) {
    const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    rg.addColorStop(0, `rgba(255,255,255,${a})`); rg.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = rg; x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  x.textBaseline = 'alphabetic';
  if (eyebrow) {
    x.fillStyle = 'rgba(255,255,255,.82)'; x.font = font(34, 700);
    x.fillText(eyebrow.toUpperCase(), 80, 120);
  }
  // chân trang
  x.fillStyle = 'rgba(255,255,255,.16)'; x.fillRect(0, H - 150, W, 150);
  x.fillStyle = '#fff';
  roundRect(x, 80, H - 115, 80, 80, 22); x.fill();
  x.fillStyle = '#5B3FD9'; x.font = font(36, 800); x.textAlign = 'center'; x.fillText('JK', 120, H - 61); x.textAlign = 'left';
  x.fillStyle = '#fff'; x.font = font(40, 800); x.fillText('JKR talks', 186, H - 78);
  x.fillStyle = 'rgba(255,255,255,.85)'; x.font = font(28, 500); x.fillText(t('shr.tagline'), 186, H - 38);
  x.textAlign = 'right'; x.font = font(30, 700); x.fillStyle = '#fff'; x.fillText(location.host, W - 80, H - 62); x.textAlign = 'left';
  return { c, x };
}

export function roundRect(x, l, tp, w, h, r) {
  x.beginPath();
  x.moveTo(l + r, tp); x.arcTo(l + w, tp, l + w, tp + h, r); x.arcTo(l + w, tp + h, l, tp + h, r);
  x.arcTo(l, tp + h, l, tp, r); x.arcTo(l, tp, l + w, tp, r); x.closePath();
}

// chữ nhiều dòng, tự xuống dòng theo bề ngang; trả về y của dòng cuối
export function wrapText(x, text, left, top, maxW, lineH, maxLines = 3, align = 'left') {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (x.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  // chữ không có khoảng trắng (tiếng Trung, Thái): cắt theo ký tự
  const out = [];
  for (const l of lines) {
    if (x.measureText(l).width <= maxW) { out.push(l); continue; }
    let cur = '';
    for (const ch of [...l]) { if (x.measureText(cur + ch).width > maxW && cur) { out.push(cur); cur = ch; } else cur += ch; }
    if (cur) out.push(cur);
  }
  const shown = out.slice(0, maxLines);
  if (out.length > maxLines) shown[maxLines - 1] = shown[maxLines - 1].replace(/.{0,2}$/, '…');
  x.textAlign = align;
  shown.forEach((l, i) => x.fillText(l, left, top + i * lineH));
  x.textAlign = 'left';
  return top + (shown.length - 1) * lineH;
}

const toBlob = (c) => new Promise((res) => c.toBlob(res, 'image/png'));

// Hộp chia sẻ ảnh: xem trước + Chia sẻ ảnh (điện thoại) / Tải ảnh / Đăng lên X / Sao chép link
export async function openShareImage({ canvas, text, url, filename = 'jkr-talks.png' }) {
  let blob;
  try { blob = await toBlob(canvas); } catch { blob = null; }
  if (!blob) return toast(t('shr.fail'));
  const file = new File([blob], filename, { type: 'image/png' });
  const canFile = !!(navigator.canShare && navigator.share && navigator.canShare({ files: [file] }));
  const src = URL.createObjectURL(blob);
  const xUrl = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  const m = openModal(`<div class="col sh-modal">
      <div class="row between"><h2 style="margin:0">${t('shr.title')}</h2><button type="button" class="icon-btn" data-sh-close aria-label="${esc(t('lang.close'))}">✕</button></div>
      <img class="sh-preview" src="${src}" alt="${esc(t('shr.previewAlt'))}">
      <div class="sh-btns">
        ${canFile ? `<button type="button" class="btn primary" data-sh="native">${t('shr.share')}</button>` : ''}
        <a class="btn${canFile ? '' : ' primary'}" href="${src}" download="${esc(filename)}" data-sh="dl">${t('shr.download')}</a>
        <a class="btn" href="${esc(xUrl)}" target="_blank" rel="noopener noreferrer" data-sh="x">${t('shr.postX')}</a>
        <button type="button" class="btn" data-sh="copy">${t('shr.copyLink')}</button>
      </div>
      ${canFile ? '' : `<p class="tiny muted" style="margin:0">${t('shr.xHint')}</p>`}
    </div>`);
  $('.modal', m)?.classList.add('sh-wrap');
  m.querySelector('[data-sh-close]').onclick = closeModal;
  m.querySelector('[data-sh="native"]')?.addEventListener('click', async () => {
    try { await navigator.share({ files: [file], text: `${text} ${url}` }); } catch (e) { if (e?.name !== 'AbortError') toast(t('shr.fail')); }
  });
  m.querySelector('[data-sh="copy"]').onclick = async () => {
    try { await navigator.clipboard.writeText(`${text} ${url}`); toast(t('shr.copied')); } catch { window.prompt(t('c.copyThis'), `${text} ${url}`); }
  };
}
