// Lời chào khi mở app (ảnh ngẫu nhiên từ kho ảnh chung) và tab Quản trị để cấu hình
import { $, $$, esc, api, S, openModal, closeModal, toast, fail, confirmBox, actions, imageToDataUrl } from './core.js';
import { t } from './i18n.js';

const OCC = { any: 'Bất kỳ lúc nào', morning: 'Buổi sáng (5-11 giờ)', noon: 'Buổi trưa (11-14 giờ)', evening: 'Buổi tối (sau 22 giờ)', weekend: 'Cuối tuần' };
const OCC_ALL = { ...OCC, afternoon: 'Buổi chiều (không còn hiện)' };
const LAST_KEY = 'jkr_greet_last';
const SLOT_KEY = 'jkr_greet_slot';
// Khung giờ hiện tại (sáng 5-11, trưa 11-14, tối 22-5) kèm ngày; 0-5 giờ vẫn tính là tối của hôm trước.
// 14-22 giờ không chào (đã bỏ lời chào buổi chiều)
function slotNow(d) {
  const h = d.getHours();
  if (h >= 14 && h < 22) return null;
  const name = h >= 5 && h < 11 ? 'm' : h >= 11 && h < 14 ? 'n' : 'e';
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (h < 5 ? 1 : 0));
  return `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}:${name}`;
}

// Người dùng: mỗi lần mở app hiện một lời chào (không làm hỏng việc mở app nếu lỗi)
export async function showGreeting() {
  try {
    const d = new Date();
    // mỗi khung giờ chỉ hiện một lần (ở lần mở app đầu tiên trong khung giờ đó)
    if (S.me?.greetOff) return;
    const slot = slotNow(d);
    if (!slot) return;
    try { if (localStorage.getItem(SLOT_KEY) === slot) return; } catch { /* bỏ qua */ }
    let last = 0;
    try { last = Number(localStorage.getItem(LAST_KEY)) || 0; } catch { /* bỏ qua */ }
    const { greeting: g } = await api('GET', `/greeting?h=${d.getHours()}&d=${d.getDay()}&not=${last}`);
    if (!g || document.getElementById('modal')) return;
    try { localStorage.setItem(LAST_KEY, String(g.id)); localStorage.setItem(SLOT_KEY, slot); } catch { /* bỏ qua */ }
    // đo xem người dùng có đọc không: thời gian mở và cách đóng (bấm nút, nút X, chạm ngoài/Esc, rời app)
    const t0 = Date.now();
    let how = null, done = false;
    const vidP = api('POST', `/greeting/${g.id}/view`, { chars: String(g.text || '').length }).then((r) => r.viewId).catch(() => null);
    const report = (h) => {
      if (done) return;
      done = true;
      const ms = Date.now() - t0;
      vidP.then((vid) => vid && fetch(`/api/greeting/views/${vid}/close`, { method: 'POST', keepalive: true,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${S.token}` }, body: JSON.stringify({ ms, how: h }) }).catch(() => {}));
    };
    const onHide = () => { if (document.visibilityState === 'hidden') { report('left'); document.removeEventListener('visibilitychange', onHide); } };
    document.addEventListener('visibilitychange', onHide);
    const m = openModal(`<div class="greet">
      <div class="greet-pic${g.imageUrl ? '' : ' none'}">${g.imageUrl ? `<img src="${esc(g.imageUrl)}" alt="">` : ''}
        <button type="button" class="greet-x" data-close aria-label="${esc(t('gr.close'))}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="greet-body">
        <div class="greet-text">${esc(g.text)}</div>
        <button type="button" class="btn primary" data-close>${esc(t('gr.go'))}</button>
        <button type="button" class="link-btn greet-off" data-greet-off>${esc(t('gr.off'))}</button></div></div>`, { onClose: () => { document.removeEventListener('visibilitychange', onHide); report(how || 'outside'); } });
    $('.modal', m).classList.add('greet-modal');
    $('.greet-x', m).onclick = () => { how = 'x'; closeModal(); };
    $('.greet-body [data-close]', m).onclick = () => { how = 'button'; closeModal(); };
    $('[data-greet-off]', m).onclick = async () => {
      how = 'off'; closeModal();
      try { S.me = (await api('PATCH', '/me', { greetOff: true })).user; toast(t('gr.offDone')); } catch (er) { fail(er); }
    };
  } catch { /* bỏ qua */ }
}

// ---- Quản trị ----------------------------------------------------------------------------------------------
let ai = false;
const refresh = () => { const b = $('#tabbody'); if (b) adminGreetings(b).catch(fail); };

export async function adminGreetings(body) {
  const r = await api('GET', '/admin/greetings');
  ai = r.ai;
  const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '—');
  const sec = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(1).replace('.', ',')} giây`);
  const st = r.stats || { shown: 0, closed: 0, read: 0, skipped: 0, users: 0, how: {} };
  const HOW = { button: 'Bấm "Vào chat"', x: 'Bấm nút X', outside: 'Chạm ra ngoài', left: 'Rời app khi đang mở', off: 'Tắt lời chào' };
  const statLine = (s) => (s.shown ? `Hiện ${s.shown} lần · đọc ${pct(s.read, s.closed)} · lướt qua ${pct(s.skipped, s.closed)} · thời gian mở (trung vị) ${sec(s.medianMs)}` : 'Chưa hiện lần nào trong 30 ngày');
  body.innerHTML = `<section class="card col"><div class="row between"><b>Người dùng có đọc lời chào không? (30 ngày gần nhất)</b></div>
      ${st.shown ? `<div class="stat-row c3">
        <div class="stat-tile"><b>${pct(st.read, st.closed)}</b><span class="small">đã đọc</span><span class="tiny muted">mở đủ lâu để đọc hết lời</span></div>
        <div class="stat-tile"><b>${pct(st.skipped, st.closed)}</b><span class="small">lướt qua</span><span class="tiny muted">đóng trong 1,5 giây</span></div>
        <div class="stat-tile"><b>${sec(st.medianMs)}</b><span class="small">thời gian mở (trung vị)</span></div></div>
      <div class="small muted">Hiện ${st.shown} lần cho ${st.users} người. Cách đóng: ${Object.entries(st.how).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${HOW[k] || k} ${pct(n, st.closed)}`).join(' · ') || '—'}.</div>`
        : '<div class="small muted">Chưa có dữ liệu. Số liệu bắt đầu được ghi từ bản cập nhật này.</div>'}
      <div class="tiny muted">"Đã đọc" = popup mở ít nhất đủ thời gian đọc hết lời chào (khoảng 20 ký tự mỗi giây, tối thiểu 2 giây). "Lướt qua" = đóng trong vòng 1,5 giây.</div></section>
    <section class="card col"><div class="row between"><b>Lời chào khi mở app</b><span class="small muted">${r.greetings.length} lời</span></div>
      <div class="small muted">Mỗi lần hiện, người dùng thấy ngẫu nhiên một lời chào kèm một ảnh ngẫu nhiên từ kho ảnh chung bên dưới (lời ưu tiên đúng dịp theo giờ của họ, không lặp lời vừa xem). Lời được tự dịch sang cả 6 ngôn ngữ khi lưu (viết bằng ngôn ngữ nào cũng được), người dùng thấy đúng ngôn ngữ họ đã cài đặt.</div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" data-act="gr-draft"${ai ? '' : ' disabled'}>Tạo bằng AI</button><button class="btn" data-act="gr-edit">Thêm thủ công</button></div>
      ${ai ? '' : '<div class="tiny muted">Chưa cấu hình khoá AI nên chưa dùng được Tạo bằng AI.</div>'}</section>
    <section class="card col"><div class="row between"><b>Kho ảnh chung</b><span class="small muted">${r.images.length} ảnh</span></div>
      <div class="gr-imgs">${r.images.map((i) => `<div class="gr-img${i.active ? '' : ' off'}"><img src="${esc(i.url)}" alt="">
        <button type="button" data-act="gri-toggle" data-id="${i.id}" data-on="${i.active ? 1 : 0}">${i.active ? 'Bật' : 'Tắt'}</button>
        <button type="button" class="x" data-act="gri-del" data-id="${i.id}" aria-label="Xóa ảnh">×</button></div>`).join('')}</div>
      ${r.images.length ? '' : '<div class="small muted">Chưa có ảnh nên lời chào sẽ hiện không kèm ảnh.</div>'}
      <div class="row" style="gap:10px;flex-wrap:wrap"><label class="btn" style="max-width:100%">Thêm ảnh<input id="gri-file" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label><span class="tiny muted" style="min-width:0">PNG, JPG hoặc WebP, chọn được nhiều ảnh</span></div></section>
    <section class="card col" style="gap:0">${r.greetings.map((g) => `<div class="row" style="min-height:64px;border-top:1px solid var(--line);padding:8px 0;gap:10px">
        <div class="grow" style="min-width:0"><div style="font-weight:600;overflow-wrap:anywhere">${esc(g.text)}</div>
          <div class="tiny muted">${OCC_ALL[g.occasion]} · ${g.langs}/6 ngôn ngữ</div>
          <div class="tiny muted">${statLine(g.stats || { shown: 0 })}</div></div>
        <button class="btn sm" data-act="gr-toggle" data-id="${g.id}" data-on="${g.active ? 1 : 0}">${g.active ? 'Đang bật' : 'Đang tắt'}</button>
        <button class="btn sm" data-act="gr-edit" data-id="${g.id}" data-json="${esc(JSON.stringify(g))}">Sửa</button>
        <button class="btn sm danger" data-act="gr-del" data-id="${g.id}" aria-label="Xóa lời chào">Xóa</button></div>`).join('') || '<p class="small muted" style="margin:0">Chưa có lời chào nào.</p>'}</section>`;
  $('#gri-file', body).onchange = async (e) => {
    for (const f of [...e.target.files]) {
      try { const dataUrl = await imageToDataUrl(f, 1200); await api('POST', '/admin/greeting-images', { imageUrl: (await api('POST', '/upload', { dataUrl })).url }); } catch (er) { fail(er); }
    }
    refresh();
  };
}
actions['gri-toggle'] = async (el) => { await api('PATCH', `/admin/greeting-images/${el.dataset.id}`, { active: el.dataset.on !== '1' }); refresh(); };
actions['gri-del'] = async (el) => {
  if (!(await confirmBox('Xóa ảnh này?', 'Ảnh sẽ không còn trong kho.', 'Xóa', true))) return;
  await api('DELETE', `/admin/greeting-images/${el.dataset.id}`); refresh();
};

const selOpts = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${v}</option>`).join('');

// Thêm hoặc sửa một lời chào (draft: nội dung nháp từ AI)
actions['gr-edit'] = (el, pre) => {
  const g = pre || (el?.dataset.json ? JSON.parse(el.dataset.json) : { occasion: 'any', text: '' });
  const m = openModal(`<form id="grf" class="col"><h2>${g.id ? 'Sửa lời chào' : 'Thêm lời chào'}</h2>
    <div class="field"><label for="gr-occ">Dịp</label><select class="input" id="gr-occ">${selOpts(g.occasion === 'afternoon' ? OCC_ALL : OCC, g.occasion)}</select></div>
    <div class="field"><label for="gr-text">Lời chào (viết bằng ngôn ngữ nào cũng được, app tự dịch sang 6 ngôn ngữ)</label><textarea class="input" id="gr-text" rows="4" maxlength="400">${esc(g.text)}</textarea></div>
    <div id="gr-err" class="small" style="color:var(--danger);font-weight:600" role="alert"></div>
    <div class="btns"><button type="button" class="btn" data-close>Hủy</button><button class="btn primary">Lưu</button></div></form>`);
  $('[data-close]', m).onclick = closeModal;
  $('#grf', m).onsubmit = async (e) => {
    e.preventDefault();
    const b = { occasion: $('#gr-occ', m).value, text: $('#gr-text', m).value };
    try {
      if (g.id) await api('PATCH', `/admin/greetings/${g.id}`, b); else await api('POST', '/admin/greetings', b);
      closeModal(); toast('Đã lưu lời chào'); refresh();
    } catch (er) { $('#gr-err', m).textContent = er.message; }
  };
};
actions['gr-toggle'] = async (el) => { await api('PATCH', `/admin/greetings/${el.dataset.id}`, { active: el.dataset.on !== '1' }); refresh(); };
actions['gr-del'] = async (el) => {
  if (!(await confirmBox('Xóa lời chào này?', 'Người dùng sẽ không thấy lời này nữa.', 'Xóa', true))) return;
  await api('DELETE', `/admin/greetings/${el.dataset.id}`); toast('Đã xóa'); refresh();
};

// Tạo bản nháp bằng AI: Admin tick lời muốn giữ, chọn ảnh chung rồi lưu
actions['gr-draft'] = () => {
  const m = openModal(`<form id="grd" class="col"><h2>Tạo lời chào bằng AI</h2>
    <div class="field"><label for="gd-occ">Dịp</label><select class="input" id="gd-occ">${selOpts(OCC, 'morning')}</select></div>
    <div class="field"><label for="gd-tone">Giọng điệu</label><select class="input" id="gd-tone"><option>dễ thương</option><option>ấm áp</option><option>tinh nghịch</option><option>nhẹ nhàng</option></select></div>
    <div class="field"><label for="gd-n">Số lượng</label><input class="input" id="gd-n" type="number" min="1" max="15" value="8"></div>
    <div id="gd-out"></div><div id="gd-err" class="small" style="color:var(--danger);font-weight:600" role="alert"></div>
    <div class="btns"><button type="button" class="btn" data-close>Đóng</button><button type="submit" class="btn primary" id="gd-go">Tạo bản nháp</button></div></form>`);
  $('[data-close]', m).onclick = closeModal;
  $('#grd', m).onsubmit = async (e) => {
    e.preventDefault();
    const go1 = $('#gd-go', m); go1.disabled = true; go1.textContent = 'Đang tạo…'; $('#gd-err', m).textContent = '';
    try {
      const { drafts } = await api('POST', '/admin/greetings/draft', { occasion: $('#gd-occ', m).value, tone: $('#gd-tone', m).value, count: Number($('#gd-n', m).value) });
      $('#gd-out', m).innerHTML = `<div class="small muted">Tick lời muốn giữ, bấm vào chữ để sửa. Lời được lưu ở trạng thái tắt; bật khi muốn dùng.</div>` + drafts.map((d, i) => `<label class="row" style="align-items:flex-start;gap:8px"><input type="checkbox" checked data-i="${i}" style="margin-top:4px"><span contenteditable="true" class="gd-t" style="flex:1;overflow-wrap:anywhere">${esc(d)}</span></label>`).join('') + '<button type="button" class="btn primary" id="gd-save">Lưu các lời đã chọn</button>';
      $('#gd-save', m).onclick = async () => {
        const rows = $$('#gd-out label', m).filter((l) => $('input', l).checked);
        let n = 0;
        for (const l of rows) { try { await api('POST', '/admin/greetings', { occasion: $('#gd-occ', m).value, text: $('.gd-t', l).textContent.trim(), active: false }); n++; } catch (er) { fail(er); } }
        closeModal(); toast(`Đã lưu ${n} lời (đang tắt, bật khi muốn dùng)`); refresh();
      };
    } catch (er) { $('#gd-err', m).textContent = er.message; }
    go1.disabled = false; go1.textContent = 'Tạo lại';
  };
};
