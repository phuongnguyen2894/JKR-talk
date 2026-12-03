// Game "Cây Tình Yêu LingOrm": cây riêng của mỗi người, nuôi bằng nút Thả tim (mỗi ngày 1 lần).
// Hình là ảnh tĩnh theo giai đoạn; khi thả tim cây rung nhẹ và có vài trái tim bay lên (làm bằng CSS).
import { $, $$, esc, api, toast, fail, S } from './core.js';
import { t, fmtNum } from './i18n.js';

const W = 384, H = 480; // khung gốc của mọi lớp hình
const FRUITS = [[96, 230, 'pink'], [132, 142, 'purple'], [192, 205, 'pink'], [252, 146, 'purple'], [288, 230, 'pink']]; // điểm treo quả (anchors.json)
const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const stageName = (id) => t(`lt.st.${id}`);
let T = null, busy = false;

function sceneHtml(tr) {
  const fruits = tr.stageId === 'fruit'
    ? FRUITS.map(([x, y, c]) => `<img class="lt-fruit" src="/tree/fruit_${c}.png" alt="" style="left:${pct(x - 32, W)};top:${pct(y - 6, H)};width:${pct(64, W)}">`).join('')
    : '';
  return `<div class="lt-scene" role="img" aria-label="${esc(t('lt.sceneAria', { s: stageName(tr.stageId) }))}">
    <img class="lt-layer" src="/tree/pot.png" alt="">
    <div class="lt-tree" id="lt-tree"><img class="lt-layer" src="/tree/tree_${tr.stageId}.png" alt="">${fruits}</div>
    <img class="lt-layer" src="/tree/pot_front.png" alt="">
    <div class="lt-fx" id="lt-fx" aria-hidden="true"></div>
  </div>`;
}

function infoHtml(tr) {
  const last = tr.next == null;
  const from = tr.thresholds[tr.stage], span = last ? 1 : tr.next - from;
  const done = last ? 1 : Math.min(1, (tr.hearts - from) / span);
  const nextName = last ? '' : stageName(tr.stages[tr.stage + 1]);
  return `<div class="col" style="gap:6px">
      <div class="row between wrap"><b class="lt-stage">${esc(stageName(tr.stageId))}</b><span class="small muted">${t('lt.stageN', { n: tr.stage + 1, of: tr.stages.length })}</span></div>
      <span class="lt-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${span}" aria-valuenow="${last ? span : Math.min(span, tr.hearts - from)}" aria-label="${esc(t('lt.progress'))}"><i style="width:${Math.round(done * 100)}%"></i></span>
      <span class="small muted">${last ? t('lt.maxed') : tr.growsTomorrow ? t('lt.tomorrow', { s: esc(nextName) }) : t('lt.toNext', { n: tr.toNext, s: esc(nextName) })}</span>
    </div>
    <button type="button" class="btn primary lt-heart" id="lt-heart" ${tr.canHeart ? '' : 'disabled aria-disabled="true"'}>
      <span aria-hidden="true">${tr.canHeart ? '💜' : '✓'}</span> ${tr.canHeart ? t('lt.heart') : t('lt.hearted')}</button>
    ${tr.canHeart ? '' : `<p class="small muted" style="margin:0;text-align:center">${t('lt.comeBack')}</p>`}
    <div class="stat-grid">
      <div class="stat-tile"><b>${fmtNum(tr.hearts)}</b><span class="small">${t('lt.total')}</span></div>
      <div class="stat-tile"><b>${fmtNum(tr.streak)}</b><span class="small">${t('lt.streak')}</span><span class="tiny muted">${t('lt.best', { n: fmtNum(tr.bestStreak) })}</span></div>
    </div>`;
}

function stagesHtml(tr) {
  return `<section class="card col"><div class="h2" style="margin:0">${t('lt.journey')}</div>
    <ol class="lt-steps">${tr.stages.map((id, i) => `<li class="${i < tr.stage ? 'done' : i === tr.stage ? 'cur' : 'todo'}" ${i === tr.stage ? 'aria-current="step"' : ''}>
      <span class="lt-thumb"><img src="/tree/pot.png" alt="" loading="lazy"><img src="/tree/tree_${id}.png" alt="" loading="lazy"></span>
      <span class="small"><b>${esc(stageName(id))}</b></span>
      <span class="tiny muted">${i === 0 ? t('lt.start') : t('lt.needN', { n: tr.thresholds[i] })}</span></li>`).join('')}</ol>
    <p class="tiny muted" style="margin:0">${t('lt.rule')}</p></section>`;
}

function draw(view) {
  view.innerHTML = `<div class="page"><div class="page-inner">
    <div class="row between wrap"><h1 style="margin:0">${t('lt.title')} <span class="game-badge" style="background:#FEF3C7;color:#92400E">${t('gm.beta')}</span></h1>
      <a class="btn sm" href="#/games">${t('lt.back')}</a></div>
    <section class="card col lt-card">${sceneHtml(T)}<div id="lt-info" class="col" style="gap:12px">${infoHtml(T)}</div></section>
    ${stagesHtml(T)}
    ${S.me?.role === 'admin' ? toolsHtml(T) : ''}
  </div></div>`;
  $('#lt-heart', view).onclick = () => giveHeart(view);
  $$('[data-lt-test]', view).forEach((b) => (b.onclick = () => runTest(view, b.dataset.ltTest, b.dataset.stage)));
}

// Công cụ thử cho Admin: sang ngày mai, nhảy tới giai đoạn, đặt lại
function toolsHtml(tr) {
  return `<section class="card col lt-tools" aria-labelledby="lt-tools-h"><div class="h2" id="lt-tools-h" style="margin:0">${t('lt.tools')}</div>
    <p class="tiny muted" style="margin:0">${t('lt.toolsNote', { h: fmtNum(tr.hearts), d: esc(tr.lastDay || '—') })}</p>
    <div class="row wrap" style="gap:8px"><button type="button" class="btn sm" data-lt-test="nextDay">${t('lt.nextDay')}</button>
      <button type="button" class="btn sm danger" data-lt-test="reset">${t('lt.reset')}</button></div>
    <div class="small">${t('lt.jump')}</div>
    <div class="row wrap" style="gap:6px">${tr.stages.map((id, i) => `<button type="button" class="btn sm" data-lt-test="stage" data-stage="${i}" ${i === tr.stage ? 'aria-pressed="true"' : ''}>${esc(stageName(id))}</button>`).join('')}</div>
  </section>`;
}
async function runTest(view, action, stage) {
  if (busy) return;
  busy = true;
  try {
    T = (await api('POST', '/tree/test', { action, stage: Number(stage) })).tree;
    draw(view);
    if (T.grew) toast(t('lt.grew', { s: stageName(T.stageId) }), 6000);
    else toast(t('lt.testDone'));
  } catch (e) { fail(e); } finally { busy = false; }
}

// rung nhẹ quanh gốc cây và vài trái tim bay lên từ tán
function celebrate() {
  if (reduced()) return;
  const tree = $('#lt-tree'), fx = $('#lt-fx');
  if (tree) { tree.classList.remove('shake'); void tree.offsetWidth; tree.classList.add('shake'); }
  if (fx) {
    for (let i = 0; i < 6; i++) {
      const h = document.createElement('span');
      h.className = 'lt-float';
      h.textContent = i % 3 === 1 ? '💗' : '💜';
      h.style.left = `${30 + Math.random() * 40}%`;
      h.style.animationDelay = `${i * 90}ms`;
      fx.appendChild(h);
      setTimeout(() => h.remove(), 1800 + i * 90);
    }
  }
}

async function giveHeart(view) {
  if (busy || !T.canHeart) return;
  busy = true;
  try {
    T = (await api('POST', '/tree/heart')).tree;
    celebrate();
    // hình cây không đổi trong ngày: đủ tim thì mai cây mới lớn
    setTimeout(() => {
      $('#lt-info', view).innerHTML = infoHtml(T);
      $('#lt-heart', view).onclick = () => giveHeart(view);
      toast(T.growsTomorrow ? t('lt.tomorrowToast') : t('lt.thanks'), T.growsTomorrow ? 6000 : 3000);
    }, reduced() ? 0 : 700);
  } catch (e) { fail(e); } finally { busy = false; }
}

export async function renderTree(view) {
  T = (await api('GET', '/tree')).tree;
  draw(view);
  if (T.grew) toast(t('lt.grew', { s: stageName(T.stageId) }), 6000); // cây đã lớn từ lần xem trước
}
