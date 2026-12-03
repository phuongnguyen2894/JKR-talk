// Lời chào khi mở app (từ Ling, Orm hoặc cả hai, kèm ảnh) và tab Quản trị để cấu hình
import { $, $$, esc, api, openModal, closeModal, toast, fail, confirmBox, actions, imageToDataUrl } from './core.js';
import { t } from './i18n.js';

const WHO = { ling: 'Ling', orm: 'Orm', both: 'Ling & Orm' };
const OCC = { any: 'Bất kỳ lúc nào', morning: 'Buổi sáng', noon: 'Buổi trưa', afternoon: 'Buổi chiều', evening: 'Buổi tối', weekend: 'Cuối tuần' };
const HEART = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.1C1 8.6 2.9 5 6.3 5c2 0 3.3 1.1 4.2 2.4h3C14.4 6.1 15.7 5 17.7 5 21.1 5 23 8.6 21.6 11.9 19.5 16.4 12 21 12 21z"/></svg>';
const LAST_KEY = 'jkr_greet_last';
const SLOT_KEY = 'jkr_greet_slot';
// Khung giờ hiện tại (sáng 5-11, trưa 11-14, chiều 14-18, tối 18-5) kèm ngày; 0-5 giờ vẫn tính là tối của hôm trước
function slotNow(d) {
  const h = d.getHours();
  const name = h >= 5 && h < 11 ? 'm' : h >= 11 && h < 14 ? 'n' : h >= 14 && h < 18 ? 'a' : 'e';
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (h < 5 ? 1 : 0));
  return `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}:${name}`;
}

// Người dùng: mỗi lần mở app hiện một lời chào (không làm hỏng việc mở app nếu lỗi)
export async function showGreeting() {
  try {
    const d = new Date();
    // mỗi khung giờ chỉ hiện một lần (ở lần mở app đầu tiên trong khung giờ đó)
    const slot = slotNow(d);
    try { if (localStorage.getItem(SLOT_KEY) === slot) return; } catch { /* bỏ qua */ }
    let last = 0;
    try { last = Number(localStorage.getItem(LAST_KEY)) || 0; } catch { /* bỏ qua */ }
    const { greeting: g } = await api('GET', `/greeting?h=${d.getHours()}&d=${d.getDay()}&not=${last}`);
    if (!g || document.getElementById('modal')) return;
    try { localStorage.setItem(LAST_KEY, String(g.id)); localStorage.setItem(SLOT_KEY, slot); } catch { /* bỏ qua */ }
    const m = openModal(`<div class="greet">
      <div class="greet-pic${g.imageUrl ? '' : ' none'}">${g.imageUrl ? `<img src="${esc(g.imageUrl)}" alt="">` : ''}
        <button type="button" class="greet-x" data-close aria-label="${esc(t('gr.close'))}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="greet-body"><div class="greet-who">${HEART}${esc(WHO[g.who] || 'Ling & Orm')}</div>
        <div class="greet-text">${esc(g.text)}</div>
        <button type="button" class="btn primary" data-close>${esc(t('gr.go'))}</button></div></div>`);
    $('.modal', m).classList.add('greet-modal');
    $$('[data-close]', m).forEach((b) => { b.onclick = closeModal; });
  } catch { /* bỏ qua */ }
}

// ---- Quản trị ----------------------------------------------------------------------------------------------
let ai = false;
const refresh = () => { const b = $('#tabbody'); if (b) adminGreetings(b).catch(fail); };

export async function adminGreetings(body) {
  const r = await api('GET', '/admin/greetings');
  ai = r.ai;
  body.innerHTML = `<section class="card col"><div class="row between"><b>Lời chào khi mở app</b><span class="small muted">${r.greetings.length} lời</span></div>
      <div class="small muted">Mỗi lần mở app, người dùng thấy ngẫu nhiên một lời chào (ưu tiên đúng dịp theo giờ của họ, không lặp lời vừa xem). Lời được tự dịch sang 5 ngôn ngữ còn lại khi lưu.</div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" data-act="gr-draft"${ai ? '' : ' disabled'}>Tạo bằng AI</button><button class="btn" data-act="gr-edit">Thêm thủ công</button></div>
      ${ai ? '' : '<div class="tiny muted">Chưa cấu hình khoá AI nên chưa dùng được Tạo bằng AI.</div>'}</section>
    <section class="card col" style="gap:0">${r.greetings.map((g) => `<div class="row" style="min-height:64px;border-top:1px solid var(--line);padding:8px 0;gap:10px">
        <div class="gr-thumb">${g.imageUrl ? `<img src="${esc(g.imageUrl)}" alt="">` : ''}</div>
        <div class="grow" style="min-width:0"><div style="font-weight:600;overflow-wrap:anywhere">${esc(g.text)}</div>
          <div class="tiny muted">${WHO[g.who]} · ${OCC[g.occasion]} · ${g.langs}/6 ngôn ngữ${g.imageUrl ? '' : ' · chưa có ảnh'}</div></div>
        <button class="btn sm" data-act="gr-toggle" data-id="${g.id}" data-on="${g.active ? 1 : 0}">${g.active ? 'Đang bật' : 'Đang tắt'}</button>
        <button class="btn sm" data-act="gr-edit" data-id="${g.id}" data-json="${esc(JSON.stringify(g))}">Sửa</button>
        <button class="btn sm danger" data-act="gr-del" data-id="${g.id}" aria-label="Xóa lời chào">Xóa</button></div>`).join('') || '<p class="small muted" style="margin:0">Chưa có lời chào nào.</p>'}</section>`;
}

const selOpts = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${v}</option>`).join('');

// Thêm hoặc sửa một lời chào (draft: nội dung nháp từ AI)
actions['gr-edit'] = (el, pre) => {
  const g = pre || (el?.dataset.json ? JSON.parse(el.dataset.json) : { who: 'both', occasion: 'any', text: '', imageUrl: null });
  let img = g.imageUrl || null;
  const m = openModal(`<form id="grf" class="col"><h2>${g.id ? 'Sửa lời chào' : 'Thêm lời chào'}</h2>
    <div class="field"><label for="gr-who">Người gửi</label><select class="input" id="gr-who">${selOpts(WHO, g.who)}</select></div>
    <div class="field"><label for="gr-occ">Dịp</label><select class="input" id="gr-occ">${selOpts(OCC, g.occasion)}</select></div>
    <div class="field"><label for="gr-text">Lời chào (tiếng Việt)</label><textarea class="input" id="gr-text" rows="4" maxlength="400">${esc(g.text)}</textarea></div>
    <div class="field"><label for="gr-file">Ảnh (PNG, JPG hoặc WebP, nên ngang 4:3)</label><input id="gr-file" type="file" accept="image/png,image/jpeg,image/webp"><div id="gr-prev">${img ? `<img src="${esc(img)}" alt="" style="max-width:100%;max-height:160px;border-radius:10px">` : ''}</div></div>
    <div id="gr-err" class="small" style="color:var(--danger);font-weight:600" role="alert"></div>
    <div class="btns"><button type="button" class="btn" data-close>Hủy</button><button class="btn primary">Lưu</button></div></form>`);
  $('[data-close]', m).onclick = closeModal;
  $('#gr-file', m).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const dataUrl = await imageToDataUrl(f, 1200);
      img = (await api('POST', '/upload', { dataUrl })).url;
      $('#gr-prev', m).innerHTML = `<img src="${esc(img)}" alt="" style="max-width:100%;max-height:160px;border-radius:10px">`;
    } catch (er) { $('#gr-err', m).textContent = er.message; }
  };
  $('#grf', m).onsubmit = async (e) => {
    e.preventDefault();
    const b = { who: $('#gr-who', m).value, occasion: $('#gr-occ', m).value, text: $('#gr-text', m).value, imageUrl: img };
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
    <div class="field"><label for="gd-who">Người gửi</label><select class="input" id="gd-who">${selOpts(WHO, 'both')}</select></div>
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
      const { drafts } = await api('POST', '/admin/greetings/draft', { who: $('#gd-who', m).value, occasion: $('#gd-occ', m).value, tone: $('#gd-tone', m).value, count: Number($('#gd-n', m).value) });
      $('#gd-out', m).innerHTML = `<div class="small muted">Tick lời muốn giữ, bấm vào chữ để sửa. Lời được lưu ở trạng thái tắt; thêm ảnh rồi bật.</div>` + drafts.map((d, i) => `<label class="row" style="align-items:flex-start;gap:8px"><input type="checkbox" checked data-i="${i}" style="margin-top:4px"><span contenteditable="true" class="gd-t" style="flex:1;overflow-wrap:anywhere">${esc(d)}</span></label>`).join('') + '<button type="button" class="btn primary" id="gd-save">Lưu các lời đã chọn</button>';
      $('#gd-save', m).onclick = async () => {
        const rows = $$('#gd-out label', m).filter((l) => $('input', l).checked);
        let n = 0;
        for (const l of rows) { try { await api('POST', '/admin/greetings', { who: $('#gd-who', m).value, occasion: $('#gd-occ', m).value, text: $('.gd-t', l).textContent.trim(), active: false }); n++; } catch (er) { fail(er); } }
        closeModal(); toast(`Đã lưu ${n} lời (đang tắt: thêm ảnh ở mục Sửa rồi bật)`); refresh();
      };
    } catch (er) { $('#gd-err', m).textContent = er.message; }
    go1.disabled = false; go1.textContent = 'Tạo lại';
  };
};
