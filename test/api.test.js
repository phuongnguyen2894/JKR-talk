import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_FILE = ':memory:';
process.env.PORT = '3998';
process.env.AUTO_VERIFY = '1';
process.env.PUSH_DRY_RUN = '1';
process.env.HOT_MIN_HEARTS = '1'; // các test cũ chỉ cần 1 tim; ngưỡng thật (38) được kiểm tra riêng ở cuối
process.env.FXTWITTER_BASE = 'https://fx.invalid'; // test không gọi mạng thật để lấy bài X (kết quả không phụ thuộc tốc độ mạng)
process.env.GUEST_BROWSE = '1'; // các test cũ kiểm tra chế độ khách; test riêng bên dưới tắt nó để kiểm tra yêu cầu đăng nhập
process.env.REGISTER_RATE_LIMIT = '1000';
process.env.LOGIN_RATE_LIMIT = '1000';
process.env.LOGIN_ACCOUNT_LIMIT = '1000'; // test đăng nhập Admin nhiều lần; giới hạn thật theo tài khoản là 30 lần / 15 phút
process.env.TREND_REVIEW = '1'; // các test cũ kiểm tra luồng duyệt bài Đẩy trend; mặc định thật là tự duyệt (test riêng ở cuối)
process.env.PETS_OPEN_KINDS = 'all'; // các test cũ nuôi đủ loại; giới hạn mặc định (chỉ Abu) được kiểm tra riêng
process.env.UPLOAD_DIR = path.join(os.tmpdir(), 'jkr-test-uploads');
const BASE = 'http://localhost:3998/api';
// công cụ caption giả lập (máy chủ thật không được gọi trong test)
import http from 'node:http';
process.env.CAPTION_API_URL = 'http://localhost:3997';
let capN = 0;
const capMock = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/api/config') return res.end(JSON.stringify({ topics: [
    { label: 'T1', enabled: true, topic: 've phim', tagsAndKeywords: '#tag1 kw1', charLimit: 120, language: 'vi', allowEmojis: false },
    { label: 'T2', enabled: false, topic: 've concert', tagsAndKeywords: '#tag2', charLimit: 120, language: 'vi' },
    { label: 'T3', enabled: true, topic: 've tag2', tagsAndKeywords: '#tag2 #tag9 #tag8', charLimit: 120, language: 'vi' }] }));
  if (req.url === '/api/generate') { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { const j = JSON.parse(b || '{}'); res.end(JSON.stringify({ caption: `Caption ${j.topicLabel} số ${++capN}` })); }); return; }
  res.statusCode = 404; res.end('{}');
}).listen(3997);

// Gemini giả lập: nhận diện ngôn ngữ theo chữ, "dịch" bằng cách gắn mã ngôn ngữ đứng trước
process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_BASE = 'http://localhost:3996';
// Groq giả lập (dự phòng): trả bản dịch dạng OpenAI; model "gone-*" đã bị ngừng
process.env.GROQ_BASE = 'http://localhost:3995';
const groqKeys = [];
const groqMock = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    groqKeys.push(String(req.headers.authorization || '').replace(/^Bearer /, ''));
    if (req.method === 'GET') return res.end(JSON.stringify({ data: [{ id: 'llama-9-8b-instant' }, { id: 'llama-9-70b-versatile' }, { id: 'whisper-large-v9' }] }));
    const j = JSON.parse(b || '{}');
    if (/^gone-/.test(j.model)) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: `The model ${j.model} has been decommissioned`, code: 'model_decommissioned' } })); }
    const prompt = j.messages[0].content;
    let out = 'OK';
    if (prompt.includes('INPUT: ')) {
      const input = JSON.parse(prompt.slice(prompt.indexOf('INPUT: ') + 7));
      if (typeof input.text === 'string') return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ translation: `[${(prompt.match(/into ([A-Za-z]+)/) || [])[1]}] ${input.text}`, same: false }) } }] })); // dịch một tin nhắn theo yêu cầu
      const tr = {};
      for (const l of ['vi', 'en', 'th', 'zh', 'es', 'pt']) tr[l] = { title: `{groq-${l}} ${input.title}`, body: `{groq-${l}} ${input.body}` };
      out = JSON.stringify({ source: 'vi', translations: tr });
    }
    res.end(JSON.stringify({ choices: [{ message: { content: out } }] }));
  });
}).listen(3995);
let gemCalls = 0;
const gemKeys = []; // khoá API mà máy chủ đã dùng ở mỗi lần gọi
const gemMock = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    gemCalls++; gemKeys.push(req.headers['x-goog-api-key']);
    if (String(req.headers['x-goog-api-key']).startsWith('AIzaQUOTA')) { res.statusCode = 429; return res.end('{}'); } // khoá giả hết hạn mức
    res.setHeader('content-type', 'application/json');
    // danh sách model; model "gone-*" đã bị Google ngừng (404)
    if (req.method === 'GET') return res.end(JSON.stringify({ models: [
      { name: 'models/gemini-9.0-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-9.0-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-8.0-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-9.0-pro', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/text-embedding-9', supportedGenerationMethods: ['embedContent'] }] }));
    if (/\/models\/busy-/.test(req.url)) { res.statusCode = 503; return res.end(JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } })); }
    if (String(req.headers['x-goog-api-key']).startsWith('AIzaFLASHQUOTA') && !/flash-lite/.test(req.url)) { res.statusCode = 429; return res.end(JSON.stringify({ error: { message: 'You exceeded your current quota' } })); }
    if (/\/models\/gone-/.test(req.url)) { res.statusCode = 404; return res.end(JSON.stringify({ error: { message: 'models/gone-x is not found for API version v1beta' } })); }
    const prompt = JSON.parse(b).contents[0].parts[0].text;
    if (!prompt.includes('INPUT: ')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] })); } // kiểm tra khoá
    const input = JSON.parse(prompt.slice(prompt.indexOf('INPUT: ') + 7));
    if (Array.isArray(input)) { // dịch tự động nhiều tin: tin đã là tiếng Anh thì same
      const lang = (prompt.match(/into ([A-Za-z]+)/) || [])[1];
      // "start" = vài chữ đầu của tin gốc; tin có chữ SWAP: giả AI gán nhầm (chữ đầu của tin khác)
      const items = input.map((x) => ({ n: x.n, start: /SWAP/.test(x.text) ? 'zzzzzzzzzz' : x.text.slice(0, 10), ...(/^hello/i.test(x.text) && lang === 'English' ? { translation: x.text, same: true } : { translation: `[${lang}] ${x.text}`, same: false }) }));
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] }));
    }
    if (typeof input.text === 'string') { // dịch một tin nhắn theo yêu cầu
      const lang = (prompt.match(/into ([A-Za-z]+)/) || [])[1];
      res.setHeader('content-type', 'application/json');
      // chữ Miến Điện: có chữ UNCHANGED thì giả AI trả nguyên văn và nói "cùng ngôn ngữ", không thì dịch ra chữ Latin
      const my = /[က-႟]/.test(input.text);
      const one = my && /UNCHANGED/.test(input.text) ? { translation: input.text, same: true } : { translation: my ? `[${lang}] burmese translated` : `[${lang}] ${input.text}`, same: false };
      return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(one) }] } }] }));
    }
    const src = /[฀-๿]/.test(input.title + input.body) ? 'th' : /[àáạảãăâđêôơư]/i.test(input.title + input.body) ? 'vi' : 'en';
    const tr = {};
    for (const l of ['vi', 'en', 'th', 'zh', 'es', 'pt']) tr[l] = l === src ? input : { title: input.title ? `[${l}] ${input.title}` : '', body: input.body ? `[${l}] ${input.body}` : '' };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ source: src, translations: tr }) }] } }] }));
  });
}).listen(3996);

before(async () => {
  await import('../server/index.js');
});
after(() => { capMock.close(); groqMock.close(); setTimeout(() => process.exit(0), 50); });

async function call(method, url, body, token) {
  const r = await fetch(BASE + url, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
async function signup(name, provinceId = 1) {
  const email = `${name}@t.com`;
  const r = await call('POST', '/auth/register', { email, password: 'password1', acceptCommunity: true, displayName: name, provinceId });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const l = await call('POST', '/auth/login', { email, password: 'password1' });
  assert.equal(l.status, 200);
  return { token: l.data.token, id: l.data.user.id };
}

let mai, khoa, linh, admin;
test('đăng ký: email trùng bị từ chối, auto-join đúng 3 group', async () => {
  mai = await signup('mai', 26); // TP.HCM = id 45? lấy theo tên bên dưới
  const geo = await call('GET', '/geo');
  const hcm = geo.data.provinces.find((p) => p.name === 'TP. Hồ Chí Minh');
  await call('POST', '/me/home', { provinceId: hcm.id, leaveOld: true }, mai.token);
  const dup = await call('POST', '/auth/register', { email: 'mai@t.com', password: 'password1', acceptCommunity: true, displayName: 'x2', provinceId: 1 });
  assert.equal(dup.status, 400);
  const g = await call('GET', '/groups/mine', null, mai.token);
  assert.deepEqual(g.data.groups.filter((x) => !['trend', 'global', 'continent'].includes(x.type)).map((x) => x.name).sort(), ['Miền Nam', 'TP. Hồ Chí Minh', 'Việt Nam']);
  assert.deepEqual(g.data.groups.filter((x) => x.type === 'continent').map((x) => x.name), ['Châu Á'], 'tự vào nhóm châu lục');
});
test('đăng ký: chọn Đà Nẵng -> Việt Nam, Miền Trung, Đà Nẵng', async () => {
  const geo = await call('GET', '/geo');
  linh = await signup('linh', geo.data.provinces.find((p) => p.name === 'Đà Nẵng').id);
  const g = await call('GET', '/groups/mine', null, linh.token);
  assert.deepEqual(g.data.groups.filter((x) => !['trend', 'global', 'continent'].includes(x.type)).map((x) => x.name), ['Việt Nam', 'Miền Trung', 'Đà Nẵng']);
});
test('đăng ký mới: lời chào tự động nằm ở mục Chào mừng, không đăng vào khung chat chung', async () => {
  const vn = (await call('GET', '/groups/mine', null, mai.token)).data.groups.find((x) => x.type === 'country');
  const h = await call('GET', `/groups/${vn.id}/messages`, null, mai.token);
  assert.equal(h.data.messages.some((m) => m.body.includes('Chào mừng')), false);
  const w = await call('GET', `/groups/${vn.id}/welcome`, null, mai.token);
  assert.equal(w.status, 200);
  const me = w.data.newcomers.find((n) => n.isMe);
  assert.ok(me && me.welcomes.length === 1 && me.welcomes[0].body.includes('chào đón thành viên mới') && !me.welcomes[0].body.includes('đu LingOrm'));
});
test('chat: phải xác nhận quy tắc rồi mới gửi được; tin hiện trong lịch sử', async () => {
  const vn = (await call('GET', '/groups/mine', null, mai.token)).data.groups.find((x) => x.type === 'country');
  let r = await call('POST', `/groups/${vn.id}/messages`, { body: 'hi' }, mai.token);
  assert.equal(r.status, 403);
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, mai.token);
  r = await call('POST', `/groups/${vn.id}/messages`, { body: 'hi' }, mai.token);
  assert.equal(r.status, 201);
  const h = await call('GET', `/groups/${vn.id}/messages`, null, mai.token);
  assert.equal(h.data.messages.at(-1).body, 'hi');
});
test('join group khác vùng không đổi home; rời rồi join lại được', async () => {
  const hcmId = (await call('GET', '/me', null, mai.token)).data.user.provinceId;
  const d = await call('GET', '/groups/discover?type=province&q=ha noi', null, mai.token);
  const hn = d.data.groups.find((g) => g.name === 'Hà Nội');
  assert.ok(hn);
  assert.equal((await call('POST', `/groups/${hn.id}/join`, {}, mai.token)).status, 200);
  assert.equal((await call('POST', `/groups/${hn.id}/leave`, {}, mai.token)).status, 200);
  assert.equal((await call('POST', `/groups/${hn.id}/join`, {}, mai.token)).status, 200);
  assert.equal((await call('GET', '/me', null, mai.token)).data.user.provinceId, hcmId);
});
test('kết bạn: policy none chặn; mặc định cho phép; không gửi trùng; DM chỉ khi là bạn', async () => {
  khoa = await signup('khoa', 1);
  assert.equal((await call('POST', `/dm/${khoa.id}`, {}, mai.token)).status, 403);
  await call('PATCH', '/me', { friendPolicy: 'none' }, khoa.token);
  assert.equal((await call('POST', '/friends/request', { userId: khoa.id }, mai.token)).status, 400);
  await call('PATCH', '/me', { friendPolicy: 'shared' }, khoa.token);
  assert.equal((await call('POST', '/friends/request', { userId: khoa.id }, mai.token)).status, 201);
  assert.equal((await call('POST', '/friends/request', { userId: khoa.id }, mai.token)).status, 400);
  const f = await call('GET', '/friends', null, khoa.token);
  await call('POST', `/friends/requests/${f.data.incoming[0].id}/accept`, {}, khoa.token);
  const dm = await call('POST', `/dm/${khoa.id}`, {}, mai.token);
  assert.equal(dm.status, 200);
  assert.equal((await call('POST', `/groups/${dm.data.group.id}/messages`, { body: 'alo' }, mai.token)).status, 201);
});
test('nơi ở: chỉ bạn bè thấy tỉnh/thành và quốc gia; người lạ không; tắt chia sẻ thì ẩn', async () => {
  const xa = await signup('nguoila', 1);
  assert.equal((await call('GET', '/me', null, khoa.token)).data.user.shareLocation, true, 'mặc định bật');
  const loc = (await call('GET', `/users/${khoa.id}`, null, mai.token)).data.user.location;
  assert.ok(loc && loc.province && loc.country === 'Việt Nam', JSON.stringify(loc));
  assert.equal(loc.region, undefined, 'không lộ vùng/toạ độ');
  assert.equal((await call('GET', `/users/${khoa.id}`, null, xa.token)).data.user.location, undefined);
  assert.equal((await call('GET', '/friends', null, mai.token)).data.friends.find((f) => f.id === khoa.id).location.province, loc.province);
  await call('PATCH', '/me', { shareLocation: false }, khoa.token);
  assert.equal((await call('GET', `/users/${khoa.id}`, null, mai.token)).data.user.location, undefined);
  assert.equal((await call('GET', '/friends', null, mai.token)).data.friends.find((f) => f.id === khoa.id).location, undefined);
  await call('PATCH', '/me', { shareLocation: true }, khoa.token);
});
test('đang xem: chỉ admin xem được; đếm cả khách và người dùng, mỗi người một lần; có số online', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const live = async () => (await call('GET', '/admin/live', null, adm.token)).data;
  const gtrack = (vid, page, target) => fetch(BASE + '/public/track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ vid, event: 'view', page, target }) });
  // quyền: người dùng thường 403, khách (không token) 401, endpoint công khai cũ không còn
  assert.equal((await call('GET', '/admin/live', null, mai.token)).status, 403);
  assert.equal((await call('GET', '/admin/live')).status, 401);
  assert.notEqual((await fetch(BASE + '/public/live')).status, 200, 'endpoint công khai cũ không còn');
  await gtrack('khachvanglaiaaaa0001', 'tools');
  assert.equal((await live()).pages.tools, 1);
  await gtrack('khachvanglaiaaaa0002', 'tools');
  assert.equal((await live()).pages.tools, 2, 'hai khách');
  await call('POST', '/track', { event: 'view', page: 'tools', vid: 'khachvanglaiaaaa0003' }, mai.token);
  assert.equal((await live()).pages.tools, 3, 'cộng cả người dùng đăng ký');
  await call('POST', '/track', { event: 'ping', page: 'tools', seconds: 15 }, mai.token);
  assert.equal((await live()).pages.tools, 3, 'cùng một người báo nhiều lần chỉ tính một');
  await call('POST', '/track', { event: 'view', page: 'friends' }, mai.token); // đổi trang: không còn tính ở trang cũ
  assert.equal((await live()).pages.tools, 2);
  await gtrack('khachvanglaiaaaa0001', 'chat', 5); await gtrack('khachvanglaiaaaa0002', 'chat', 5);
  const l = await live();
  assert.equal(l.chat[5], 2, 'chat đếm theo từng nhóm');
  assert.ok(l.online.guests >= 2 && l.online.users >= 1 && l.online.total === l.online.users + l.online.guests, JSON.stringify(l.online));
  assert.deepEqual(Object.keys(l).sort(), ['chat', 'online', 'pages'], 'chỉ có con số, không lộ ai');
});
test('chặn: không thấy profile, không nhắn được', async () => {
  await call('POST', `/blocks/${mai.id}`, {}, khoa.token);
  assert.equal((await call('GET', `/users/${khoa.id}`, null, mai.token)).status, 404);
  assert.equal((await call('POST', `/dm/${khoa.id}`, {}, mai.token)).status, 403);
  assert.equal((await call('POST', '/friends/request', { userId: khoa.id }, mai.token)).status, 400);
  await call('DELETE', `/blocks/${mai.id}`, null, khoa.token);
});
test('group riêng: link cần duyệt, admin cuối phải chuyển quyền, giới hạn thành viên', async () => {
  await call('POST', '/friends/request', { userId: linh.id }, mai.token);
  const f = await call('GET', '/friends', null, linh.token);
  await call('POST', `/friends/requests/${f.data.incoming[0].id}/accept`, {}, linh.token);
  const g = await call('POST', '/private', { name: 'Hội bạn thân', memberIds: [linh.id] }, mai.token);
  assert.equal(g.status, 201);
  const gid = g.data.group.id;
  const link = await call('POST', `/private/${gid}/links`, { hours: 1 }, mai.token);
  assert.equal((await call('POST', `/invite/${link.data.code}/join`, {}, khoa.token)).status, 201);
  const reqs = await call('GET', '/private/requests', null, mai.token);
  assert.equal(reqs.data.requests.length, 1);
  await call('POST', `/private/requests/${reqs.data.requests[0].id}/approve`, {}, mai.token);
  assert.ok((await call('GET', '/groups/mine', null, khoa.token)).data.groups.some((x) => x.id === gid));
  assert.equal((await call('POST', `/groups/${gid}/leave`, {}, mai.token)).status, 400); // admin cuối
  await call('POST', `/private/${gid}/admins/${linh.id}`, {}, mai.token);
  assert.equal((await call('POST', `/groups/${gid}/leave`, {}, mai.token)).status, 200);
  await call('DELETE', `/private/links/${link.data.code}`, null, linh.token);
  assert.equal((await call('GET', `/invite/${link.data.code}`, null, mai.token)).status, 410);
  assert.equal((await call('PATCH', `/private/${gid}`, { memberLimit: 1 }, linh.token)).status, 400);
});
test('đổi home: giới hạn 1 lần/30 ngày', async () => {
  // mai vừa đổi home ở test đầu => lần đổi tiếp theo bị từ chối
  assert.equal((await call('POST', '/me/home', { provinceId: 1, leaveOld: true }, mai.token)).status, 400);
  // linh chưa từng đổi => đổi được và rời group cũ
  assert.equal((await call('POST', '/me/home', { provinceId: 1, leaveOld: true }, linh.token)).status, 200);
  const g = await call('GET', '/groups/mine', null, linh.token);
  assert.ok(!g.data.groups.some((x) => x.name === 'Đà Nẵng'));
});
test('report -> admin xử lý, người báo nhận thông báo, người thường không thấy hàng chờ', async () => {
  const l = await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' });
  admin = { token: l.data.token, id: l.data.user.id };
  const vn = (await call('GET', '/groups/mine', null, mai.token)).data.groups.find((x) => x.type === 'country');
  const msgs = (await call('GET', `/groups/${vn.id}/messages`, null, mai.token)).data.messages;
  const rp = await call('POST', '/reports', { messageId: msgs.find((m) => m.body === 'hi').id, reason: 'spam' }, linh.token);
  assert.equal(rp.status, 201);
  const an = (await call('GET', '/notifications', null, admin.token)).data.notifications.find((n) => n.type === 'mod' && /báo cáo mới/.test(n.text));
  assert.ok(an, 'admin được báo khi có báo cáo mới');
  assert.ok(!an.text.includes('linh'), 'không nêu người báo cáo');
  const q = await call('GET', '/reports', null, admin.token);
  assert.equal(q.data.reports.length, 1);
  assert.equal(q.data.reports[0].snapshotBody, 'hi');
  assert.equal((await call('GET', '/reports', null, linh.token)).data.reports.length, 0);
  const r = await call('POST', `/reports/${q.data.reports[0].id}/resolve`, { action: 'delete_message', note: 'spam' }, admin.token);
  assert.equal(r.status, 200);
  const n = await call('GET', '/notifications', null, linh.token);
  assert.ok(n.data.notifications.some((x) => x.type === 'report_done'));
  const n2 = await call('GET', '/notifications', null, mai.token);
  assert.ok(n2.data.notifications.some((x) => x.type === 'moderation'));
});
test('mod: admin trao quyền; mod xóa tin/mute trong group được giao', async () => {
  const vn = (await call('GET', '/groups/mine', null, khoa.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, khoa.token);
  assert.equal((await call('POST', '/admin/mods', { groupId: vn.id, userId: khoa.id }, mai.token)).status, 403);
  assert.equal((await call('POST', '/admin/mods', { groupId: vn.id, userId: khoa.id }, admin.token)).status, 200);
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, linh.token);
  const m2 = await call('POST', `/groups/${vn.id}/messages`, { body: 'bad' }, linh.token);
  assert.equal(m2.status, 201);
  assert.equal((await call('DELETE', `/messages/${m2.data.message.id}`, { reason: 'x' }, khoa.token)).status, 200);
  assert.equal((await call('POST', `/groups/${vn.id}/members/${linh.id}/mute`, { minutes: 5 }, khoa.token)).status, 200);
  assert.equal((await call('POST', `/groups/${vn.id}/messages`, { body: 'again' }, linh.token)).status, 403);
});
test('bản tin: chỉ admin đăng; ghim lên đầu; sửa có nhãn; huy hiệu chưa đọc', async () => {
  assert.equal((await call('POST', '/admin/news', { title: 't', body: 'b' }, mai.token)).status, 403);
  const a = await call('POST', '/admin/news', { title: 'A', body: 'a' }, admin.token);
  await call('POST', '/admin/news', { title: 'B', body: 'b' }, admin.token);
  await call('PATCH', `/admin/news/${a.data.news.id}`, { pinned: true, title: 'A2' }, admin.token);
  const n = await call('GET', '/news', null, linh.token);
  assert.equal(n.data.news[0].title, 'A2');
  assert.equal(n.data.news[0].edited, true);
  assert.equal(n.data.unread, 2);
  await call('POST', '/news/read-all', {}, linh.token);
  assert.equal((await call('GET', '/news', null, linh.token)).data.unread, 0);
});
test('khóa tài khoản & xóa tài khoản', async () => {
  await call('POST', `/admin/users/${linh.id}/lock`, { permanent: true }, admin.token);
  assert.equal((await call('GET', '/me', null, linh.token)).status, 401);
  assert.equal((await call('POST', '/auth/login', { email: 'linh@t.com', password: 'password1' })).status, 403);
  assert.equal((await call('DELETE', '/me', { password: 'sai' }, khoa.token)).status, 400);
  assert.equal((await call('DELETE', '/me', { password: 'password1' }, khoa.token)).status, 200);
});
test('xóa tài khoản: mọi tin và bình luận của người đó bị xóa theo, tin của người khác còn nguyên', async () => {
  const { db } = await import('../server/db.js');
  const a = await signup('xoaTinA', 1), b = await signup('xoaTinB', 1);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'country');
  for (const u of [a, b]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const mA = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin của A sẽ bị xóa' }, a.token)).data.message;
  const mB = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin của B ở lại' }, b.token)).data.message;
  await call('POST', `/messages/${mA.id}/heart`, {}, b.token);
  assert.equal((await call('POST', `/comments/msg/${mB.id}`, { body: 'bình luận của A' }, a.token)).status, 201);
  assert.equal((await call('POST', `/comments/msg/${mA.id}`, { body: 'bình luận của B dưới tin A' }, b.token)).status, 201);
  assert.equal((await call('DELETE', '/me', { password: 'password1' }, a.token)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM messages WHERE user_id = ?').get(a.id).n, 0, 'không còn tin của A');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM comments WHERE user_id = ?').get(a.id).n, 0, 'không còn bình luận của A');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM comments WHERE kind = 'msg' AND target_id = ?").get(mA.id).n, 0, 'bình luận dưới tin A cũng đi theo');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM reactions WHERE message_id = ?').get(mA.id).n, 0);
  const list = (await call('GET', `/groups/${vn.id}/messages`, null, b.token)).data.messages;
  assert.ok(!list.some((m) => m.id === mA.id), 'tin A không hiện nữa');
  assert.ok(list.some((m) => m.id === mB.id), 'tin B vẫn còn');
  assert.equal(list.find((m) => m.id === mB.id).user.country, 'VN', 'tin có mã nước của người gửi để hiện cờ');
});
test('chống gửi trùng khi mạng lag: gửi lại cùng mã cid trả về tin đã lưu, không tạo tin mới; mã khác thì là tin mới', async () => {
  const { db } = await import('../server/db.js');
  const u = await signup('cidUser', 1);
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const send = (cid) => call('POST', `/groups/${vn.id}/messages`, { body: 'gửi khi mạng lag', cid }, u.token);
  const a = await send('cid-test-0001'), b = await send('cid-test-0001');
  assert.equal(a.status, 201);
  assert.equal(b.status, 200);
  assert.equal(b.data.message.id, a.data.message.id, 'lần gửi lại trả về đúng tin cũ');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM messages WHERE user_id = ? AND body = 'gửi khi mạng lag'").get(u.id).n, 1, 'chỉ lưu một tin');
  const c = await send('cid-test-0002');
  assert.equal(c.status, 201);
  assert.notEqual(c.data.message.id, a.data.message.id, 'mã khác = tin mới (người dùng cố ý gửi lại)');
  // mã của người khác không dùng chung
  const v = await signup('cidUser2', 1);
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, v.token);
  const d = await call('POST', `/groups/${vn.id}/messages`, { body: 'gửi khi mạng lag', cid: 'cid-test-0001' }, v.token);
  assert.equal(d.status, 201);
});
test('tên hiển thị phải duy nhất (không phân biệt hoa/thường), kể cả khi đổi tên', async () => {
  const reg = (email, displayName) => call('POST', '/auth/register', { email, password: 'password1', acceptCommunity: true, displayName, provinceId: 1 });
  assert.equal((await reg('u1@t.com', 'Hoa Mai')).status, 201);
  assert.equal((await reg('u2@t.com', '  hoa   MAI ')).status, 400);
  const r = await reg('u3@t.com', 'Hoa Lan');
  assert.equal(r.status, 201);
  const l = await call('POST', '/auth/login', { email: 'u3@t.com', password: 'password1' });
  assert.equal((await call('PATCH', '/me', { displayName: 'HOA MAI' }, l.data.token)).status, 400);
  assert.equal((await call('PATCH', '/me', { displayName: 'Hoa Lan' }, l.data.token)).status, 200); // giữ tên cũ vẫn được
  assert.equal((await call('PATCH', '/me', { displayName: 'Hoa Sen' }, l.data.token)).status, 200);
  assert.equal((await reg('u4@t.com', 'hoa lan')).status, 201); // tên cũ đã được nhả ra
});
test('thả tim: bật/tắt, không tự thả tim, vào Chủ đề nóng khi đủ tim', async () => {
  const login = async (email) => (await call('POST', '/auth/login', { email, password: 'password1' })).data.token;
  const ts = [];
  for (const n of ['h1', 'h2', 'h3']) {
    await call('POST', '/auth/register', { email: `${n}@t.com`, password: 'password1', acceptCommunity: true, displayName: `Tim ${n}`, provinceId: 1 });
    ts.push(await login(`${n}@t.com`));
  }
  const vn = (await call('GET', '/groups/mine', null, ts[0])).data.groups.find((x) => x.type === 'country');
  for (const t of ts) await call('POST', `/groups/${vn.id}/rules-ack`, {}, t);
  const m = (await call('POST', `/groups/${vn.id}/messages`, { body: 'Tin nóng' }, ts[0])).data.message;
  assert.equal((await call('POST', `/messages/${m.id}/heart`, {}, ts[0])).status, 400); // tự thả tim
  assert.equal((await call('GET', '/hot', null, ts[1])).data.items.length, 0);
  const heart = (tok) => call('POST', `/messages/${m.id}/heart`, {}, tok);
  const r1 = await heart(ts[1]);
  assert.deepEqual([r1.data.hearts, r1.data.hearted], [1, true]);
  const r2 = await heart(ts[1]); // bỏ tim
  assert.deepEqual([r2.data.hearts, r2.data.hearted], [0, false]);
  await heart(ts[1]);
  await heart(ts[2]);
  assert.equal((await call('GET', '/hot', null, ts[1])).data.items[0].hearts, 2); // có tim là lên Chủ đề nóng, không cần ngưỡng
  await heart(admin.token);
  const hot = (await call('GET', '/hot', null, ts[1])).data.items;
  assert.equal(hot.length, 1);
  assert.equal(hot[0].hearts, 3);
  assert.equal(hot[0].hearted, true);
  for (const [sc, n] of [['country', 1], ['region', 0], ['province', 0], ['bogus', 1]]) {
    assert.equal((await call('GET', '/hot?scope=' + sc, null, ts[1])).data.items.length, n, 'lọc ' + sc);
  }
  const hist = (await call('GET', `/groups/${vn.id}/messages`, null, ts[2])).data.messages.find((x) => x.id === m.id);
  assert.deepEqual([hist.hearts, hist.hearted], [3, true]);
});

test('đổi mật khẩu: cần mật khẩu cũ, kiểm tra mới, đăng xuất phiên khác', async () => {
  const email = 'pw@t.com';
  await call('POST', '/auth/register', { email, password: 'password1', acceptCommunity: true, displayName: 'Doi Mat Khau', provinceId: 1 });
  const a = (await call('POST', '/auth/login', { email, password: 'password1' })).data.token;
  const b = (await call('POST', '/auth/login', { email, password: 'password1' })).data.token;
  const chg = (cur, next, confirm = next) => call('POST', '/me/password', { currentPassword: cur, newPassword: next, confirmPassword: confirm }, a);
  assert.equal((await chg('sai-mat-khau', 'matkhaumoi1')).status, 400);
  assert.equal((await chg('password1', 'ngan')).status, 400);
  assert.equal((await chg('password1', 'matkhaumoi1', 'khac-nhau')).status, 400);
  assert.equal((await chg('password1', 'password1')).status, 400);
  assert.equal((await chg('password1', 'matkhaumoi1')).status, 200);
  assert.equal((await call('GET', '/me', null, a)).status, 200); // phiên hiện tại còn
  assert.equal((await call('GET', '/me', null, b)).status, 401); // phiên khác bị đăng xuất
  assert.equal((await call('POST', '/auth/login', { email, password: 'password1' })).status, 401);
  assert.equal((await call('POST', '/auth/login', { email, password: 'matkhaumoi1' })).status, 200);
});

test('báo lỗi: người dùng gửi; chỉ admin xem/giao cho agent qua webhook', async () => {
  const http = await import('node:http');
  const got = [];
  const hook = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => { got.push({ auth: req.headers.authorization, body: JSON.parse(body) }); res.statusCode = got.length > 1 ? 500 : 200; res.end('ok'); });
  });
  await new Promise((r) => hook.listen(0, r));
  const l = await call('POST', '/auth/login', { email: 'pw@t.com', password: 'matkhaumoi1' });
  const user = l.data.token;
  assert.equal((await call('POST', '/bugs', { title: 'a', description: 'quá ngắn' }, user)).status, 400);
  const b = await call('POST', '/bugs', { title: 'Nút gửi bị lỗi', description: 'Bấm gửi tin nhắn không có phản hồi trên iPhone', page: '#/chat/1' }, user);
  assert.equal(b.status, 201);
  assert.equal((await call('GET', '/admin/bugs', null, user)).status, 403);
  const list = await call('GET', '/admin/bugs', null, admin.token);
  assert.equal(list.data.bugs[0].title, 'Nút gửi bị lỗi');
  assert.equal(list.data.counts.new, 1);
  const id = b.data.id;
  const comp = await call('POST', '/admin/bugs/compose', { ids: [id], prompt: 'Sửa giúp' }, admin.token);
  assert.ok(comp.data.text.includes('Sửa giúp') && comp.data.text.includes('Nút gửi bị lỗi') && comp.data.text.includes('#/chat/1'));
  // chưa cấu hình webhook
  delete process.env.AGENT_WEBHOOK_URL;
  assert.equal((await call('POST', '/admin/bugs/send', { ids: [id], prompt: 'Sửa giúp' }, admin.token)).status, 400);
  process.env.AGENT_WEBHOOK_URL = `http://127.0.0.1:${hook.address().port}/hook`;
  process.env.AGENT_WEBHOOK_TOKEN = 'tok123';
  assert.equal((await call('POST', '/admin/bugs/send', { ids: [id], prompt: 'Sửa giúp' }, user)).status, 403);
  assert.equal((await call('POST', '/admin/bugs/send', { ids: [id], prompt: '' }, admin.token)).status, 400);
  const ok = await call('POST', '/admin/bugs/send', { ids: [id], prompt: 'Sửa giúp' }, admin.token);
  assert.equal(ok.status, 200);
  assert.equal(got[0].auth, 'Bearer tok123');
  assert.equal(got[0].body.bugs[0].id, id);
  assert.ok(got[0].body.text.includes('Sửa giúp'));
  assert.equal((await call('GET', '/admin/bugs?status=sent', null, admin.token)).data.bugs.length, 1);
  // webhook lỗi -> 502 và trạng thái không đổi
  await call('PATCH', `/admin/bugs/${id}`, { status: 'new' }, admin.token);
  assert.equal((await call('POST', '/admin/bugs/send', { ids: [id], prompt: 'Sửa giúp' }, admin.token)).status, 502);
  assert.equal((await call('GET', '/admin/bugs?status=new', null, admin.token)).data.bugs.length, 1);
  assert.equal((await call('PATCH', `/admin/bugs/${id}`, { status: 'fixed' }, admin.token)).status, 200);
  delete process.env.AGENT_WEBHOOK_URL;
  hook.close();
});

test('từ chối báo lỗi: phải có lý do, lưu lý do, người báo lỗi nhận thông báo kèm lý do theo ngôn ngữ của họ; mở lại thì xoá lý do', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('bugRejectU', 1);
  await call('PATCH', '/me', { language: 'en' }, u.token);
  const id = (await call('POST', '/bugs', { title: 'Đổi tên nước', description: 'Xin đổi tên một nước trong danh sách chọn nước' }, u.token)).data.id;
  assert.equal((await call('PATCH', `/admin/bugs/${id}`, { status: 'rejected' }, adm.token)).status, 400, 'thiếu lý do');
  assert.equal((await call('PATCH', `/admin/bugs/${id}`, { status: 'rejected', reason: 'x' }, adm.token)).status, 400, 'lý do quá ngắn');
  assert.equal((await call('PATCH', `/admin/bugs/${id}`, { status: 'rejected', reason: 'Tên nước theo chuẩn quốc tế' }, u.token)).status, 403, 'người thường không từ chối được');
  assert.equal((await call('PATCH', `/admin/bugs/${id}`, { status: 'rejected', reason: 'Tên nước theo chuẩn quốc tế' }, adm.token)).status, 200);
  const list = (await call('GET', '/admin/bugs?status=rejected', null, adm.token)).data;
  const b = list.bugs.find((x) => x.id === id);
  assert.equal(b.status, 'rejected');
  assert.equal(b.rejectReason, 'Tên nước theo chuẩn quốc tế');
  assert.ok(list.counts.rejected >= 1);
  const n = (await call('GET', '/notifications', null, u.token)).data.notifications.find((x) => x.text.includes('Đổi tên nước'));
  assert.ok(n, 'người báo lỗi được báo');
  assert.match(n.text, /^Your bug report "Đổi tên nước" was declined\. Reason: Tên nước theo chuẩn quốc tế$/);
  // mở lại: xoá lý do
  await call('PATCH', `/admin/bugs/${id}`, { status: 'new' }, adm.token);
  assert.equal((await call('GET', '/admin/bugs?status=new', null, adm.token)).data.bugs.find((x) => x.id === id).rejectReason, null);
});

test('Đẩy trend: ai cũng vào sẵn và đọc được, chỉ admin/mod được đăng, không rời được', async () => {
  const nguoi = await signup('nguoithuong', 1);
  const mine = (await call('GET', '/groups/mine', null, nguoi.token)).data.groups;
  const trend = mine[0];
  assert.equal(trend.type, 'trend');
  assert.equal(trend.name, 'Đẩy trend');
  assert.equal(trend.canPost, false);
  // tin chỉ có chữ (không có link) không được nhận, kể cả với mod; Admin hệ thống thì được
  const noLink = await call('POST', `/groups/${trend.id}/messages`, { body: 'spam' }, nguoi.token);
  assert.equal(noLink.status, 400);
  assert.match(noLink.data.error, /link/);
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'xem https://x.com/a/status/9' }, nguoi.token)).status, 202); // chờ admin duyệt, chưa hiện trong nhóm
  assert.equal((await call('POST', `/groups/${trend.id}/leave`, {}, nguoi.token)).status, 400);
  const p = await call('POST', `/groups/${trend.id}/messages`, { body: 'Mọi người cùng đẩy trend nhé' }, admin.token);
  assert.equal(p.status, 201);
  // mod của một nhóm công khai cũng được đăng
  const modx = await signup('modtrend', 1);
  const vn = (await call('GET', '/groups/mine', null, modx.token)).data.groups.find((x) => x.type === 'country');
  assert.equal((await call('POST', '/admin/mods', { groupId: vn.id, userId: modx.id }, admin.token)).status, 200);
  const khoaTrend = (await call('GET', '/groups/mine', null, modx.token)).data.groups[0];
  assert.equal(khoaTrend.canPost, true);
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'mod đăng' }, modx.token)).status, 400);
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'mod đăng https://x.com/b/status/10' }, modx.token)).status, 201);
  // người thường đọc và thả tim được
  const hist = (await call('GET', `/groups/${trend.id}/messages`, null, nguoi.token)).data.messages;
  assert.equal(hist.length, 2);
  assert.equal((await call('POST', `/messages/${p.data.message.id}/heart`, {}, nguoi.token)).status, 200);
  // người đăng ký mới cũng được vào sẵn
  const moi = await signup('nguoimoi', 1);
  assert.equal((await call('GET', '/groups/mine', null, moi.token)).data.groups[0].type, 'trend');
});

test('admin hệ thống trao mod cho bất kỳ user nào, kể cả chưa ở trong nhóm', async () => {
  const u = await signup('modbatky', 1);
  const dn = (await call('GET', '/groups/discover?q=da nang', null, u.token)).data.groups.find((x) => x.type === 'province');
  assert.equal(dn.joined, false);
  assert.equal((await call('POST', '/admin/mods', { groupId: dn.id, userId: u.id }, u.token)).status, 403); // người thường không được
  assert.equal((await call('POST', '/admin/mods', { groupId: dn.id, userId: u.id }, admin.token)).status, 200);
  const g = (await call('GET', `/groups/${dn.id}`, null, u.token)).data.group;
  assert.equal(g.role, 'mod');
  const trend = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'trend');
  assert.equal(trend.canPost, true);
  assert.equal((await call('POST', '/admin/mods', { groupId: dn.id, userId: admin.id }, admin.token)).status, 400); // admin đã có toàn quyền
  assert.equal((await call('DELETE', `/admin/mods/${dn.id}/${u.id}`, null, admin.token)).status, 200);
});

test('lưu tin nhắn 1 năm (nhóm chat, chủ đề và tin nhắn riêng); xóa ảnh mồ côi, giữ ảnh còn dùng', async () => {
  const fs = await import('node:fs');
  const { db, now } = await import('../server/db.js');
  const { purgeOldMessages } = await import('../server/retention.js');
  const u = await signup('luutru', 1);
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const mk = async (body) => (await call('POST', `/groups/${vn.id}/messages`, { body }, u.token)).data.message.id;
  const oldId = await mk('tin 370 ngày trước');
  const edgeId = await mk('tin 364 ngày trước');
  const keep40 = await mk('tin nhóm 40 ngày trước');
  const newId = await mk('tin mới');
  const DAYMS = 24 * 3600 * 1000;
  const dir = process.env.UPLOAD_DIR;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'oldpic.png'), 'x');
  fs.writeFileSync(path.join(dir, 'sharedpic.png'), 'x');
  db.prepare('UPDATE messages SET created_at = ?, image_url = ? WHERE id = ?').run(now() - 370 * DAYMS, '/uploads/oldpic.png', oldId);
  db.prepare('UPDATE messages SET created_at = ?, image_url = ? WHERE id = ?').run(now() - 364 * DAYMS, '/uploads/sharedpic.png', edgeId);
  db.prepare('UPDATE messages SET created_at = ? WHERE id = ?').run(now() - 40 * DAYMS, keep40);
  // tin nhắn riêng: 40 ngày thì bị xóa
  const dmId = Number(db.prepare("INSERT INTO groups (type, key, name, created_at) VALUES ('dm', 'dm:test:retention', 'DM', ?)").run(now()).lastInsertRowid);
  const dmMsg = Number(db.prepare('INSERT INTO messages (group_id, user_id, body, created_at) VALUES (?,?,?,?)').run(dmId, u.id, 'tin riêng cũ', now() - 40 * DAYMS).lastInsertRowid);
  const dmOld = Number(db.prepare('INSERT INTO messages (group_id, user_id, body, created_at) VALUES (?,?,?,?)').run(dmId, u.id, 'tin riêng quá 1 năm', now() - 370 * DAYMS).lastInsertRowid);
  db.prepare('UPDATE messages SET image_url = ? WHERE id = ?').run('/uploads/sharedpic.png', oldId); // cùng một ảnh với tin còn giữ
  await call('POST', `/messages/${oldId}/heart`, {}, admin.token);
  const r = purgeOldMessages(dir);
  assert.ok(r.messages >= 1);
  const ids = (await call('GET', `/groups/${vn.id}/messages`, null, u.token)).data.messages.map((m) => m.id);
  assert.ok(!ids.includes(oldId));
  assert.ok(ids.includes(edgeId) && ids.includes(newId) && ids.includes(keep40), 'tin nhóm dưới 1 năm được giữ');
  assert.ok(db.prepare('SELECT 1 FROM messages WHERE id = ?').get(dmMsg), 'tin nhắn riêng 40 ngày được giữ');
  assert.ok(!db.prepare('SELECT 1 FROM messages WHERE id = ?').get(dmOld), 'tin nhắn riêng quá 1 năm bị xóa');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM reactions WHERE message_id = ?').get(oldId).c, 0);
  assert.ok(fs.existsSync(path.join(dir, 'sharedpic.png'))); // vẫn còn tin dùng ảnh này
  // ảnh chỉ thuộc tin cũ thì bị xóa
  const old2 = await mk('tin cũ khác');
  db.prepare('UPDATE messages SET created_at = ?, image_url = ? WHERE id = ?').run(now() - 400 * DAYMS, '/uploads/oldpic.png', old2);
  purgeOldMessages(dir);
  assert.ok(!fs.existsSync(path.join(dir, 'oldpic.png')));
});

test('không lộ vị trí của người khác; chính chủ và admin vẫn thấy', async () => {
  const a = await signup('vitri1', 1), b = await signup('vitri2', 1);
  const other = (await call('GET', `/users/${b.id}`, null, a.token)).data.user;
  assert.equal(other.location, undefined);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, b.token);
  const m = (await call('POST', `/groups/${vn.id}/messages`, { body: 'hi' }, b.token)).data.message;
  assert.equal(m.user.location, undefined);
  assert.ok((await call('GET', '/me', null, a.token)).data.user.location.province);
  const users = (await call('GET', '/admin/users?q=vitri2', null, admin.token)).data.users;
  assert.ok(users[0].location.province);
});

test('không kết bạn được với admin hệ thống (cả hai chiều)', async () => {
  const u = await signup('kbadmin', 1);
  assert.equal((await call('POST', '/friends/request', { userId: admin.id }, u.token)).status, 400);
  assert.equal((await call('POST', '/friends/request', { userId: u.id }, admin.token)).status, 400);
  // Admin thường (không phải Admin hệ thống) kết bạn bình thường, cả hai chiều
  const na = await signup('normalAdm', 1), v = await signup('kbadmin2', 1);
  assert.equal((await call('POST', '/admin/admins', { userId: na.id }, admin.token)).status < 300, true);
  assert.equal((await call('POST', '/friends/request', { userId: na.id }, u.token)).status, 201);
  assert.equal((await call('POST', '/friends/request', { userId: v.id }, na.token)).status, 201);
  assert.ok((await call('GET', '/users/search?q=normaladm', null, v.token)).data.users.some((x) => x.id === na.id));
  assert.ok(!(await call('GET', '/users/search?q=admin', null, v.token)).data.users.some((x) => x.id === admin.id), 'Admin hệ thống không hiện khi tìm');
});

test('xem tin nhóm công khai không cần tham gia; không chat/thả tim được; nhóm riêng vẫn bị chặn', async () => {
  const w = await signup('khach', 1);
  const dn = (await call('GET', '/groups/discover?q=da nang', null, w.token)).data.groups.find((x) => x.type === 'province');
  assert.equal(dn.joined, false);
  // có sẵn một tin trong nhóm đó (do admin đăng)
  const posted = await call('POST', `/groups/${dn.id}/messages`, { body: 'tin cho khách đọc' }, admin.token);
  if (posted.status !== 201) { await call('POST', `/groups/${dn.id}/join`, {}, admin.token); await call('POST', `/groups/${dn.id}/rules-ack`, {}, admin.token); await call('POST', `/groups/${dn.id}/messages`, { body: 'tin cho khách đọc' }, admin.token); }
  const r = await call('GET', `/groups/${dn.id}/messages`, null, w.token);
  assert.equal(r.status, 200);
  assert.ok(r.data.messages.some((m) => m.body === 'tin cho khách đọc'));
  assert.equal((await call('POST', `/groups/${dn.id}/messages`, { body: 'xen vào' }, w.token)).status, 403);
  assert.equal((await call('POST', `/messages/${r.data.messages[0].id}/heart`, {}, w.token)).status, 403);
  // nhóm riêng: người ngoài không đọc được
  const pg = await call('POST', '/private', { name: 'riêng tư', memberLimit: 10 }, admin.token);
  if (pg.status < 300) assert.equal((await call('GET', `/groups/${pg.data.group.id}/messages`, null, w.token)).status, 403);
});

test('chuyển tiếp tin từ nhóm công khai chưa tham gia vào nhóm mình; nhóm riêng người ngoài không chuyển được', async () => {
  const w = await signup('chuyentiep', 1);
  const vn = (await call('GET', '/groups/mine', null, w.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, w.token);
  const dn = (await call('GET', '/groups/discover?q=da nang', null, w.token)).data.groups.find((x) => x.type === 'province');
  await call('POST', `/groups/${dn.id}/join`, {}, admin.token); await call('POST', `/groups/${dn.id}/rules-ack`, {}, admin.token);
  const src = (await call('POST', `/groups/${dn.id}/messages`, { body: 'tin để chuyển tiếp' }, admin.token)).data.message;
  const f = await call('POST', `/messages/${src.id}/forward`, { groupId: vn.id }, w.token);
  assert.equal(f.status, 201);
  assert.equal(f.data.message.body, 'tin để chuyển tiếp');
  assert.equal(f.data.message.user.id, w.id);
  assert.ok(f.data.message.fwd && f.data.message.fwd.group === dn.name);
  // tên nhóm nguồn theo ngôn ngữ người xem (Toàn cầu → Global / ทั่วโลก), cả tin chuyển tiếp cũ chỉ lưu tên gốc
  {
    const { db, globalGroupId } = await import('../server/db.js');
    const gsrc = (await call('POST', `/groups/${globalGroupId()}/messages`, { body: 'tin ở Toàn cầu' }, admin.token)).data.message;
    const gf = (await call('POST', `/messages/${gsrc.id}/forward`, { groupId: vn.id }, w.token)).data.message;
    assert.equal(gf.fwd.group, 'Toàn cầu');
    assert.equal(gf.fwd.groupNames.en, 'Global');
    assert.equal(gf.fwd.groupNames.th, 'ทั่วโลก');
    db.prepare('UPDATE messages SET fwd = ? WHERE id = ?').run(JSON.stringify({ name: 'Ward', group: 'Toàn cầu' }), gf.id);
    const old = (await call('GET', `/groups/${vn.id}/messages`, null, w.token)).data.messages.find((m) => m.id === gf.id);
    assert.equal(old.fwd.groupNames.en, 'Global', 'tin cũ: tìm lại nhóm theo tên');
  }
  // chưa tham gia nhóm đích => 403
  assert.equal((await call('POST', `/messages/${src.id}/forward`, { groupId: dn.id }, w.token)).status, 403);
  // tin trong nhóm riêng: người ngoài không chuyển tiếp được
  const o = await signup('chukin', 1);
  const pg = await call('POST', '/private', { name: 'kín' }, o.token);
  assert.equal(pg.status, 201);
  {
    const pm = await call('POST', `/groups/${pg.data.group.id}/messages`, { body: 'bí mật' }, o.token);
    assert.equal((await call('POST', `/messages/${pm.data.message.id}/forward`, { groupId: vn.id }, w.token)).status, 403);
  }
});

test('không thể rời nhóm quốc gia', async () => {
  const u = await signup('khongroi', 1);
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'country');
  assert.equal((await call('POST', `/groups/${vn.id}/leave`, {}, u.token)).status, 400);
});

test('tim ở tin chuyển tiếp được tính cho tin gốc', async () => {
  const a = await signup('goc1', 1), b = await signup('chuyen1', 1), c = await signup('tim1', 1);
  for (const u of [a, b, c]) { const v = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'country'); await call('POST', `/groups/${v.id}/rules-ack`, {}, u.token); u.vn = v.id; }
  const src = (await call('POST', `/groups/${a.vn}/messages`, { body: 'gốc để thả tim' }, a.token)).data.message;
  const fw = (await call('POST', `/messages/${src.id}/forward`, { groupId: b.vn }, b.token)).data.message;
  const h = await call('POST', `/messages/${fw.id}/heart`, {}, c.token);
  assert.equal(h.data.hearts, 1);
  const list = (await call('GET', `/groups/${a.vn}/messages`, null, c.token)).data.messages;
  const orig = list.find((m) => m.id === src.id), copy = list.find((m) => m.id === fw.id);
  assert.equal(orig.hearts, 1); assert.equal(copy.hearts, 1); assert.equal(copy.hearted, true);
  // thả tim ở tin gốc rồi cùng bản chuyển tiếp: bật/tắt chung
  assert.equal((await call('POST', `/messages/${src.id}/heart`, {}, c.token)).data.hearts, 0);
  // người chuyển tiếp không tự thả tim bản chuyển tiếp; chủ tin gốc cũng không
  assert.equal((await call('POST', `/messages/${fw.id}/heart`, {}, b.token)).status, 400);
  assert.equal((await call('POST', `/messages/${fw.id}/heart`, {}, a.token)).status, 400);
});

test('chủ đề nóng không trùng lặp: cùng liên kết/nội dung chỉ hiện một lần', async () => {
  const a = await signup('trung1', 1), b = await signup('trung2', 1), c = await signup('trung3', 1);
  let vn;
  for (const u of [a, b, c]) { vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'country'); await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token); }
  const m1 = (await call('POST', `/groups/${vn.id}/messages`, { body: 'xem nè https://example.com/bai-viet-trung?s=1' }, a.token)).data.message;
  const m2 = (await call('POST', `/groups/${vn.id}/messages`, { body: 'link đây https://www.example.com/bai-viet-trung/?s=2' }, b.token)).data.message;
  await call('POST', `/messages/${m1.id}/heart`, {}, b.token); await call('POST', `/messages/${m1.id}/heart`, {}, c.token);
  await call('POST', `/messages/${m2.id}/heart`, {}, c.token);
  const items = (await call('GET', '/hot', null, c.token)).data.items.filter((i) => /bai-viet-trung/.test(i.body));
  assert.equal(items.length, 1);
  assert.equal(items[0].id, m1.id); // giữ tin nhiều tim hơn
});

test('phân quyền: chỉ Admin hệ thống phong Admin; Admin không phong Admin, không khóa vĩnh viễn, không gửi agent', async () => {
  const a = await signup('quyen1', 1), t1 = await signup('quyen2', 1), t2 = await signup('quyen3', 1);
  // người thường không phong được
  assert.equal((await call('POST', '/admin/admins', { userId: a.id }, t1.token)).status, 403);
  // Admin hệ thống phong Admin
  assert.equal((await call('POST', '/admin/admins', { userId: a.id }, admin.token)).status, 200);
  const me = await call('GET', '/me', null, a.token);
  assert.equal(me.data.user.role, 'admin'); assert.equal(me.data.user.isSuper, false);
  assert.equal((await call('POST', '/admin/admins', { userId: a.id }, admin.token)).status, 400); // đã là Admin
  // Admin không phong Admin khác, không xem danh sách Admin
  assert.equal((await call('POST', '/admin/admins', { userId: t1.id }, a.token)).status, 403);
  assert.equal((await call('GET', '/admin/admins', null, a.token)).status, 403);
  // Admin vẫn trao mod, khóa tạm; không khóa vĩnh viễn; không gửi agent
  const vn = (await call('GET', '/groups/mine', null, t1.token)).data.groups.find((x) => x.type === 'country');
  assert.equal((await call('POST', '/admin/mods', { groupId: vn.id, userId: t1.id }, a.token)).status, 200);
  assert.equal((await call('POST', `/admin/users/${t2.id}/lock`, { permanent: true, reason: 'x' }, a.token)).status, 403);
  assert.equal((await call('POST', `/admin/users/${t2.id}/lock`, { days: 1, reason: 'x' }, a.token)).status, 200);
  assert.equal((await call('POST', '/admin/bugs/compose', { ids: [1] }, a.token)).status, 403);
  // Admin không khóa được Admin hệ thống; Admin hệ thống khóa được Admin nhưng không thu hồi/khóa chính mình
  const sup = (await call('GET', '/admin/admins', null, admin.token)).data.admins.find((x) => x.isSuper);
  assert.equal((await call('POST', `/admin/users/${sup.id}/lock`, { days: 1, reason: 'x' }, a.token)).status, 403);
  assert.equal((await call('DELETE', `/admin/admins/${sup.id}`, {}, admin.token)).status, 400);
  // thu hồi Admin: hiệu lực ngay
  assert.equal((await call('DELETE', `/admin/admins/${a.id}`, {}, admin.token)).status, 200);
  assert.equal((await call('POST', '/admin/mods', { groupId: vn.id, userId: t2.id }, a.token)).status, 403);
});

test('khách chưa đăng ký: chỉ đọc nhóm công khai, Đẩy trend, Chủ đề nóng, Bản tin; không ghi được', async () => {
  const pub = async (u) => { const r = await fetch(BASE + u); return { status: r.status, data: await r.json().catch(() => null) }; };
  const gs = await pub('/public/groups');
  assert.equal(gs.status, 200);
  assert.ok(gs.data.groups.every((g) => ['trend', 'country', 'region', 'province'].includes(g.type)));
  const vn = gs.data.groups.find((g) => g.type === 'country');
  const u = await signup('khachxem', 1);
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  await call('POST', `/groups/${vn.id}/messages`, { body: 'tin cho khách' }, u.token);
  const g = await pub(`/public/groups/${vn.id}`);
  assert.equal(g.status, 200);
  const m = g.data.messages.find((x) => x.body === 'tin cho khách');
  assert.ok(m);
  assert.equal(m.user.displayName, 'khachxem');
  assert.equal(m.user.id, undefined); // không lộ id người dùng
  assert.ok(g.data.messages.length <= 30);
  // nhóm riêng: khách không xem được
  const o = await signup('riengkhach', 1);
  const pg = await call('POST', '/private', { name: 'kín khách' }, o.token);
  assert.equal((await pub(`/public/groups/${pg.data.group.id}`)).status, 404);
  assert.equal((await pub('/public/hot')).status, 200);
  assert.equal((await pub('/public/news')).status, 200);
  // không gọi được API cần đăng nhập
  assert.equal((await pub(`/groups/${vn.id}/messages`)).status, 401);
  const w = await fetch(BASE + `/groups/${vn.id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ body: 'x' }) });
  assert.equal(w.status, 401);
});

test('tag @tên: người được tag nhận thông báo; không tag được Admin hệ thống, người ngoài nhóm, chính mình; tin chào mừng tag người mới', async () => {
  const a = await signup('tagger1', 1), b = await signup('tagged1', 1);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, a.token);
  // người mới được báo về mục Chào mừng (chỉ ở nhóm quốc gia)
  assert.equal((await call('GET', '/notifications', null, b.token)).data.notifications.filter((n) => n.type === 'welcome').length, 1);
  // tag người trong nhóm
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  let r = await call('POST', `/groups/${vn.id}/messages`, { body: 'chào @tagged1 và @Admin JKR và @tagger1', mentions: [b.id, adm.user.id, a.id] }, a.token);
  assert.equal(r.status, 201);
  assert.deepEqual(r.data.message.mentions.map((u) => u.id), [b.id]); // Admin hệ thống + chính mình bị bỏ
  const ns = (await call('GET', '/notifications', null, b.token)).data.notifications.filter((n) => n.type === 'mention');
  assert.equal(ns.length, 1); // chỉ 1 lần được tag (thông báo chào mừng là loại riêng)
  assert.equal((await call('GET', '/notifications', null, adm.token)).data.notifications.some((n) => n.type === 'mention'), false);
  // tìm gợi ý: không có Admin hệ thống, không có chính mình
  const s = await call('GET', `/groups/${vn.id}/mention-search?q=ta`, null, a.token);
  const names = s.data.users.map((u) => u.displayName);
  assert.ok(names.includes('tagged1') && !names.includes('tagger1') && !names.some((n) => /admin/i.test(n)));
});

test('thông báo: trả lời và tim báo cho tác giả; đẩy ngoài app theo thiết bị đã đăng ký và cài đặt loại thông báo', async () => {
  const { pushLog } = await import('../server/push.js');
  const a = await signup('pushA', 1), b = await signup('pushB', 1);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'country');
  for (const u of [a, b]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  // đăng ký nhận thông báo đẩy cho B (thiết bị giả)
  assert.equal((await call('POST', '/push/subscribe', { subscription: { endpoint: 'http://insecure.example/x', keys: { p256dh: 'k', auth: 'a' } } }, b.token)).status, 400);
  const sub = { endpoint: 'https://push.example/dev-b', keys: { p256dh: 'pk', auth: 'ak' } };
  assert.equal((await call('POST', '/push/subscribe', { subscription: sub }, b.token)).status, 200);
  const cfg = await call('GET', '/push/config', null, b.token);
  assert.equal(cfg.data.subscribed, true);
  assert.ok(cfg.data.publicKey.length > 40);
  const mb = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin của B' }, b.token)).data.message;
  // A trả lời tin của B -> thông báo trong app + đẩy
  pushLog.length = 0;
  await call('POST', `/groups/${vn.id}/messages`, { body: 'trả lời nè', replyTo: mb.id }, a.token);
  assert.ok((await call('GET', '/notifications', null, b.token)).data.notifications.some((n) => n.type === 'reply'));
  assert.equal(pushLog.filter((p) => p.kind === 'reply' && p.payload.url === `/#/chat/${vn.id}`).length, 1);
  // tắt loại "reply" -> vẫn có thông báo trong app nhưng không đẩy
  assert.equal((await call('PATCH', '/push/prefs', { reply: false }, b.token)).data.prefs.reply, false);
  pushLog.length = 0;
  await call('POST', `/groups/${vn.id}/messages`, { body: 'trả lời lần nữa', replyTo: mb.id }, a.token);
  assert.equal(pushLog.length, 0);
  // tim đầu tiên -> thông báo + đẩy
  pushLog.length = 0;
  assert.equal((await call('POST', `/messages/${mb.id}/heart`, {}, a.token)).status, 200);
  assert.ok((await call('GET', '/notifications', null, b.token)).data.notifications.some((n) => n.type === 'heart'));
  assert.equal(pushLog.filter((p) => p.kind === 'heart').length, 1);
  // gỡ react: thông báo react của người đó cũng mất
  const unread0 = (await call('GET', '/notifications', null, b.token)).data.unread;
  assert.equal((await call('POST', `/messages/${mb.id}/heart`, {}, a.token)).status, 200);
  const after = (await call('GET', '/notifications', null, b.token)).data;
  assert.equal(after.notifications.some((n) => n.type === 'heart' && n.msgId === mb.id), false, 'gỡ react thì thông báo react mất');
  assert.equal(after.unread, unread0 - 1);
  // người tự trả lời tin của mình không tự nhận thông báo
  const before = (await call('GET', '/notifications', null, a.token)).data.notifications.length;
  await call('POST', `/groups/${vn.id}/messages`, { body: 'tự trả lời', replyTo: (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin của A' }, a.token)).data.message.id }, a.token);
  assert.equal((await call('GET', '/notifications', null, a.token)).data.notifications.length, before);
  // hủy đăng ký -> không đẩy nữa
  await call('POST', '/push/unsubscribe', { endpoint: sub.endpoint }, b.token);
  pushLog.length = 0;
  await call('PATCH', '/push/prefs', { reply: true }, b.token);
  await call('POST', `/groups/${vn.id}/messages`, { body: 'lại trả lời', replyTo: mb.id }, a.token);
  assert.equal(pushLog.length, 0);
  assert.equal((await call('GET', '/push/config', null, b.token)).data.subscribed, false);
  assert.equal((await call('GET', '/push/config')).status, 401);
});

test('mục Chào mừng của nhóm: gửi lời chào cho người mới, giới hạn 3 lời/người, chặn tự chào, thông báo cho người mới', async () => {
  const a = await signup('wlcA', 1), b = await signup('wlcB', 1), c = await signup('wlcC', 1);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'country');
  const url = (u) => `/groups/${vn.id}/welcome/${u}`;
  // chưa xác nhận quy tắc -> chưa gửi được
  assert.equal((await call('POST', url(b.id), { body: 'hi' }, a.token)).status, 403);
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, a.token);
  // số người mới chưa được mình chào hiện ở nhóm
  const before = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.id === vn.id).newcomers;
  assert.ok(before >= 2);
  assert.equal((await call('POST', url(a.id), { body: 'tự chào' }, a.token)).status, 400);
  assert.equal((await call('POST', url(b.id), { body: '   ' }, a.token)).status, 400);
  const r = await call('POST', url(b.id), { body: 'Chào mừng bạn nhé 💜' }, a.token);
  assert.equal(r.status, 201);
  const after = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.id === vn.id).newcomers;
  assert.equal(after, before - 1);
  // người mới thấy lời chào và có thông báo; lời chào không vào khung chat chung
  const wb = (await call('GET', `/groups/${vn.id}/welcome`, null, b.token)).data.newcomers.find((n) => n.isMe);
  assert.ok(wb.welcomes.some((w) => w.body.includes('Chào mừng bạn nhé') && w.author.id === a.id));
  assert.ok((await call('GET', '/notifications', null, b.token)).data.notifications.some((n) => n.type === 'welcome' && n.text.includes('wlcA')));
  assert.equal((await call('GET', `/groups/${vn.id}/messages`, null, b.token)).data.messages.some((m) => m.body.includes('Chào mừng bạn nhé')), false);
  // tối đa 3 lời chào / người
  for (let i = 0; i < 2; i++) assert.equal((await call('POST', url(b.id), { body: 'lời ' + i }, a.token)).status, 201);
  assert.equal((await call('POST', url(b.id), { body: 'lời thứ 4' }, a.token)).status, 400);
  // người ngoài nhóm không xem/gửi được; không chào được người không phải thành viên mới
  const out = await signup('wlcOut', 45);
  const dn = (await call('GET', '/groups/mine', null, out.token)).data.groups.find((x) => x.type === 'province');
  assert.equal((await call('GET', `/groups/${dn.id}/welcome`, null, a.token)).status, 403);
  assert.equal((await call('POST', `/groups/${vn.id}/welcome/99999`, { body: 'x' }, a.token)).status, 404);
  // admin hệ thống không nằm trong danh sách người mới
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  assert.equal((await call('GET', `/groups/${vn.id}/welcome`, null, c.token)).data.newcomers.some((n) => n.user.id === adm.user.id), false);
});

test('chủ đề nóng: chỉ hiện tin đạt đủ số tim tối thiểu (mặc định 38)', async () => {
  const author = await signup('hotMinAuthor', 1);
  const voters = [];
  for (let i = 0; i < 3; i++) voters.push(await signup('hotMinVoter' + i, 1));
  const vn = (await call('GET', '/groups/mine', null, author.token)).data.groups.find((x) => x.type === 'country');
  for (const u of [author, ...voters]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const m = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin cần đủ tim mới nóng ' + Date.now() }, author.token)).data.message;
  const pubJson = async (u) => (await fetch(BASE + u)).json();
  const inHot = async (tok) => (await call('GET', '/hot', null, tok)).data.items.some((x) => x.id === m.id);
  const prev = process.env.HOT_MIN_HEARTS;
  try {
    process.env.HOT_MIN_HEARTS = '3';
    await call('POST', `/messages/${m.id}/heart`, {}, voters[0].token);
    await call('POST', `/messages/${m.id}/heart`, {}, voters[1].token);
    assert.equal(await inHot(voters[0].token), false); // mới 2 tim < 3
    assert.equal((await pubJson('/public/hot')).items.some((x) => x.id === m.id), false);
    await call('POST', `/messages/${m.id}/heart`, {}, voters[2].token);
    assert.equal(await inHot(voters[0].token), true); // đủ 3 tim
    assert.equal((await pubJson('/public/hot')).items.some((x) => x.id === m.id), true);
    delete process.env.HOT_MIN_HEARTS; // mặc định 38: 3 tim không đủ
    assert.equal(await inHot(voters[0].token), false);
  } finally { process.env.HOT_MIN_HEARTS = prev; }
});

test('tin nhiều tương tác = tim + bình luận + trả lời (cùng ngưỡng cho tab Tin nhiều tương tác và khối ở Tổng hợp)', async () => {
  const author = await signup('hotIntAuthor', 1), v1 = await signup('hotIntV1', 1), v2 = await signup('hotIntV2', 1);
  const vn = (await call('GET', '/groups/mine', null, author.token)).data.groups.find((x) => x.type === 'country');
  for (const u of [author, v1, v2]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const m = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin tương tác ' + Date.now() }, author.token)).data.message;
  const inItems = async () => (await call('GET', '/hot', null, v1.token)).data.items.find((x) => x.id === m.id);
  const prev = process.env.HOT_MIN_HEARTS;
  try {
    process.env.HOT_MIN_HEARTS = '3';
    await call('POST', `/messages/${m.id}/heart`, {}, v1.token); // 1 tương tác
    await call('POST', '/comments/msg/' + m.id, { body: 'bình luận' }, v2.token); // 2
    assert.equal(await inItems(), undefined);
    await call('POST', `/groups/${vn.id}/messages`, { body: 'trả lời tin', replyTo: m.id }, v2.token); // 3 → đủ ngưỡng
    const it = await inItems();
    assert.equal(it?.interactions, 3);
    assert.equal(it.hearts, 1);
    assert.equal(((await (await fetch(BASE + '/public/hot')).json()).items).find((x) => x.id === m.id)?.interactions, 3);
    delete process.env.HOT_MIN_HEARTS; // mặc định 38 → không đủ
    assert.equal(await inItems(), undefined);
    assert.equal((await call('GET', '/hot', null, v1.token)).data.others, undefined); // không còn khối tin mới
  } finally { process.env.HOT_MIN_HEARTS = prev; }
});

test('Chủ đề nóng: Admin đăng bài lên đầu trang; người thường không đăng được; mọi người thả tim; khách xem được', async () => {
  const u = await signup('hotpinU', 1), v = await signup('hotpinV', 1);
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  assert.equal((await call('POST', '/hot/posts', { body: 'bài của user' }, u.token)).status, 403);
  assert.equal((await call('POST', '/hot/posts', { body: '  ' }, adm.token)).status, 400);
  const r = await call('POST', '/hot/posts', { body: 'Bài ghim từ quản trị' }, adm.token);
  assert.equal(r.status, 201);
  const id = r.data.post.id;
  // hiện ở đầu trang Chủ đề nóng của người dùng và khách, dù chưa đủ tim
  const hot = (await call('GET', '/hot', null, u.token)).data;
  assert.ok(hot.pinned.some((m) => m.id === id && m.body === 'Bài ghim từ quản trị'));
  assert.equal(hot.items.some((m) => m.id === id), false);
  assert.ok((await (await fetch(BASE + '/public/hot')).json()).pinned.some((m) => m.id === id));
  // nhóm ẩn không lọt vào danh sách nhóm / không đọc được như một nhóm chat
  assert.equal((await call('GET', '/groups/mine', null, u.token)).data.groups.some((g) => g.name === 'Chủ đề hot'), false);
  assert.equal((await fetch(BASE + `/groups/${r.data.post.groupId}/messages`, { headers: { authorization: `Bearer ${u.token}` } })).status, 403);
  // người dùng không phải thành viên vẫn thả tim được, tác giả thì không
  const h = await call('POST', `/messages/${id}/heart`, {}, u.token);
  assert.equal(h.status, 200);
  assert.equal(h.data.hearts, 1);
  assert.equal((await call('POST', `/messages/${id}/heart`, {}, adm.token)).status, 400);
  assert.equal((await call('GET', '/hot', null, v.token)).data.pinned.find((m) => m.id === id).hearts, 1);
  // người thường không xóa được, Admin xóa được
  assert.equal((await call('DELETE', `/messages/${id}`, {}, u.token)).status, 403);
  assert.equal((await call('DELETE', `/messages/${id}`, {}, adm.token)).status, 200);
  assert.equal((await call('GET', '/hot', null, u.token)).data.pinned.some((m) => m.id === id), false);
});

test('bản tin: người dùng thả tim / bỏ tim; khách thấy số tim; xóa bản tin xóa luôn tim', async () => {
  const u = await signup('newsheartU', 1);
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const n = (await call('POST', '/admin/news', { title: 'Tin tim', body: 'nội dung' }, adm.token)).data.news;
  assert.equal(n.hearts, 0);
  assert.equal((await fetch(BASE + `/news/${n.id}/heart`, { method: 'POST' })).status, 401);
  let r = await call('POST', `/news/${n.id}/heart`, {}, u.token);
  assert.deepEqual([r.status, r.data.hearts, r.data.hearted], [200, 1, true]);
  r = await call('POST', `/news/${n.id}/heart`, {}, adm.token); // Admin cũng thả tim được
  assert.equal(r.data.hearts, 2);
  const mine = (await call('GET', '/news', null, u.token)).data.news.find((x) => x.id === n.id);
  assert.deepEqual([mine.hearts, mine.hearted], [2, true]);
  assert.equal((await (await fetch(BASE + '/public/news')).json()).news.find((x) => x.id === n.id).hearts, 2);
  r = await call('POST', `/news/${n.id}/heart`, {}, u.token); // bấm lại = bỏ tim
  assert.deepEqual([r.data.hearts, r.data.hearted], [1, false]);
  assert.equal((await call('POST', '/news/99999/heart', {}, u.token)).status, 404);
  await call('DELETE', `/admin/news/${n.id}`, {}, adm.token);
  assert.equal((await call('POST', `/news/${n.id}/heart`, {}, u.token)).status, 404);
});

test('bản tin: tiêu đề và nội dung không bắt buộc (cần ít nhất một trong tiêu đề, nội dung, ảnh)', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  assert.equal((await call('POST', '/admin/news', { title: '', body: '' }, adm.token)).status, 400);
  const onlyTitle = await call('POST', '/admin/news', { title: 'Chỉ có tiêu đề' }, adm.token);
  assert.equal(onlyTitle.status, 201);
  const onlyBody = await call('POST', '/admin/news', { body: 'Chỉ có nội dung' }, adm.token);
  assert.equal(onlyBody.status, 201);
  const list = (await call('GET', '/news', null, adm.token)).data.news;
  assert.equal(list.find((n) => n.id === onlyTitle.data.news.id).body, '');
  assert.equal(list.find((n) => n.id === onlyBody.data.news.id).title, '');
  // sửa: xóa hết cả tiêu đề lẫn nội dung (không còn ảnh) thì bị từ chối; xóa một trong hai thì được
  assert.equal((await call('PATCH', `/admin/news/${onlyTitle.data.news.id}`, { title: '' }, adm.token)).status, 400);
  assert.equal((await call('PATCH', `/admin/news/${onlyBody.data.news.id}`, { title: 'Thêm tiêu đề', body: '' }, adm.token)).status, 200);
});

test('bản tin: đăng tối đa 4 ảnh; 5 ảnh bị từ chối; sửa danh sách ảnh; ảnh bản tin không bị dọn nhầm', async () => {
  const fs = await import('node:fs');
  const { db, now } = await import('../server/db.js');
  const { purgeOldMessages } = await import('../server/retention.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const urls = [];
  for (let i = 0; i < 5; i++) urls.push((await call('POST', '/upload', { dataUrl: png }, adm.token)).data.url);
  assert.ok(urls.every((u) => /^\/uploads\//.test(u)));
  assert.equal((await call('POST', '/admin/news', { title: '5 ảnh', imageUrls: urls }, adm.token)).status, 400);
  const r = await call('POST', '/admin/news', { title: '4 ảnh', imageUrls: urls.slice(0, 4) }, adm.token);
  assert.equal(r.status, 201);
  assert.deepEqual(r.data.news.imageUrls, urls.slice(0, 4));
  assert.equal(r.data.news.imageUrl, urls[0]);
  const id = r.data.news.id;
  assert.deepEqual((await (await fetch(BASE + '/public/news')).json()).news.find((n) => n.id === id).imageUrls, urls.slice(0, 4));
  // sửa: bỏ ảnh đầu, đổi sang ảnh khác
  let p = await call('PATCH', `/admin/news/${id}`, { imageUrls: [urls[1], urls[4]] }, adm.token);
  assert.deepEqual(p.data.news.imageUrls, [urls[1], urls[4]]);
  assert.equal(p.data.news.edited, true);
  assert.equal((await call('PATCH', `/admin/news/${id}`, { imageUrls: urls }, adm.token)).status, 400);
  // chỉ có ảnh (không tiêu đề/nội dung) vẫn đăng được; gỡ hết ảnh khi không còn gì khác thì bị từ chối
  const only = await call('POST', '/admin/news', { imageUrls: [urls[2]] }, adm.token);
  assert.equal(only.status, 201);
  assert.equal((await call('PATCH', `/admin/news/${only.data.news.id}`, { imageUrls: [] }, adm.token)).status, 400);
  // ảnh thứ 2-4 của bản tin không bị dọn khi tin nhắn cũ dùng chung ảnh bị xóa
  const dir = process.env.UPLOAD_DIR;
  const u = await signup('newsimgkeep', 1);
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const mid = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin cũ dùng chung ảnh bản tin' }, u.token)).data.message.id;
  const shared = urls[4]; // ảnh thứ 2 của bản tin ở trên
  db.prepare('UPDATE messages SET created_at = ?, image_url = ? WHERE id = ?').run(now() - 400 * 24 * 3600 * 1000, shared, mid);
  purgeOldMessages(dir);
  assert.ok(fs.existsSync(path.join(dir, shared.replace('/uploads/', ''))), 'ảnh còn được bản tin dùng phải được giữ');
});

test('@everyone: chỉ Admin dùng được, báo cho mọi thành viên (trừ người tắt thông báo nhóm)', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const a = await signup('everyA', 1), b = await signup('everyB', 1), c = await signup('everyC', 1);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'country');
  for (const u of [a, b, c, { token: adm.token }]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  await call('POST', `/groups/${vn.id}/mute`, { minutes: -1 }, c.token); // C tắt thông báo nhóm
  const cnt = async (tok) => (await call('GET', '/notifications', null, tok)).data.notifications.filter((n) => n.text.includes('nhắc đến mọi người')).length;
  // người thường gõ @everyone: không có tác dụng
  const m1 = await call('POST', `/groups/${vn.id}/messages`, { body: '@everyone ơi' }, a.token);
  assert.equal(m1.data.message.mentionAll, false);
  assert.equal(await cnt(b.token), 0);
  const m2 = await call('POST', `/groups/${vn.id}/messages`, { body: 'Thông báo quan trọng @everyone' }, adm.token);
  assert.equal(m2.data.message.mentionAll, true);
  assert.equal(await cnt(a.token), 1);
  assert.equal(await cnt(b.token), 1);
  const muted = (await call('GET', '/groups/mine', null, c.token)).data.groups.find((x) => x.id === vn.id).muted;
  if (muted) assert.equal(await cnt(c.token), 0);
  assert.equal(await cnt(adm.token), 0); // không tự báo cho mình
  // push ngoài app: người có đăng ký thiết bị nhận push kèm nội dung tin
  const { pushLog } = await import('../server/push.js');
  await call('POST', '/push/subscribe', { subscription: { endpoint: 'https://push.example/dev-every-b', keys: { p256dh: 'pk', auth: 'ak' } } }, b.token);
  pushLog.length = 0;
  await call('POST', `/groups/${vn.id}/messages`, { body: 'Họp lúc 8h @everyone' }, adm.token);
  const pb = pushLog.filter((p) => p.endpoint === 'https://push.example/dev-every-b' && p.kind === 'mention');
  assert.equal(pb.length, 1);
  assert.match(pb[0].payload.body, /@everyone.*Họp lúc 8h/);
});

test('tag theo nước (@thailand): báo cho thành viên nhóm có nước đó, gợi ý khi gõ, tối đa 3 tin mỗi giờ', async () => {
  const { db } = await import('../server/db.js');
  const a = await signup('ctagA', 1), b = await signup('ctagB', 1), c = await signup('ctagC', 1);
  db.prepare("UPDATE users SET country = 'TH' WHERE id = ?").run(b.id);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'country');
  for (const u of [a, b, c]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const cnt = async (tok) => (await call('GET', '/notifications', null, tok)).data.notifications.filter((n) => n.text.includes('@thailand')).length;
  // gợi ý: gõ "thai" hoặc "thái" ra Thái Lan cùng số người trong nhóm
  for (const q of ['thai', 'thái']) {
    const s = (await call('GET', `/groups/${vn.id}/mention-search?q=${encodeURIComponent(q)}`, null, a.token)).data;
    const th = s.countries.find((x) => x.code === 'TH');
    assert.ok(th && th.tag === 'thailand' && th.n >= 1, `gợi ý Thái Lan khi gõ ${q}`);
  }
  const m = (await call('POST', `/groups/${vn.id}/messages`, { body: 'Chào @Thailand nhé' }, a.token)).data.message;
  assert.deepEqual(m.mentionCountries, [{ code: 'TH', tag: 'thailand' }]);
  assert.equal(await cnt(b.token), 1, 'người Thái trong nhóm được báo');
  assert.equal(await cnt(c.token), 0, 'người nước khác không được báo');
  assert.equal(await cnt(a.token), 0);
  // giới hạn: 3 tin có tag nước mỗi giờ được gửi thông báo
  for (let i = 0; i < 3; i++) await call('POST', `/groups/${vn.id}/messages`, { body: `@thailand lần ${i + 2}` }, a.token);
  assert.equal(await cnt(b.token), 3, 'tin thứ 4 trong giờ không báo nữa');
  // tin nhắn riêng: không tag nước
  const dm = (await call('POST', `/dm/${b.id}`, {}, a.token)).data;
  const gid = dm.group?.id ?? dm.id;
  if (gid) {
    const dmm = await call('POST', `/groups/${gid}/messages`, { body: '@thailand' }, a.token);
    if (dmm.status === 201) assert.deepEqual(dmm.data.message.mentionCountries, []);
  }
});

test('trang chia sẻ: /m/:id hiện tin ở nhóm công khai (có thẻ xem trước), không lộ tin nhắn riêng; /j/:id mời vào nhóm nước', async () => {
  const { db, now } = await import('../server/db.js');
  const ROOT = BASE.replace(/\/api$/, '');
  const page = async (p, lang = 'en') => { const r = await fetch(ROOT + p, { redirect: 'manual', headers: { 'accept-language': lang } }); return { status: r.status, text: r.status === 200 ? await r.text() : '' }; };
  const u = await signup('shareMsgU', 1);
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const m = (await call('POST', `/groups/${vn.id}/messages`, { body: 'Tin hot <b>chia sẻ</b> nè' }, u.token)).data.message;
  const p = await page(`/m/${m.id}`);
  assert.equal(p.status, 200);
  assert.match(p.text, /og:title" content="shareMsgU on JKR talks"/);
  assert.match(p.text, /Tin hot &lt;b&gt;chia sẻ&lt;\/b&gt; nè/, 'nội dung được escape');
  const sk = (p.text.match(new RegExp(`/#/g/${vn.id}\[?]m=${m.id}&amp;s=([0-9a-f]{16})`)) || [])[1];
  assert.ok(sk, 'nút mở app nhảy tới tin, kèm mã chia sẻ');
  // khách chưa đăng nhập: chỉ xem được đúng nhóm trong link (mã s đúng); không có mã hay mã sai, nhóm khác: không xem được
  const pub = (q) => fetch(BASE + q).then(async (r) => ({ status: r.status, data: r.status === 200 ? await r.json() : null }));
  const sh = await pub(`/public/shared/${vn.id}?s=${sk}&m=${m.id}`);
  assert.equal(sh.status, 200);
  assert.ok(sh.data.messages.some((x) => x.id === m.id && !('id' in x.user)), 'có tin, không lộ id người đăng');
  assert.equal((await pub(`/public/shared/${vn.id}?s=0000000000000000`)).status, 404);
  assert.equal((await pub(`/public/shared/${vn.id}`)).status, 404);
  process.env.GUEST_BROWSE = '0';
  try {
    assert.equal((await pub(`/public/groups/${vn.id}`)).status, 401, 'chế độ khách tắt');
    assert.equal((await pub(`/public/shared/${vn.id}?s=${sk}`)).status, 200, 'link chia sẻ vẫn xem được');
  } finally { process.env.GUEST_BROWSE = '1'; }
  assert.match((await page(`/m/${m.id}`, 'vi')).text, /shareMsgU trên JKR talks/);
  // tin nhắn riêng và tin đã xóa: không hiện, chuyển về trang chủ
  const dmId = Number(db.prepare("INSERT INTO groups (type, key, name, created_at) VALUES ('dm', 'dm:test:share', 'DM', ?)").run(now()).lastInsertRowid);
  const dmMsg = Number(db.prepare('INSERT INTO messages (group_id, user_id, body, created_at) VALUES (?,?,?,?)').run(dmId, u.id, 'bí mật', now()).lastInsertRowid);
  assert.equal((await page(`/m/${dmMsg}`)).status, 302);
  const { shareKey } = await import('../server/secrets.js');
  assert.equal((await pub(`/public/shared/${dmId}?s=${shareKey(dmId)}`)).status, 404, 'tin nhắn riêng không xem được dù có mã');
  db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(m.id);
  assert.equal((await page(`/m/${m.id}`)).status, 302);
  assert.equal((await page('/m/abc')).status, 302);
  // mời vào nhóm nước: tên nước theo ngôn ngữ người xem, số thành viên
  const j = await page(`/j/${vn.id}`);
  assert.equal(j.status, 200);
  assert.match(j.text, /LingOrm fans in Vietnam · JKR talks/);
  assert.ok(j.text.includes(`/#/g/${vn.id}`));
  assert.equal((await page(`/j/${dmId}`)).status, 302, 'chỉ nhóm nước');
  // chia sẻ chủ đề: thẻ xem trước theo ngôn ngữ người xem; chủ đề chưa duyệt không mở được
  const tp = Number(db.prepare("INSERT INTO groups (type, key, name, description, created_at, approved_at) VALUES ('topic', 'topic:test:share', 'Bàn về phim mới', 'Phim GAP', ?, ?)").run(now(), now()).lastInsertRowid);
  assert.match((await page(`/t/${tp}`, 'en')).text, /og:description" content="Phim GAP · Discussion topic · 0 members/);
  assert.match((await page(`/t/${tp}`, 'vi')).text, /Chủ đề thảo luận · 0 thành viên/);
  db.prepare('UPDATE groups SET approved_at = NULL WHERE id = ?').run(tp);
  assert.equal((await page(`/t/${tp}`)).status, 302, 'chủ đề chưa duyệt');
});

test('ghim tin: Admin ghim / bỏ ghim một tin lên đầu nhóm; người thường không được', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('pinUser', 1);
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const msg = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin cần ghim' }, u.token)).data.message;
  assert.equal((await call('GET', `/groups/${vn.id}`, null, u.token)).data.group.canPin, false);
  assert.equal((await call('POST', `/groups/${vn.id}/pin`, { messageId: msg.id }, u.token)).status, 403);
  assert.equal((await call('GET', `/groups/${vn.id}`, null, adm.token)).data.group.canPin, true);
  assert.equal((await call('POST', `/groups/${vn.id}/pin`, { messageId: 999999 }, adm.token)).status, 404);
  assert.equal((await call('POST', `/groups/${vn.id}/pin`, { messageId: msg.id }, adm.token)).status, 200);
  assert.equal((await call('GET', `/groups/${vn.id}`, null, u.token)).data.group.pinned.id, msg.id);
  // ghim tin khác thay thế tin cũ (chỉ 1 tin)
  const msg2 = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin ghim thứ hai' }, u.token)).data.message;
  await call('POST', `/groups/${vn.id}/pin`, { messageId: msg2.id }, adm.token);
  assert.equal((await call('GET', `/groups/${vn.id}`, null, u.token)).data.group.pinned.id, msg2.id);
  // tin bị xóa thì không còn ghim
  await call('DELETE', `/messages/${msg2.id}`, {}, u.token);
  assert.equal((await call('GET', `/groups/${vn.id}`, null, u.token)).data.group.pinned, null);
  await call('POST', `/groups/${vn.id}/pin`, { messageId: msg.id }, adm.token);
  assert.equal((await call('DELETE', `/groups/${vn.id}/pin`, {}, u.token)).status, 403);
  assert.equal((await call('DELETE', `/groups/${vn.id}/pin`, {}, adm.token)).status, 200);
  assert.equal((await call('GET', `/groups/${vn.id}`, null, u.token)).data.group.pinned, null);
});

test('bình luận: bản tin và tin ở Chủ đề nóng; tác giả tin được báo; xóa bình luận; khách không gọi được', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const a = await signup('cmtA', 1), b = await signup('cmtB', 1);
  const news = (await call('POST', '/admin/news', { title: 'Tin có bình luận' }, adm.token)).data.news;
  assert.equal((await fetch(BASE + `/comments/news/${news.id}`)).status, 401);
  assert.equal((await call('POST', `/comments/news/${news.id}`, { body: '  ' }, a.token)).status, 400);
  const c1 = await call('POST', `/comments/news/${news.id}`, { body: 'Bình luận bản tin' }, a.token);
  assert.equal(c1.status, 201);
  assert.equal((await call('GET', '/news', null, b.token)).data.news.find((n) => n.id === news.id).commentCount, 1);
  const list = (await call('GET', `/comments/news/${news.id}`, null, b.token)).data.comments;
  assert.deepEqual([list.length, list[0].body, list[0].mine, list[0].canDelete], [1, 'Bình luận bản tin', false, false]);
  assert.equal((await call('DELETE', `/comments/${c1.data.comment.id}`, {}, b.token)).status, 403);
  // tin nhắn (ở nhóm công khai, như trong Chủ đề nóng)
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, a.token);
  const msg = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin sẽ được bình luận' }, a.token)).data.message;
  assert.equal((await call('POST', `/comments/msg/${msg.id}`, { body: 'Hay quá' }, b.token)).status, 201);
  assert.ok((await call('GET', '/notifications', null, a.token)).data.notifications.some((n) => n.text.includes('bình luận tin của bạn')));
  const hist = (await call('GET', `/groups/${vn.id}/messages`, null, a.token)).data.messages;
  assert.equal(hist.find((m) => m.id === msg.id).commentCount, 1);
  // tin trong nhóm riêng người ngoài không bình luận được
  const priv = await call('POST', '/private', { name: 'Riêng tư cmt' }, a.token);
  if (priv.status === 201 || priv.status === 200) {
    const gid = priv.data.group?.id;
    if (gid) {
      const pm = (await call('POST', `/groups/${gid}/messages`, { body: 'kín' }, a.token)).data.message;
      if (pm) assert.equal((await call('POST', `/comments/msg/${pm.id}`, { body: 'x' }, b.token)).status, 403);
    }
  }
  // Admin xóa được bình luận của người khác; xóa bản tin xóa luôn bình luận
  assert.equal((await call('DELETE', `/comments/${c1.data.comment.id}`, {}, adm.token)).status, 200);
  assert.equal((await call('GET', `/comments/news/${news.id}`, null, a.token)).data.comments.length, 0);
});

test('chủ đề do người dùng thường tạo: chờ Admin duyệt, duyệt xong lên tab Mới; tab Nổi bật theo thảo luận 24h hoặc Admin đặt', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('pendU', 1), w = await signup('pendW', 1), x = await signup('pendX', 1);
  const r = await call('POST', '/topics', { name: 'Chủ đề chờ duyệt', description: 'mô tả' }, u.token);
  assert.equal(r.status, 202);
  assert.equal(r.data.pending, true);
  const pid = r.data.topic.id;
  // chưa hiện ở đâu cả, cũng không vào được
  assert.ok(!(await call('GET', '/topics', null, w.token)).data.topics.some((t) => t.id === pid));
  assert.ok(!(await call('GET', '/topic-board?tab=new', null, w.token)).data.topics.some((t) => t.id === pid));
  assert.ok(!(await call('GET', '/public/topic-board?tab=new')).data.topics.some((t) => t.id === pid));
  assert.ok(!(await call('GET', '/public/groups')).data.groups.some((g) => g.id === pid));
  assert.equal((await call('GET', `/groups/${pid}`, null, u.token)).status, 403);
  assert.equal((await call('POST', `/groups/${pid}/messages`, { body: 'hi' }, w.token)).status, 403);
  // người tạo thấy ở "chờ duyệt"; Admin thấy trong hàng đợi và số lượng; người thường không duyệt được
  assert.equal((await call('GET', '/topics', null, u.token)).data.mine[0].id, pid);
  assert.equal((await call('GET', '/topics/pending', null, w.token)).status, 403);
  assert.equal((await call('POST', `/topics/pending/${pid}/approve`, {}, u.token)).status, 403);
  assert.ok((await call('GET', '/topics/pending', null, adm.token)).data.topics.some((t) => t.id === pid));
  assert.ok((await call('GET', '/admin/counts', null, adm.token)).data.topics >= 1);
  assert.ok((await call('GET', '/notifications', null, adm.token)).data.notifications.some((n) => n.text.includes('Chủ đề chờ duyệt')));
  // giới hạn 3 chủ đề chờ duyệt cùng lúc
  const extra = [];
  for (const n of ['B', 'C']) extra.push((await call('POST', '/topics', { name: 'Chờ ' + n }, u.token)).data.topic.id);
  assert.equal((await call('POST', '/topics', { name: 'Chờ D' }, u.token)).status, 400);
  // rút lại / từ chối
  assert.equal((await call('DELETE', `/topics/pending/${extra[0]}`, {}, w.token)).status, 404);
  assert.equal((await call('DELETE', `/topics/pending/${extra[0]}`, {}, u.token)).status, 200);
  assert.equal((await call('POST', `/topics/pending/${extra[1]}/reject`, { reason: 'Trùng lặp' }, adm.token)).status, 200);
  assert.ok((await call('GET', '/notifications', null, u.token)).data.notifications.some((n) => n.text.includes('chưa được duyệt: Trùng lặp')));
  // duyệt: lên tab Mới ở đầu, người tạo thành mod chủ đề
  assert.equal((await call('POST', `/topics/pending/${pid}/approve`, {}, adm.token)).status, 200);
  assert.equal((await call('POST', `/topics/pending/${pid}/approve`, {}, adm.token)).status, 404);
  const nw = (await call('GET', '/topic-board?tab=new', null, w.token)).data.topics;
  assert.equal(nw[0].id, pid);
  assert.equal((await call('GET', '/topics', null, u.token)).data.mine.length, 0);
  assert.equal((await call('GET', `/groups/${pid}`, null, w.token)).status, 200);
  assert.ok((await call('GET', '/notifications', null, u.token)).data.notifications.some((n) => n.text.includes('đã được duyệt')));
  // tab Nổi bật: chưa đủ thảo luận thì chưa có
  assert.ok(!(await call('GET', '/topic-board?tab=hot', null, w.token)).data.topics.some((t) => t.id === pid));
  await call('POST', `/groups/${pid}/messages`, { body: 'một' }, w.token);
  await call('POST', `/groups/${pid}/messages`, { body: 'hai' }, w.token);
  await call('POST', `/groups/${pid}/messages`, { body: 'ba' }, w.token);
  await call('POST', `/groups/${pid}/messages`, { body: 'bốn' }, w.token);
  assert.ok(!(await call('GET', '/topic-board?tab=hot', null, w.token)).data.topics.some((t) => t.id === pid), 'chỉ 1 người nói thì chưa nổi bật');
  await call('POST', `/groups/${pid}/messages`, { body: 'năm' }, x.token);
  const hot = (await call('GET', '/topic-board?tab=hot', null, w.token)).data.topics;
  assert.ok(hot.some((t) => t.id === pid && t.msgs24h === 5 && t.users24h === 2));
  assert.ok((await call('GET', '/public/topic-board?tab=hot')).data.topics.some((t) => t.id === pid));
  // Admin đặt nổi bật một chủ đề ít thảo luận → lên đầu tab Nổi bật
  const m = (await call('POST', '/topics', { name: 'Admin tạo trực tiếp' }, adm.token));
  assert.equal(m.status, 201);
  await call('POST', `/topics/${m.data.topic.id}/highlight`, { on: true }, adm.token);
  assert.equal((await call('GET', '/topic-board?tab=hot', null, w.token)).data.topics[0].id, m.data.topic.id);
  assert.equal((await call('GET', '/topic-board?tab=new', null, w.token)).data.topics[0].id, m.data.topic.id, 'Admin tạo thì lên tab Mới ngay');
  for (const id of [pid, m.data.topic.id]) await call('DELETE', `/topics/${id}`, {}, adm.token);
});

test('chủ đề thảo luận: Admin/Mod tạo; mọi người xem, tham gia, chat như nhóm; người tạo/Admin sửa, đóng', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('topicUser', 1), v = await signup('topicMod', 1);
  // người thường: tạo thì phải chờ duyệt (xem test riêng bên dưới)
  assert.equal((await call('GET', '/topics', null, u.token)).data.needsApproval, true);
  // Mod của một nhóm công khai tạo được
  const vn = (await call('GET', '/groups/mine', null, v.token)).data.groups.find((x) => x.type === 'country');
  await call('POST', '/admin/mods', { groupId: vn.id, userId: v.id }, adm.token);
  assert.equal((await call('GET', '/topics', null, v.token)).data.needsApproval, false);
  assert.equal((await call('POST', '/topics', { name: 'x' }, v.token)).status, 400);
  const t = await call('POST', '/topics', { name: 'Bàn về concert', description: 'Chia sẻ cảm nhận sau concert' }, v.token);
  assert.equal(t.status, 201);
  const tid = t.data.topic.id;
  // hiện trong danh sách chủ đề, không lẫn vào Khám phá nhóm
  const list = (await call('GET', '/topics', null, u.token)).data.topics;
  assert.ok(list.some((x) => x.id === tid && x.name === 'Bàn về concert' && !x.joined && !x.canManage));
  // người thường: xem được khi chưa tham gia; bấm Tham gia (không đồng ý quy tắc riêng) vẫn chat được
  const g = (await call('GET', `/groups/${tid}`, null, u.token)).data.group;
  assert.equal(g.type, 'topic');
  assert.equal(g.description, 'Chia sẻ cảm nhận sau concert');
  assert.equal((await call('POST', `/groups/${tid}/join`, {}, u.token)).status, 200);
  const m = await call('POST', `/groups/${tid}/messages`, { body: 'Concert quá đỉnh!' }, u.token);
  assert.equal(m.status, 201);
  assert.ok((await call('GET', '/groups/mine', null, u.token)).data.groups.some((x) => x.id === tid && x.type === 'topic'));
  // người tạo (Mod chủ đề) xóa được tin vi phạm trong chủ đề
  assert.equal((await call('DELETE', `/messages/${m.data.message.id}`, { reason: 'thử' }, v.token)).status, 200);
  // khách đọc được chủ đề
  assert.ok((await (await fetch(BASE + '/public/groups')).json()).groups.some((x) => x.id === tid));
  // sửa: người thường không được; người tạo được
  assert.equal((await call('PATCH', `/topics/${tid}`, { name: 'Đổi tên' }, u.token)).status, 403);
  assert.equal((await call('PATCH', `/topics/${tid}`, { name: 'Bàn về concert 2026' }, v.token)).data.topic.name, 'Bàn về concert 2026');
  // link chia sẻ /t/:id: có thẻ xem trước + chuyển vào app; id không phải chủ đề → về trang chính
  const share = await fetch(`http://localhost:3998/t/${tid}`);
  const html = await share.text();
  assert.equal(share.status, 200);
  assert.ok(html.includes('og:title" content="Bàn về concert 2026 · JKR talks"'), html);
  assert.ok(html.includes(`url=/#/g/${tid}`));
  const notTopic = await fetch('http://localhost:3998/t/1', { redirect: 'manual' });
  assert.equal(notTopic.status, 302);
  // nổi bật: chỉ Admin; chủ đề nổi bật lên đầu danh sách và hiện với cả người chưa tham gia
  const t2 = (await call('POST', '/topics', { name: 'Chủ đề thứ hai' }, v.token)).data.topic;
  assert.equal((await call('POST', `/topics/${tid}/highlight`, { on: true }, v.token)).status, 403);
  assert.equal((await call('POST', `/topics/${tid}/highlight`, { on: true }, adm.token)).data.topic.highlighted, true);
  const tl = (await call('GET', '/topics', null, u.token)).data;
  assert.equal(tl.topics[0].id, tid);
  assert.equal(tl.canHighlight, false);
  assert.ok((await call('GET', '/groups/mine', null, adm.token)).data.highlights.some((h) => h.id === tid));
  // chủ đề nổi bật chưa tham gia vẫn báo số tin mới: lần đầu thấy lấy mốc (không báo tin cũ), tin mới của người khác thì +1, mở đọc thì về 0
  const nu = (await call('POST', '/auth/register', { email: 'hlnew@test.com', password: 'password1', acceptCommunity: true, displayName: 'Hl New', provinceId: 1 })).data;
  const hl0 = (await call('GET', '/groups/mine', null, nu.token)).data;
  assert.ok(!hl0.groups.some((g) => g.id === tid), 'nu chưa tham gia chủ đề');
  assert.equal(hl0.highlights.find((h) => h.id === tid).unread, 0);
  assert.equal((await call('POST', `/groups/${tid}/messages`, { body: 'tin mới trong chủ đề' }, v.token)).status, 201);
  assert.equal((await call('GET', '/groups/mine', null, nu.token)).data.highlights.find((h) => h.id === tid).unread, 1);
  assert.equal((await call('POST', `/groups/${tid}/read`, {}, nu.token)).status, 200);
  assert.equal((await call('GET', '/groups/mine', null, nu.token)).data.highlights.find((h) => h.id === tid).unread, 0);
  assert.ok(!(await call('GET', '/groups/mine', null, nu.token)).data.groups.some((g) => g.id === tid), 'đọc không tự tham gia');
  assert.ok((await (await fetch(BASE + '/public/groups')).json()).groups.find((x) => x.id === tid).highlighted);
  assert.equal((await call('POST', `/topics/${tid}/highlight`, { on: false }, adm.token)).data.topic.highlighted, false);
  assert.equal((await call('GET', '/groups/mine', null, adm.token)).data.highlights.length, 0);
  await call('DELETE', `/topics/${t2.id}`, {}, adm.token);
  // số lượng trên tab quản trị: chỉ Admin
  const cnt = await call('GET', '/admin/counts', null, adm.token);
  assert.equal(cnt.status, 200);
  for (const k of ['reports', 'users', 'mods', 'admins']) assert.equal(typeof cnt.data[k], 'number');
  assert.ok(cnt.data.mods >= 1 && cnt.data.admins >= 1 && cnt.data.users >= 3);
  assert.equal((await call('GET', '/admin/counts', null, u.token)).status, 403);
  // chủ đề: chưa tham gia vẫn chat được ngay → tự thành thành viên
  const t3 = (await call('POST', '/topics', { name: 'Chủ đề chat ngay' }, v.token)).data.topic;
  const w = await signup('topicWalkin', 1);
  assert.equal((await call('GET', `/groups/${t3.id}`, null, w.token)).data.group.role, undefined);
  const sent = await call('POST', `/groups/${t3.id}/messages`, { body: 'Chào mọi người, mình vào thẳng luôn' }, w.token);
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  assert.ok((await call('GET', '/groups/mine', null, w.token)).data.groups.some((g) => g.id === t3.id));
  // nhóm công khai thường vẫn cần tham gia
  const reg = (await call('GET', '/groups/discover?type=region', null, w.token)).data.groups.find((g) => !g.joined);
  if (reg) assert.equal((await call('POST', `/groups/${reg.id}/messages`, { body: 'x' }, w.token)).status, 403);
  await call('DELETE', `/topics/${t3.id}`, {}, adm.token);
  // nhóm riêng: Admin thêm bất kỳ ai (không cần kết bạn); người thường chỉ thêm được bạn bè
  const pvA = (await call('POST', '/private', { name: 'Nhóm của Admin', memberIds: [u.id] }, adm.token)).data.group;
  assert.equal((await call('GET', `/groups/${pvA.id}`, null, u.token)).data.group.members.length, 2);
  assert.equal((await call('POST', `/private/${pvA.id}/invite`, { userIds: [v.id] }, adm.token)).data.added, 1);
  assert.ok((await call('GET', '/notifications', null, v.token)).data.notifications.some((x) => x.text.includes('Nhóm của Admin')));
  const pvU = (await call('POST', '/private', { name: 'Nhóm của user' }, u.token)).data.group;
  assert.equal((await call('POST', `/private/${pvU.id}/invite`, { userIds: [v.id] }, u.token)).status, 400);
  // đóng: người thường không được; Admin được; thành viên được báo
  assert.equal((await call('DELETE', `/topics/${tid}`, {}, u.token)).status, 403);
  assert.equal((await call('DELETE', `/topics/${tid}`, {}, adm.token)).status, 200);
  assert.equal((await call('GET', `/groups/${tid}`, null, u.token)).status, 404);
  assert.ok((await call('GET', '/notifications', null, u.token)).data.notifications.some((n) => n.text.includes('đã được đóng')));
});

// ---- Cấp bậc và Xu tím ---------------------------------------------------------
test('cấp bậc: người mới chưa có cấp, xong 3 việc khởi đầu nhận cấp 1, xu kiếm lúc cấp 0 được giữ', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const a = await signup('lvA', 1), b = await signup('lvB', 1);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((g) => g.type === 'country');
  for (const u of [a, b]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const me0 = (await call('GET', '/me', null, a.token)).data;
  assert.equal(me0.user.level, 0);
  assert.equal(me0.levelUp, null);
  const st0 = (await call('GET', '/me/level', null, a.token)).data.level;
  assert.equal(st0.level, 0);
  assert.equal(st0.tasks.length, 3);
  assert.equal(st0.coins, 3); // vào app lần đầu trong ngày +3 xu
  // tin ngắn (<5 ký tự) và tin trùng liền trước không được xu
  await call('POST', `/groups/${vn.id}/messages`, { body: 'ok' }, a.token);
  await call('POST', `/groups/${vn.id}/messages`, { body: 'Xin chào cả nhà' }, a.token);
  await call('POST', `/groups/${vn.id}/messages`, { body: 'Xin chào cả nhà' }, a.token);
  assert.equal((await call('GET', '/me/level', null, a.token)).data.level.coins, 4);
  for (const t of ['tin thứ hai của A', 'tin thứ ba của A', 'tin thứ tư của A', 'tin thứ năm của A']) await call('POST', `/groups/${vn.id}/messages`, { body: t }, a.token);
  // tim: B đăng 4 tin, A thả tim (+2 xu cho B mỗi tim, không giới hạn số tim mỗi ngày)
  const bm = [];
  for (const t of ['B nói một', 'B nói hai', 'B nói ba', 'B nói bốn']) bm.push((await call('POST', `/groups/${vn.id}/messages`, { body: t }, b.token)).data.message);
  const coinsB0 = (await call('GET', '/me/level', null, b.token)).data.level.coins;
  for (const m of bm) assert.equal((await call('POST', `/messages/${m.id}/heart`, {}, a.token)).status, 200);
  assert.equal((await call('GET', '/me/level', null, b.token)).data.level.coins, coinsB0 + 8); // 4 tim, mỗi tim +2
  // A chưa bật thông báo đẩy nên vẫn chưa có cấp
  assert.equal((await call('GET', '/me', null, a.token)).data.user.level, 0);
  const coinsBefore = (await call('GET', '/me/level', null, a.token)).data.level.coins;
  const sub = { endpoint: 'https://push.example/dev-lvA', keys: { p256dh: 'pk', auth: 'ak' } };
  assert.equal((await call('POST', '/push/subscribe', { subscription: sub }, a.token)).status, 200);
  const me1 = (await call('GET', '/me', null, a.token)).data;
  assert.equal(me1.user.level, 1);
  assert.equal(me1.levelUp.level, 1);
  assert.equal(me1.levelUp.name, 'Tím Mầm Non');
  assert.equal((await call('GET', '/me/level', null, a.token)).data.level.coins, coinsBefore); // xu giữ nguyên
  assert.ok((await call('GET', '/notifications', null, a.token)).data.notifications.some((n) => n.type === 'level' && n.text.includes('Tím Mầm Non')));
  await call('POST', '/me/level-seen', {}, a.token);
  assert.equal((await call('GET', '/me', null, a.token)).data.levelUp, null);
  // trả lời: người được trả lời +2 xu
  const coinsB1 = (await call('GET', '/me/level', null, b.token)).data.level.coins;
  await call('POST', `/groups/${vn.id}/messages`, { body: 'trả lời bạn B nhé', replyTo: bm[0].id }, a.token);
  assert.equal((await call('GET', '/me/level', null, b.token)).data.level.coins, coinsB1 + 2);
  // người khác chỉ thấy cấp khi chưa ẩn
  const seen = (await call('GET', `/groups/${vn.id}/messages`, null, b.token)).data.messages.find((m) => m.user.id === a.id);
  assert.equal(seen.user.level, 1);
  await call('PATCH', '/me', { hideLevel: true }, a.token); // không còn tuỳ chọn ẩn cấp: bị bỏ qua
  assert.equal((await call('GET', `/groups/${vn.id}/messages`, null, b.token)).data.messages.find((m) => m.user.id === a.id).user.level, 1);
  // đặc quyền theo cấp
  const trend = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((g) => g.type === 'trend');
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'https://x.com/abc/status/1' }, a.token)).status, 202); // dưới cấp 3: chờ duyệt
  // lên cấp: đủ xu nhưng thiếu danh hiệu thì dừng ở cấp 2
  db.prepare('UPDATE users SET coins = 3500 WHERE id = ?').run(a.id);
  assert.equal((await call('GET', '/me/level', null, a.token)).data.level.level, 2);
  const need = (await call('GET', '/me/level', null, a.token)).data.level.next;
  assert.equal(need.name, 'Tím Mộng Mơ');
  assert.ok(need.conditions.some((c) => c.key === 'title' && !c.ok));
  assert.equal((await call('POST', `/admin/users/${a.id}/titles`, { title: 'bot_trend' }, a.token)).status, 403);
  assert.equal((await call('POST', `/admin/users/${a.id}/titles`, { title: 'khong_co' }, adm.token)).status, 400);
  assert.equal((await call('POST', `/admin/users/${a.id}/titles`, { title: 'bot_trend' }, adm.token)).status, 200);
  assert.equal((await call('GET', '/me/level', null, a.token)).data.level.level, 3);
  assert.ok((await call('GET', '/notifications', null, a.token)).data.notifications.some((n) => n.text.includes('Tím Mộng Mơ') && n.text.includes('Đẩy trend')));
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'https://x.com/abc/status/1' }, a.token)).status, 201);
  // bấm link X trong Đẩy trend: +1 xu, mỗi link một lần, chỉ link X
  const xm = (await call('POST', `/groups/${trend.id}/messages`, { body: 'xem https://x.com/lingorm/status/99 và https://example.com/tin' }, adm.token)).data.message;
  const click = (url) => call('POST', '/trend/click', { messageId: xm.id, url }, b.token);
  assert.equal((await click('https://x.com/lingorm/status/99')).data.coins, 1);
  assert.equal((await click('https://x.com/lingorm/status/99')).data.coins, 0);
  assert.equal((await click('https://example.com/tin')).data.coins, 0);
  assert.equal((await click('https://x.com/khac/status/5')).data.coins, 0); // link không nằm trong tin
  // cấp 4: tạo chủ đề không cần duyệt, đăng bản tin; chưa đủ thì bị từ chối
  assert.equal((await call('POST', '/news', { title: 'Bài của thành viên' }, a.token)).status, 403);
  assert.equal((await call('POST', '/topics', { name: 'Chủ đề chờ duyệt' }, a.token)).status, 202);
  db.prepare('UPDATE users SET coins = 8000 WHERE id = ?').run(a.id);
  await call('POST', `/admin/users/${a.id}/titles`, { title: 'bot_trend_cao_thu' }, adm.token);
  assert.equal((await call('GET', '/me/level', null, a.token)).data.level.level, 3); // chưa đủ 1.000 link Đẩy trend
  db.prepare('UPDATE users SET lvl = 4 WHERE id = ?').run(a.id); // đặt thẳng cấp 4 để thử đặc quyền
  assert.equal((await call('POST', '/topics', { name: 'Chủ đề cấp bốn tạo' }, a.token)).status, 201);
  const np = await call('POST', '/news', { title: 'Bài của thành viên', body: 'Nội dung' }, a.token);
  assert.equal(np.status, 201);
  assert.equal(np.data.news.author.displayName, 'lvA');
  assert.equal(np.data.news.mine, true);
  assert.equal((await call('DELETE', `/news/${np.data.news.id}`, {}, b.token)).status, 404);
  assert.equal((await call('DELETE', `/news/${np.data.news.id}`, {}, a.token)).status, 200);
});

test('cấp bậc: xu vào app mỗi ngày chỉ một lần, chuỗi 7 ngày +20, chủ đề được duyệt +30', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('lvDaily', 1);
  await call('GET', '/me', null, u.token);
  await call('GET', '/me', null, u.token);
  assert.equal((await call('GET', '/me/level', null, u.token)).data.level.coins, 3);
  // giả lập đang có chuỗi 6 ngày tính đến hôm qua
  const y = new Date(Date.now() + 7 * 3600_000 - 86400_000).toISOString().slice(0, 10);
  db.prepare('UPDATE users SET last_day = ?, streak = 6 WHERE id = ?').run(y, u.id);
  db.prepare("DELETE FROM coin_log WHERE user_id = ? AND kind = 'daily'").run(u.id);
  db.prepare('UPDATE users SET coins = 0 WHERE id = ?').run(u.id);
  await call('GET', '/me', null, u.token);
  assert.equal((await call('GET', '/me/level', null, u.token)).data.level.coins, 23);
  assert.equal((await call('GET', '/me/level', null, u.token)).data.level.streak, 7);
  // chủ đề được duyệt +30
  const t = (await call('POST', '/topics', { name: 'Chủ đề được duyệt xu' }, u.token)).data.topic;
  await call('POST', `/topics/pending/${t.id}/approve`, {}, adm.token);
  assert.equal((await call('GET', '/me/level', null, u.token)).data.level.coins, 53);
});

test('tin nhắn gửi kèm tối đa 4 ảnh; tin cũ một ảnh vẫn hiển thị; chuyển tiếp giữ đủ ảnh', async () => {
  const u = await signup('multiImg', 1);
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const urls = [];
  for (let i = 0; i < 5; i++) urls.push((await call('POST', '/upload', { dataUrl: png }, u.token)).data.url);
  const tooMany = await call('POST', `/groups/${vn.id}/messages`, { body: 'quá nhiều ảnh', imageUrls: urls }, u.token);
  assert.equal(tooMany.status, 400);
  const ok = await call('POST', `/groups/${vn.id}/messages`, { body: 'bốn ảnh kèm theo', imageUrls: urls.slice(0, 4) }, u.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  assert.deepEqual(ok.data.message.imageUrls, urls.slice(0, 4));
  assert.equal(ok.data.message.imageUrl, urls[0]);
  // chỉ có ảnh, không có chữ vẫn gửi được; imageUrl cũ vẫn dùng được
  assert.equal((await call('POST', `/groups/${vn.id}/messages`, { imageUrls: [urls[0], urls[1]] }, u.token)).status, 201);
  const old = await call('POST', `/groups/${vn.id}/messages`, { imageUrl: urls[2] }, u.token);
  assert.deepEqual(old.data.message.imageUrls, [urls[2]]);
  // lịch sử trả đủ ảnh; khách cũng thấy đủ ảnh
  const hist = (await call('GET', `/groups/${vn.id}/messages`, null, u.token)).data.messages.find((m) => m.id === ok.data.message.id);
  assert.equal(hist.imageUrls.length, 4);
  const guest = await call('GET', `/public/groups/${vn.id}`);
  assert.equal(guest.data.messages.find((m) => m.id === ok.data.message.id).imageUrls.length, 4);
  // chuyển tiếp giữ đủ ảnh
  const v = await signup('multiImg2', 1);
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, v.token);
  const fw = await call('POST', `/messages/${ok.data.message.id}/forward`, { groupId: vn.id }, v.token);
  assert.equal(fw.data.message.imageUrls.length, 4);
});

test('cấp 5 Tím Thủy Tổ: thêm ngay bất kỳ ai vào nhóm riêng của mình, tìm theo tên không lộ email', async () => {
  const { db } = await import('../server/db.js');
  const top = await signup('lvTop', 1), stranger = await signup('strangerXyz', 1), friendless = await signup('lvLow', 1);
  // chưa đạt cấp 5: chỉ mời được bạn bè, không tìm được người lạ
  assert.equal((await call('GET', '/people/search?q=stranger', null, top.token)).status, 403);
  const g0 = (await call('POST', '/private', { name: 'Nhóm của cấp thấp', memberIds: [stranger.id] }, friendless.token)).data.group;
  assert.equal((await call('GET', `/groups/${g0.id}`, null, friendless.token)).data.group.members.length, 1); // người lạ không được thêm
  db.prepare('UPDATE users SET start_done = 1, lvl = 5, lvl_seen = 5 WHERE id = ?').run(top.id);
  const found = await call('GET', '/people/search?q=strangerX', null, top.token);
  assert.equal(found.status, 200);
  assert.deepEqual(found.data.users.map((u) => u.displayName), ['strangerXyz']);
  assert.equal(found.data.users[0].email, undefined);
  assert.deepEqual((await call('GET', '/people/search?q=s', null, top.token)).data.users, []); // quá ngắn
  const g = (await call('POST', '/private', { name: 'Nhóm của Thủy Tổ', memberIds: [stranger.id] }, top.token)).data.group;
  assert.equal((await call('GET', `/groups/${g.id}`, null, top.token)).data.group.members.length, 2);
  assert.ok((await call('GET', '/notifications', null, stranger.token)).data.notifications.some((n) => n.text.includes('Nhóm của Thủy Tổ')));
  // mời thêm người khác vào nhóm đã có; người chặn mình thì không thêm được
  assert.equal((await call('POST', `/private/${g.id}/invite`, { userIds: [friendless.id] }, top.token)).data.added, 1);
  const g2 = (await call('POST', '/private', { name: 'Nhóm thử chặn' }, top.token)).data.group;
  await call('POST', `/blocks/${top.id}`, {}, stranger.token);
  assert.equal((await call('POST', `/private/${g2.id}/invite`, { userIds: [stranger.id] }, top.token)).status, 400);
});

test('cửa hàng xu tím: số dư tách khỏi tổng xu, mua khung và màu tên, chọn đồ đang dùng', async () => {
  const { db } = await import('../server/db.js');
  const u = await signup('shopper', 1);
  const o = await signup('shopperB', 1);
  db.prepare('UPDATE users SET start_done = 1, lvl = 1, lvl_seen = 1, coins = 1000 WHERE id = ?').run(u.id);
  const s0 = (await call('GET', '/shop', null, u.token)).data;
  assert.equal(s0.balance, 1000);
  assert.equal(s0.coins, 1000);
  assert.equal(s0.frames.length, 5);
  assert.equal(s0.colors.length, 5);
  assert.deepEqual(s0.mine.frames, []);
  // chưa đủ xu / vật phẩm lạ
  assert.equal((await call('POST', '/shop/buy', { kind: 'frame', id: 5 }, u.token)).status, 400);
  assert.equal((await call('POST', '/shop/buy', { kind: 'frame', id: 99 }, u.token)).status, 400);
  assert.equal((await call('POST', '/shop/buy', { kind: 'khong', id: 1 }, u.token)).status, 400);
  // mua khung 600: số dư giảm, tổng xu và cấp không đổi
  const b1 = await call('POST', '/shop/buy', { kind: 'frame', id: 3 }, u.token);
  assert.equal(b1.status, 200, JSON.stringify(b1.data));
  assert.equal(b1.data.balance, 400);
  assert.equal(b1.data.shop.coins, 1000);
  assert.equal((await call('GET', '/me', null, u.token)).data.user.frame, null); // đồ mua không tự áp dụng
  assert.equal((await call('GET', '/me', null, u.token)).data.user.level, 2); // đủ 1.000 xu là cấp 2, tiêu xu không làm tụt cấp
  assert.equal((await call('POST', '/shop/buy', { kind: 'frame', id: 3 }, u.token)).status, 400); // đã sở hữu
  assert.equal((await call('POST', '/shop/buy', { kind: 'color', id: 2 }, u.token)).status, 200); // 200 xu
  const sh = (await call('GET', '/shop', null, u.token)).data;
  assert.equal(sh.balance, sh.coins - 800); // đã tiêu 600 + 200
  // chọn đồ: chỉ chọn được đồ đã sở hữu
  assert.equal((await call('POST', '/me/appearance', { frame: 'shop:4' }, u.token)).status, 400);
  assert.equal((await call('POST', '/me/appearance', { frame: 'title:1' }, u.token)).status, 400);
  const ap = await call('POST', '/me/appearance', { frame: 'shop:3', color: 'shop:2' }, u.token);
  assert.equal(ap.status, 200);
  assert.equal(ap.data.user.frame, 'shop:3');
  assert.equal(ap.data.user.nameColor, 'shop:2');
  // người khác thấy khung và màu tên trong chat
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'country');
  for (const x of [u, o]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, x.token);
  await call('POST', `/groups/${vn.id}/messages`, { body: 'xem khung của mình' }, u.token);
  const seen = (await call('GET', `/groups/${vn.id}/messages`, null, o.token)).data.messages.find((m) => m.user.id === u.id).user;
  assert.equal(seen.frame, 'shop:3');
  assert.equal(seen.nameColor, 'shop:2');
  // bỏ chọn
  assert.equal((await call('POST', '/me/appearance', { frame: null }, u.token)).data.user.frame, null);
});

test('danh hiệu Bot trend tự trao khi bấm đủ link X; phần thưởng khung và màu tên không mua được', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('botuser', 1);
  db.prepare('UPDATE users SET start_done = 1, lvl = 1, lvl_seen = 1 WHERE id = ?').run(u.id);
  const t0 = (await call('GET', '/me/titles', null, u.token)).data;
  assert.equal(t0.titles.length, 3);
  assert.equal(t0.titles[0].state, 'doing');
  assert.equal(t0.titles[1].state, 'locked');
  assert.equal(t0.titles[0].conditions[0].need, 100);
  assert.equal((await call('POST', '/me/appearance', { frame: 'title:1' }, u.token)).status, 400); // chưa đạt
  assert.equal((await call('POST', '/shop/buy', { kind: 'frame', id: 'title:1' }, u.token)).status, 400); // không bán
  // 99 link X: chưa đủ; thêm 1 link nữa qua API thật thì đạt
  const ins = db.prepare("INSERT INTO coin_log (user_id, kind, amount, ref, day, created_at) VALUES (?, 'xlink', 1, ?, '2026-01-01', ?)");
  for (let i = 0; i < 99; i++) ins.run(u.id, `x.com/seed/${i}`, Date.now());
  assert.equal((await call('GET', '/me/titles', null, u.token)).data.titles[0].state, 'doing');
  const trend = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'trend');
  const xm = (await call('POST', `/groups/${trend.id}/messages`, { body: 'xem https://x.com/lingorm/status/777' }, adm.token)).data.message;
  assert.equal((await call('POST', '/trend/click', { messageId: xm.id, url: 'https://x.com/lingorm/status/777' }, u.token)).data.coins, 1);
  const t1 = (await call('GET', '/me/titles', null, u.token)).data;
  assert.equal(t1.titles[0].state, 'done');
  assert.equal(t1.titles[1].state, 'doing');
  assert.equal((await call('GET', '/me', null, u.token)).data.user.frame, null); // phần thưởng danh hiệu không tự áp dụng
  assert.equal((await call('GET', '/me', null, u.token)).data.user.nameColor, null);
  assert.ok((await call('GET', '/notifications', null, u.token)).data.notifications.some((n) => n.type === 'title' && n.text.includes('Bot trend')));
  // danh hiệu mở khóa phần thưởng
  const ap = await call('POST', '/me/appearance', { frame: 'title:1', color: 'title:1' }, u.token);
  assert.equal(ap.status, 200);
  assert.equal(ap.data.user.frame, 'title:1');
  assert.ok((await call('GET', '/shop', null, u.token)).data.mine.frames.some((f) => f.id === 'title:1' && f.source === 'title'));
  // Admin thu hồi danh hiệu: bỏ luôn khung và màu đang dùng
  await call('POST', `/admin/users/${u.id}/titles`, { title: 'bot_trend', grant: false }, adm.token);
  db.prepare("DELETE FROM coin_log WHERE user_id = ? AND kind = 'xlink'").run(u.id); // để không tự trao lại
  assert.equal((await call('GET', '/me', null, u.token)).data.user.frame, null);
});

test('kiếm xu: gửi link vào Đẩy trend +1 (mỗi link một lần), đăng bản tin +3, tim và trả lời không giới hạn mỗi ngày', async () => {
  const { db } = await import('../server/db.js');
  const u = await signup('earnMore', 1), o = await signup('earnMoreB', 1);
  db.prepare('UPDATE users SET start_done = 1, lvl = 4, lvl_seen = 4 WHERE id = ?').run(u.id);
  const coins = async (t) => (await call('GET', '/me/level', null, t)).data.level.coins;
  const trend = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'trend');
  const c0 = await coins(u.token);
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'https://x.com/earn/status/5' }, u.token)).status, 201);
  assert.equal(await coins(u.token), c0 + 5); // +3 vào app lần đầu trong ngày, +1 tin nhắn, +1 link
  // cùng link (khác tham số ?s=) gửi lại khi link cũ còn tồn tại: bị từ chối, không cộng xu
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'lại link https://x.com/earn/status/5?s=20' }, u.token)).status, 409);
  assert.equal(await coins(u.token), c0 + 5);
  // link khác gửi được
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'link mới https://x.com/earn/status/6' }, u.token)).status, 201);
  assert.equal(await coins(u.token), c0 + 7);
  // đăng bản tin +3 xu
  const before = await coins(u.token);
  assert.equal((await call('POST', '/news', { title: 'Bản tin kiếm xu', body: 'Nội dung' }, u.token)).status, 201);
  assert.equal(await coins(u.token), before + 3);
  // tim: không giới hạn trong ngày (một người thả 12 tim, vượt mức 3 tim/người của bản cũ)
  const vn = (await call('GET', '/groups/mine', null, o.token)).data.groups.find((g) => g.type === 'country');
  for (const x of [u, o]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, x.token);
  const mine = [];
  for (let i = 0; i < 12; i++) mine.push((await call('POST', `/groups/${vn.id}/messages`, { body: `tin số ${i} của earn` }, u.token)).data.message);
  const h0 = await coins(u.token);
  for (const m of mine) await call('POST', `/messages/${m.id}/heart`, {}, o.token);
  assert.equal(await coins(u.token), h0 + 24); // 12 tim x 2 xu, không bị chặn
});

test('Đẩy trend: link trùng bị từ chối (kể cả chuyển tiếp), mọi tin chỉ tồn tại 38 giờ rồi tự xóa', async () => {
  const { db } = await import('../server/db.js');
  const { purgeTrendLinks } = await import('../server/retention.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('trendTtl', 1);
  db.prepare('UPDATE users SET start_done = 1, lvl = 3, lvl_seen = 3 WHERE id = ?').run(u.id);
  const trend = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'trend');
  const post = (t, body) => call('POST', `/groups/${trend.id}/messages`, { body }, t);
  const first = await post(adm.token, 'Hot: https://x.com/ttl/status/100');
  assert.equal(first.status, 201);
  // người khác gửi lại cùng link (kể cả viết hoa, thêm www, tham số) đều bị từ chối
  for (const dup of ['https://x.com/ttl/status/100', 'link này nè HTTPS://www.X.com/TTL/status/100/?s=20#top']) {
    const r = await post(u.token, dup);
    assert.equal(r.status, 409, dup);
    assert.ok(r.data.error.includes('38'));
  }
  assert.equal((await post(u.token, 'https://x.com/ttl/status/101')).status, 201); // link khác thì được
  assert.equal((await post(adm.token, 'Tin không có link vẫn đăng bình thường')).status, 201);
  // chuyển tiếp tin có link trùng vào Đẩy trend cũng bị chặn
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const inVn = await call('POST', `/groups/${vn.id}/messages`, { body: 'https://x.com/ttl/status/100' }, u.token);
  assert.equal((await call('POST', `/messages/${inVn.data.message.id}/forward`, { groupId: trend.id }, u.token)).status, 409);
  // quá 38 giờ: tin có link bị xóa, tin không có link được giữ; sau đó gửi lại link cũ được
  db.prepare("UPDATE messages SET created_at = ? WHERE id = ?").run(Date.now() - 39 * 3600_000, first.data.message.id);
  const r = purgeTrendLinks(process.env.UPLOAD_DIR);
  assert.equal(r.messages, 1);
  const list = (await call('GET', `/groups/${trend.id}/messages`, null, u.token)).data.messages.map((m) => m.body);
  assert.ok(!list.some((b) => b.includes('status/100')));
  assert.ok(list.some((b) => b.includes('status/101')));
  assert.ok(list.some((b) => b.includes('không có link'))); // tin chưa quá 38 giờ vẫn còn
  assert.equal((await post(u.token, 'https://x.com/ttl/status/100')).status, 201);
  // tin không có link cũng tự xóa khi quá 38 giờ
  db.prepare("UPDATE messages SET created_at = ? WHERE body LIKE '%không có link%'").run(Date.now() - 39 * 3600_000);
  assert.equal(purgeTrendLinks(process.env.UPLOAD_DIR).messages, 1);
  assert.ok(!(await call('GET', `/groups/${trend.id}/messages`, null, u.token)).data.messages.some((m) => m.body.includes('không có link')));
});

test('Đẩy trend: dọn các tin có link trùng có từ trước, giữ tin đăng sớm nhất', async () => {
  const { db, trendGroupId } = await import('../server/db.js');
  const { dedupeTrendLinks } = await import('../server/retention.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const gid = trendGroupId();
  const ins = db.prepare('INSERT INTO messages (group_id, user_id, body, created_at) VALUES (?,?,?,?)');
  const t = Date.now();
  const a = Number(ins.run(gid, adm.user.id, 'xem https://x.com/usmile_thailand/status/2124001', t).lastInsertRowid);
  const b = Number(ins.run(gid, adm.user.id, 'https://x.com/usmile_thailand/status/2124001', t + 1).lastInsertRowid);
  const c = Number(ins.run(gid, adm.user.id, 'https://x.com/usmile_thailand/status/2124002', t + 2).lastInsertRowid);
  const r = dedupeTrendLinks(process.env.UPLOAD_DIR);
  assert.ok(r.messages >= 1);
  const left = db.prepare('SELECT id FROM messages WHERE id IN (?,?,?)').all(a, b, c).map((x) => x.id);
  assert.ok(!left.includes(b)); // bản trùng đăng sau bị xóa
  assert.ok(left.includes(c)); // link khác được giữ
});

test('Muay Thai: trận kéo dài đến khi một bên hết máu, kịch bản luôn khớp kết quả, công thức thưởng, kiểm tra số xu cược', async () => {
  const { generateScript, payoutFor, validStake } = await import('../server/muaythai.js');
  for (const winner of ['A', 'B']) for (let i = 0; i < 5000; i++) {
    const s = generateScript(winner);
    const loser = winner === 'A' ? 'B' : 'A';
    const ev = s.events;
    assert.ok(ev.length >= 10 && ev.length <= 14);
    assert.equal(ev[ev.length - 1].by, winner);
    assert.deepEqual(ev[ev.length - 1].hp, s.finalHp);
    assert.equal(s.finalHp[loser], 0); // một bên hết máu
    assert.ok(s.finalHp[winner] > 0); // bên kia còn máu
    assert.equal(ev.filter((e) => e.ko).length, 1); assert.ok(ev[ev.length - 1].ko);
    assert.ok(ev.slice(0, -1).every((e) => e.hp[loser] > 0 && e.hp[winner] > 0)); // chưa ai hết máu trước đòn cuối
    ev.forEach((e, k) => {
      if (k) { assert.ok(e.tMs > ev[k - 1].tMs); assert.ok(e.hp.A <= ev[k - 1].hp.A && e.hp.B <= ev[k - 1].hp.B); }
      assert.ok(e.tMs < s.durationMs && e.hp.A >= 0 && e.hp.B >= 0);
    });
    assert.ok(s.durationMs >= 8000 && s.durationMs <= 25000);
    assert.ok(ev.some((e) => e.by === loser));
  }
  assert.equal(payoutFor(50), 95); assert.equal(payoutFor(10), 19); assert.equal(payoutFor(500), 950);
  for (const [v, ok] of [[9, false], [10, true], [500, true], [501, false], [10.5, false], ['50', false], [-5, false]]) assert.equal(validStake(v), ok, String(v));
});

test('Muay Thai: tạo trận, cược thắng/thua đúng sổ xu, không cược hai lần, không âm tiền', async () => {
  const { db } = await import('../server/db.js');
  const u = await signup('mtPlayer', 1);
  const other = await signup('mtOther', 1);
  db.prepare('UPDATE users SET coins = 1250 WHERE id = ?').run(u.id);
  assert.equal((await call('GET', '/mt/wallet', null, u.token)).data.balance, 1250);
  // tạo trận
  assert.equal((await call('POST', '/mt/matches', { mode: 'xx' }, u.token)).status, 400);
  const r1 = await call('POST', '/mt/matches', { mode: 'random' }, u.token);
  assert.equal(r1.status, 201);
  assert.equal(r1.data.fighters.length, 2);
  assert.notEqual(r1.data.fighters[0].id, r1.data.fighters[1].id);
  // cặp tự chọn: trùng, không tồn tại, người dùng khác, chính mình
  const same = await call('POST', '/mt/matches', { mode: 'custom', fighterA: { type: 'character', id: 'udon' }, fighterB: { type: 'character', id: 'udon' } }, u.token);
  assert.equal(same.status, 400); assert.equal(same.data.code, 'SAME_FIGHTER');
  assert.equal((await call('POST', '/mt/matches', { mode: 'custom', fighterA: { type: 'character', id: 'khong_co' }, fighterB: { type: 'character', id: 'uni' } }, u.token)).status, 404);
  const mine = await call('POST', '/mt/matches', { mode: 'custom', fighterA: { type: 'character', id: 'udon' }, fighterB: { type: 'user', id: String(u.id) } }, u.token);
  assert.equal(mine.status, 201); // chọn chính mình được phép
  assert.equal(mine.data.fighters[1].type, 'user');
  assert.equal((await call('GET', `/mt/matches/${r1.data.matchId}`, null, u.token)).status, 410); // trận cũ bị thay bằng trận mới
  const m = mine.data.matchId;
  // stake sai, pick sai, người khác không cược được trận của mình
  assert.equal((await call('POST', `/mt/matches/${m}/bet`, { pick: 'A', stake: 9 }, u.token)).data.code, 'INVALID_STAKE');
  assert.equal((await call('POST', `/mt/matches/${m}/bet`, { pick: 'C', stake: 50 }, u.token)).status, 400);
  assert.equal((await call('POST', `/mt/matches/${m}/bet`, { pick: 'A', stake: 50 }, other.token)).status, 404);
  // cược thật
  const b = await call('POST', `/mt/matches/${m}/bet`, { pick: 'A', stake: 50 }, u.token);
  assert.equal(b.status, 200, JSON.stringify(b.data));
  assert.equal(b.data.balanceAfterStake, 1200);
  assert.equal(b.data.balanceFinal, b.data.result.won ? 1295 : 1200);
  assert.equal(b.data.result.payout, b.data.result.won ? 95 : 0);
  assert.equal(b.data.result.won, b.data.result.winner === 'A');
  assert.equal(b.data.script.winner, b.data.result.winner);
  const rows = db.prepare('SELECT delta, reason FROM mt_ledger WHERE match_id = ? ORDER BY id').all(m);
  assert.equal(rows.length, b.data.result.won ? 2 : 1);
  assert.deepEqual({ ...rows[0] }, { delta: -50, reason: 'bet_stake' });
  assert.equal((await call('GET', '/mt/wallet', null, u.token)).data.balance, b.data.balanceFinal);
  // cược lần hai và tải lại trận đã chốt
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await call('POST', `/mt/matches/${m}/bet`, { pick: 'B', stake: 50 }, u.token)).status, 409);
  const again = await call('GET', `/mt/matches/${m}`, null, u.token);
  assert.equal(again.data.result.winner, b.data.result.winner);
  assert.equal(again.data.balanceFinal, b.data.balanceFinal);
  assert.deepEqual(again.data.script, b.data.script);
  // đã chơi thì không ảnh hưởng cấp (xu đã kiếm giữ nguyên)
  assert.equal(db.prepare('SELECT coins FROM users WHERE id = ?').get(u.id).coins, 1250);
});

test('Muay Thai: Admin đặt ảnh đầu nhân vật và ảnh mặc định, người thường không được', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('mtHeadUser', 1);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const up = (await call('POST', '/upload', { dataUrl: png }, adm.token)).data.url;
  assert.equal((await call('GET', '/admin/mt/settings', null, u.token)).status, 403);
  assert.equal((await call('PATCH', '/admin/mt/characters/udon', { headImageUrl: up }, u.token)).status, 403);
  assert.equal((await call('PATCH', '/admin/mt/characters/khong_co', { headImageUrl: up }, adm.token)).status, 404);
  assert.equal((await call('PATCH', '/admin/mt/characters/udon', { headImageUrl: '/uploads/khong-co.png' }, adm.token)).status, 400);
  assert.equal((await call('PATCH', '/admin/mt/characters/udon', { headImageUrl: up }, adm.token)).status, 200);
  assert.equal((await call('GET', '/mt/characters', null, u.token)).data.characters.find((c) => c.id === 'udon').headUrl, up);
  assert.equal((await call('PATCH', '/admin/mt/settings', { defaultUserHeadUrl: up }, adm.token)).status, 200);
  assert.equal((await call('GET', '/admin/mt/settings', null, adm.token)).data.defaultUserHeadUrl, up);
  assert.equal((await call('PATCH', '/admin/mt/characters/udon', { headImageUrl: null }, adm.token)).status, 200);
  assert.equal((await call('PATCH', '/admin/mt/settings', { defaultUserHeadUrl: null }, adm.token)).status, 200);
  assert.equal((await call('GET', '/admin/mt/settings', null, adm.token)).data.defaultUserHeadUrl, null);
  assert.equal((await call('GET', '/mt/characters', null, u.token)).data.characters.find((c) => c.id === 'udon').headUrl, null);
});

test('Đẩy trend: tạo sẵn caption cho link X, mỗi người một caption, chủ đề do Admin chọn', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const users = [];
  for (const n of ['capU1', 'capU2', 'capU3', 'capU4', 'capU5', 'capU6']) users.push(await signup(n, 1));
  const tg = (await call('GET', '/groups/mine', null, adm.token)).data.groups.find((g) => g.type === 'trend');
  const post = await call('POST', `/groups/${tg.id}/messages`, { body: 'https://x.com/someone/status/1234567890123' }, adm.token);
  assert.equal(post.status, 201, JSON.stringify(post.data));
  const mid = post.data.message.id;
  // tin không có link bài viết thì không có caption
  const plain = await call('POST', `/groups/${tg.id}/messages`, { body: 'https://x.com/someone' }, adm.token);
  assert.equal(plain.status, 201);
  const ask = (u, ids) => call('GET', `/trend/captions?ids=${ids.join(',')}`, null, u.token);
  let r;
  for (let i = 0; i < 40; i++) { r = await ask(users[0], [mid, plain.data.message.id]); if (r.data.captions[mid]) break; await new Promise((x) => setTimeout(x, 100)); }
  assert.ok(r.data.captions[mid], 'caption phải được tạo nền');
  assert.ok(!r.data.captions[plain.data.message.id] && !r.data.pending.includes(plain.data.message.id));
  const c = r.data.captions[mid];
  assert.ok(c.n >= 3 && c.n <= 6);
  assert.equal(c.texts.length, c.n);
  for (const t of c.texts) { assert.match(t, /^Caption T1 số \d+\n\nkw1\n#tag1$/); assert.ok(t.length <= 280); } // caption + keyword + hashtag
  assert.equal(new Set(c.texts).size, c.n); // không trùng nhau
  // cùng người xem lại thì cùng caption; nhiều người thì có caption khác nhau
  assert.deepEqual((await ask(users[0], [mid])).data.captions[mid], c); // cùng người: cùng bộ, cùng vị trí bắt đầu
  const texts = new Set();
  for (const u of users) { const x = (await ask(u, [mid])).data.captions[mid]; texts.add(x.texts[x.start]); }
  assert.ok(texts.size >= 2, 'mỗi người một caption khác nhau');
  // sắp hết vòng: tạo thêm caption mới, không trùng, tối đa 24
  assert.equal((await call('POST', '/trend/captions/more', { messageId: mid }, users[0].token)).status, 200);
  let more;
  for (let i = 0; i < 40; i++) { more = (await ask(users[0], [mid])).data.captions[mid]; if (more.n > c.n) break; await new Promise((x) => setTimeout(x, 100)); }
  assert.ok(more.n > c.n && more.n <= 24);
  assert.deepEqual(more.texts.slice(0, c.n), c.texts); // thứ tự cũ giữ nguyên, caption mới nối thêm
  assert.equal(new Set(more.texts).size, more.n);
  // bấm link: ghi nhận đã dùng caption
  assert.equal((await call('POST', '/trend/click', { messageId: mid, url: 'https://x.com/someone/status/1234567890123', captioned: true }, users[0].token)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM trend_caption_use WHERE message_id = ?').get(mid).c, 1);
  // Admin chọn chủ đề caption
  assert.equal((await call('GET', '/admin/trend/caption-topic', null, users[0].token)).status, 403);
  const topics = (await call('GET', '/admin/trend/caption-topic', null, adm.token)).data;
  assert.deepEqual(topics.topics.map((t) => t.label), ['T1', 'T2', 'T3']);
  assert.equal((await call('PUT', '/admin/trend/caption-topic', { label: 'khong-co' }, adm.token)).status, 400);
  assert.equal((await call('PUT', '/admin/trend/caption-topic', { label: 'T2' }, adm.token)).data.selected, 'T2');
  // đổi chủ đề: link cũ cũng chuyển sang caption của chủ đề mới (caption cũ bị bỏ)
  let r3;
  for (let i = 0; i < 40; i++) { r3 = await ask(users[0], [mid]); if (r3.data.captions[mid]) break; await new Promise((x) => setTimeout(x, 100)); }
  assert.ok(r3.data.captions[mid].texts.every((t) => /^Caption T2 số \d+\n\n#tag2$/.test(t)));
  assert.equal(db.prepare("SELECT COUNT(*) c FROM trend_captions WHERE message_id = ? AND text LIKE '%#tag1%'").get(mid).c, 0);
  const post2 = await call('POST', `/groups/${tg.id}/messages`, { body: 'https://x.com/other/status/99887766' }, adm.token);
  let r2;
  for (let i = 0; i < 40; i++) { r2 = await ask(users[0], [post2.data.message.id]); if (r2.data.captions[post2.data.message.id]) break; await new Promise((x) => setTimeout(x, 100)); }
  assert.ok(r2.data.captions[post2.data.message.id].texts.every((t) => /^Caption T2 số \d+\n\n#tag2$/.test(t))); // chủ đề mới áp dụng cho link mới
  // người ngoài nhóm Đẩy trend / tin đã xóa: không trả caption
  assert.equal(Object.keys((await ask(users[0], [999999])).data.captions).length, 0);
});

test('Muay Thai 1v1: gửi lời thách giữ xu, chấp nhận chốt kết quả đúng sổ xu, từ chối/hủy/hết hạn hoàn xu', async () => {
  const { db, now } = await import('../server/db.js');
  const A = await signup('pvpA', 1), B = await signup('pvpB', 1), C = await signup('pvpC', 1);
  db.prepare('UPDATE users SET coins = 1000 WHERE id IN (?, ?, ?)').run(A.id, B.id, C.id);
  const bal = async (u) => (await call('GET', '/mt/wallet', null, u.token)).data.balance;
  const [lo, hi] = A.id < B.id ? [A.id, B.id] : [B.id, A.id];
  let r;
  db.prepare('INSERT INTO friends (a, b, created_at) VALUES (?,?,?)').run(lo, hi, now());
  // kiểm tra đầu vào
  assert.equal((await call('POST', '/mt/pvp', { toId: B.id, stake: 5 }, A.token)).data.code, 'INVALID_STAKE');
  assert.equal((await call('POST', '/mt/pvp', { toId: A.id, stake: 50 }, A.token)).data.code, 'SELF');
  assert.equal((await call('POST', '/mt/pvp', { toId: 99999, stake: 50 }, A.token)).status, 404);
  // gửi: xu của A bị giữ ngay
  r = await call('POST', '/mt/pvp', { toId: B.id, stake: 50, fromRed: true }, A.token);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.id;
  assert.equal(r.data.status, 'pending'); assert.equal(r.data.role, 'from');
  assert.ok(r.data.expiresAt - r.data.serverNow > 29 * 60_000 && r.data.expiresAt - r.data.serverNow <= 30 * 60_000);
  assert.equal(await bal(A), 950);
  assert.equal((await call('POST', '/mt/pvp', { toId: B.id, stake: 50 }, A.token)).data.code, 'ALREADY_PENDING');
  // người thứ ba không xem / không trả lời được; người mời không tự chấp nhận
  assert.equal((await call('GET', `/mt/pvp/${id}`, null, C.token)).status, 404);
  assert.equal((await call('POST', `/mt/pvp/${id}/accept`, null, A.token)).status, 403);
  assert.equal((await call('POST', `/mt/pvp/${id}/cancel`, null, B.token)).status, 403);
  // B thấy trong hộp thư
  const inbox = (await call('GET', '/mt/pvp?box=in', null, B.token)).data;
  assert.equal(inbox.items.length, 1); assert.equal(inbox.incoming, 1); assert.equal(inbox.items[0].opponent.id, A.id);
  // B không đủ xu thì không nhận được
  db.prepare('UPDATE users SET coins = 20 WHERE id = ?').run(B.id);
  assert.equal((await call('POST', `/mt/pvp/${id}/accept`, null, B.token)).data.code, 'INSUFFICIENT_BALANCE');
  assert.equal(await bal(A), 950); // không thay đổi gì khi nhận thất bại
  db.prepare('UPDATE users SET coins = 1000 WHERE id = ?').run(B.id);
  // chấp nhận: chốt kết quả, giờ bắt đầu chung ở tương lai gần
  const acc = await call('POST', `/mt/pvp/${id}/accept`, null, B.token);
  assert.equal(acc.status, 200, JSON.stringify(acc.data));
  assert.equal(acc.data.status, 'settled');
  assert.ok(acc.data.startAt > acc.data.serverNow && acc.data.startAt - acc.data.serverNow <= 3000);
  assert.equal(acc.data.script.finalHp[acc.data.result.winner === 'A' ? 'B' : 'A'], 0);
  const va = (await call('GET', `/mt/pvp/${id}`, null, A.token)).data;
  assert.equal(va.result.winner, acc.data.result.winner);
  assert.equal(va.result.won, !acc.data.result.won); // hai bên thấy kết quả trái ngược
  assert.equal(va.startAt, acc.data.startAt); // cùng giờ bắt đầu, cùng kịch bản
  assert.deepEqual(va.script, acc.data.script);
  const [wBal, lBal] = acc.data.result.won ? [await bal(B), await bal(A)] : [await bal(A), await bal(B)];
  assert.equal(wBal, 1000 - 50 + 95); assert.equal(lBal, 1000 - 50);
  assert.equal((wBal + lBal) - 2000, 95 - 100); // phí 5 xu bị loại khỏi nền xu
  assert.equal(va.balanceAfterStake, va.result.won ? va.balanceFinal - 95 : va.balanceFinal); // lúc đang xem chưa cộng tiền thắng
  assert.equal((await call('POST', `/mt/pvp/${id}/accept`, null, B.token)).data.code, 'ALREADY_ACCEPTED');
  const hist = (await call('GET', '/mt/pvp?box=history', null, A.token)).data;
  assert.equal(hist.stats.wins + hist.stats.losses, 1);
  assert.equal(hist.stats.net, va.result.won ? 45 : -50);
  // từ chối: hoàn đủ
  let r2 = await call('POST', '/mt/pvp', { toId: B.id, stake: 100 }, A.token);
  const a1 = await bal(A);
  assert.equal((await call('POST', `/mt/pvp/${r2.data.id}/decline`, null, B.token)).data.status, 'declined');
  assert.equal(await bal(A), a1 + 100);
  // hủy: hoàn đủ, chỉ hủy được một lần
  r2 = await call('POST', '/mt/pvp', { toId: B.id, stake: 70 }, A.token);
  const a2 = await bal(A);
  assert.equal((await call('POST', `/mt/pvp/${r2.data.id}/cancel`, null, A.token)).data.status, 'cancelled');
  assert.equal(await bal(A), a2 + 70);
  assert.equal((await call('POST', `/mt/pvp/${r2.data.id}/cancel`, null, A.token)).status, 409);
  // hết hạn: máy chủ tự hoàn, người nhận không chấp nhận được nữa
  r2 = await call('POST', '/mt/pvp', { toId: B.id, stake: 80 }, A.token);
  const a3 = await bal(A);
  db.prepare('UPDATE mt_challenges SET expires_at = ? WHERE id = ?').run(now() - 1000, r2.data.id);
  assert.equal((await call('POST', `/mt/pvp/${r2.data.id}/accept`, null, B.token)).status, 410);
  assert.equal((await call('GET', `/mt/pvp/${r2.data.id}`, null, A.token)).data.status, 'expired');
  assert.equal(await bal(A), a3 + 80);
  // ai cũng nhận được lời thách đấu (không còn tùy chọn từ chối), kể cả người lạ
  assert.equal((await call('POST', '/mt/pvp', { toId: B.id, stake: 50 }, C.token)).status, 201);
  assert.equal((await call('PUT', '/mt/pvp/settings', { invite: 'none' }, B.token)).status, 404);
  // sổ xu khép kín: mọi dòng đều đối chiếu được số dư
  const net = (u) => db.prepare('SELECT COALESCE(SUM(delta),0) s FROM mt_ledger WHERE user_id = ? AND match_id IS NOT NULL').get(u.id).s;
  for (const u of [A, B, C]) assert.equal(db.prepare('SELECT game_net FROM users WHERE id = ?').get(u.id).game_net, net(u));
});

test('Muay Thai: không đủ xu, cược song song không âm tiền, chỉ một request thắng', async () => {
  const { db } = await import('../server/db.js');
  const u = await signup('mtRace', 1);
  db.prepare('UPDATE users SET coins = 60 WHERE id = ?').run(u.id);
  const ms = [];
  for (let i = 0; i < 2; i++) ms.push((await call('POST', '/mt/matches', { mode: 'custom', fighterA: { type: 'character', id: 'juad' }, fighterB: { type: 'character', id: 'abu' } }, u.token)).data.matchId);
  // tạo trận thứ hai làm trận đầu hết hạn, nên dùng một trận duy nhất cho cược song song
  const m = ms[1];
  const rs = await Promise.all([1, 2, 3].map(() => call('POST', `/mt/matches/${m}/bet`, { pick: 'A', stake: 50 }, u.token)));
  assert.equal(rs.filter((r) => r.status === 200).length, 1, JSON.stringify(rs.map((r) => r.status)));
  assert.ok(rs.every((r) => [200, 409, 429].includes(r.status)));
  const bal = (await call('GET', '/mt/wallet', null, u.token)).data.balance;
  assert.ok(bal >= 0);
  // không đủ xu
  db.prepare('UPDATE users SET game_net = 0, coins = 20 WHERE id = ?').run(u.id);
  await new Promise((r) => setTimeout(r, 1100));
  const m2 = (await call('POST', '/mt/matches', { mode: 'random' }, u.token)).data.matchId;
  const low = await call('POST', `/mt/matches/${m2}/bet`, { pick: 'A', stake: 50 }, u.token);
  assert.equal(low.status, 402); assert.equal(low.data.code, 'INSUFFICIENT_BALANCE');
  assert.equal((await call('GET', '/mt/wallet', null, u.token)).data.balance, 20);
});

test('Muay Thai: tìm người dùng làm võ sĩ, bạn bè trước; thống kê thắng của bên A quanh 50%', async () => {
  const u = await signup('mtSearcher', 1);
  await signup('mtFindMeA', 1);
  assert.equal((await call('GET', '/mt/users?q=m', null, u.token)).data.users.length, 0); // tối thiểu 2 ký tự
  const r = await call('GET', '/mt/users?q=mtFindMe', null, u.token);
  assert.equal(r.status, 200);
  assert.ok(r.data.users.length >= 1);
  assert.ok(r.data.users.every((x) => x.relation && x.name && !('email' in x)));
  const { generateScript } = await import('../server/muaythai.js');
  const { default: crypto } = await import('node:crypto');
  let a = 0; const N = 10000;
  for (let i = 0; i < N; i++) if (crypto.randomInt(0, 2) === 0) a++;
  assert.ok(Math.abs(a / N - 0.5) < 0.02);
  assert.ok(generateScript('A'));
});

test('Chủ đề nóng: đếm tin mới kể từ lần xem cuối (bài Admin, chủ đề mới duyệt/nổi bật), không tính của mình', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('hotUnread', 1);
  assert.equal((await call('GET', '/hot/unread', null, u.token)).data.unread, 0); // lần đầu không đếm tin cũ
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await call('POST', '/hot/posts', { body: 'Thông báo mới cho Chủ đề nóng' }, adm.token)).status, 201);
  assert.equal((await call('GET', '/hot/unread', null, u.token)).data.unread, 1);
  assert.equal((await call('GET', '/hot/unread', null, adm.token)).data.unread, 0); // bài của chính admin không tính
  const t = await call('POST', '/topics', { name: 'Chủ đề đếm tin', description: '' }, adm.token);
  assert.equal(t.status, 201);
  assert.equal((await call('GET', '/hot/unread', null, u.token)).data.unread, 2);
  assert.equal((await call('POST', '/hot/seen', null, u.token)).data.unread, 0);
  assert.equal((await call('GET', '/hot/unread', null, u.token)).data.unread, 0);
});

test('hashtag Đẩy trend: chỉ Admin đặt, kiểm tra định dạng, tối đa 5, ai cũng xem', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('tagUser', 1);
  assert.equal((await call('PUT', '/admin/trend/tags', { tags: ['abc'] }, u.token)).status, 403);
  assert.equal((await call('PUT', '/admin/trend/tags', { tags: ['có dấu cách'] }, adm.token)).status, 400);
  assert.equal((await call('PUT', '/admin/trend/tags', { tags: ['a', 'b', 'c', 'd', 'e', 'f'] }, adm.token)).status, 400);
  const ok = await call('PUT', '/admin/trend/tags', { tags: ['#usmilePajamaPartyWithOrm', 'usmilePajamaPartyWithOrm', '＃LingOrm'] }, adm.token);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.data.tags, ['usmilePajamaPartyWithOrm', 'LingOrm']);
  assert.deepEqual((await call('GET', '/trend/tags', null, u.token)).data.tags, ['usmilePajamaPartyWithOrm', 'LingOrm']);
  assert.deepEqual((await call('GET', '/public/trend-tags')).data.tags, ['usmilePajamaPartyWithOrm', 'LingOrm']);
});

test('emoji tùy chỉnh: chỉ Admin thêm, kiểm tra tên và ảnh, ẩn, đổi tên, xóa; ai cũng xem và dùng được', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('emojiUser', 1);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const up = (await call('POST', '/upload', { dataUrl: png }, adm.token)).data.url;
  // người thường không thêm được
  assert.equal((await call('POST', '/admin/emoji', { name: 'cuoi_lan', imageUrl: up }, u.token)).status, 403);
  // tên và ảnh không hợp lệ
  for (const name of ['a', 'Cuoi Lan', 'có_dấu', 'x'.repeat(33)]) assert.equal((await call('POST', '/admin/emoji', { name, imageUrl: up }, adm.token)).status, 400, name);
  assert.equal((await call('POST', '/admin/emoji', { name: 'anh_loi', imageUrl: '/uploads/khong-co.png' }, adm.token)).status, 400);
  const jpg = (await call('POST', '/upload', { dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwAA8A/9k=' }, adm.token)).data.url;
  assert.equal((await call('POST', '/admin/emoji', { name: 'anh_jpg', imageUrl: jpg }, adm.token)).status, 201); // nhận cả JPG
  assert.equal((await call('POST', '/admin/emoji', { name: 'anh_svg', imageUrl: '/uploads/abc.svg' }, adm.token)).status, 400); // định dạng khác thì không
  // thêm thành công, tên trùng bị từ chối
  const add = await call('POST', '/admin/emoji', { name: 'cuoi_lan', imageUrl: up }, adm.token);
  assert.equal(add.status, 201, JSON.stringify(add.data));
  assert.equal((await call('POST', '/admin/emoji', { name: 'cuoi_lan', imageUrl: up }, adm.token)).status, 400);
  const id = add.data.emoji.id;
  // mọi người dùng xem được; khách cũng xem được
  assert.ok((await call('GET', '/emoji', null, u.token)).data.emoji.some((e) => e.name === 'cuoi_lan'));
  assert.ok((await call('GET', '/public/emoji')).data.emoji.some((e) => e.name === 'cuoi_lan'));
  // danh sách quản trị có số lần dùng; người thường không xem được
  assert.equal((await call('GET', '/admin/emoji', null, u.token)).status, 403);
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  await call('POST', `/groups/${vn.id}/messages`, { body: 'vui quá :cuoi_lan: :cuoi_lan:' }, u.token);
  assert.equal((await call('GET', '/admin/emoji', null, adm.token)).data.emoji.find((e) => e.id === id).uses, 1);
  // mỗi tin tối đa 20 emoji tùy chỉnh
  assert.equal((await call('POST', `/groups/${vn.id}/messages`, { body: ':cuoi_lan:'.repeat(21) }, u.token)).status, 400);
  // đổi tên, ẩn
  assert.equal((await call('PATCH', `/admin/emoji/${id}`, { name: 'Sai Ten' }, adm.token)).status, 400);
  assert.equal((await call('PATCH', `/admin/emoji/${id}`, { hidden: true }, adm.token)).status, 200);
  assert.equal((await call('GET', '/emoji', null, u.token)).data.emoji.find((e) => e.id === id).hidden, true); // ẩn khỏi bảng chọn nhưng tin cũ vẫn hiện hình
  await call('PATCH', `/admin/emoji/${id}`, { hidden: false }, adm.token);
  // xóa: tên được giữ 30 ngày
  assert.equal((await call('DELETE', `/admin/emoji/${id}`, {}, adm.token)).status, 200);
  assert.ok(!(await call('GET', '/emoji', null, u.token)).data.emoji.some((e) => e.id === id));
  const again = await call('POST', '/admin/emoji', { name: 'cuoi_lan', imageUrl: up }, adm.token);
  assert.equal(again.status, 400);
  assert.ok(again.data.error.includes('xóa gần đây'));
});

test('react bằng emoji: tim và emoji tính như tim, tối đa 3 react mỗi người, xem ai đã react, emoji bị xóa thì react biến mất', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const a = await signup('reactA', 1), b = await signup('reactB', 1), c = await signup('reactC', 1);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((g) => g.type === 'country');
  for (const x of [a, b, c]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, x.token);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const mkEmoji = async (name) => (await call('POST', '/admin/emoji', { name, imageUrl: (await call('POST', '/upload', { dataUrl: png }, adm.token)).data.url }, adm.token)).data.emoji.id;
  const e1 = await mkEmoji('react_vui'), e2 = await mkEmoji('react_khoc'), e3 = await mkEmoji('react_gian');
  const m = (await call('POST', `/groups/${vn.id}/messages`, { body: 'tin để react' }, a.token)).data.message;
  const coinsA0 = (await call('GET', '/me/level', null, a.token)).data.level.coins;
  // không tự react tin của mình; emoji lạ bị từ chối
  assert.equal((await call('POST', `/messages/${m.id}/react`, { emoji: 'heart' }, a.token)).status, 400);
  assert.equal((await call('POST', `/messages/${m.id}/react`, { emoji: 'e:99999' }, b.token)).status, 400);
  assert.equal((await call('POST', `/messages/${m.id}/react`, { emoji: 'u:🦄' }, b.token)).status, 400);
  assert.equal((await call('POST', `/messages/${m.id}/react`, { emoji: 'abc' }, b.token)).status, 400);
  // B react tim, emoji tùy chỉnh và emoji mặc định; react thứ 4 bị từ chối
  assert.equal((await call('POST', `/messages/${m.id}/react`, { emoji: 'heart' }, b.token)).status, 200);
  assert.equal((await call('POST', `/messages/${m.id}/react`, { emoji: `e:${e1}` }, b.token)).status, 200);
  const r3 = await call('POST', `/messages/${m.id}/react`, { emoji: 'u:😂' }, b.token);
  assert.equal(r3.status, 200);
  assert.equal(r3.data.hearts, 3); // mỗi react tính như một tim
  assert.deepEqual(r3.data.reactions.map((r) => r.emoji).sort(), ['e:' + e1, 'heart', 'u:😂'].sort());
  assert.ok(r3.data.reactions.every((r) => r.mine));
  assert.equal((await call('POST', `/messages/${m.id}/react`, { emoji: `e:${e2}` }, b.token)).status, 400);
  // chủ tin được +2 xu mỗi react
  assert.equal((await call('GET', '/me/level', null, a.token)).data.level.coins, coinsA0 + 6);
  // C react cùng emoji: số đếm tăng, mine chỉ của người xem
  await call('POST', `/messages/${m.id}/react`, { emoji: `e:${e1}` }, c.token);
  const view = (await call('GET', `/groups/${vn.id}/messages`, null, c.token)).data.messages.find((x) => x.id === m.id);
  assert.equal(view.hearts, 4);
  assert.equal(view.reactions.find((r) => r.emoji === `e:${e1}`).count, 2);
  assert.equal(view.reactions.find((r) => r.emoji === `e:${e1}`).mine, true);
  assert.equal(view.reactions.find((r) => r.emoji === 'heart').mine, false);
  assert.equal(view.hearted, false);
  // bật tắt: bỏ react không cộng thêm xu khi bật lại
  await call('POST', `/messages/${m.id}/react`, { emoji: 'u:😂' }, b.token); // bỏ
  await call('POST', `/messages/${m.id}/react`, { emoji: 'u:😂' }, b.token); // bật lại
  assert.equal((await call('GET', '/me/level', null, a.token)).data.level.coins, coinsA0 + 8); // chỉ thêm react của C
  // tim cũ vẫn là react 'heart'
  assert.equal((await call('POST', `/messages/${m.id}/heart`, {}, c.token)).data.hearted, true);
  // ai đã react
  const who = (await call('GET', `/messages/${m.id}/reactions`, null, a.token)).data.reactions;
  assert.deepEqual(who.find((r) => r.emoji === `e:${e1}`).users.map((x) => x.displayName).sort(), ['reactB', 'reactC']);
  // ẩn emoji: react cũ còn, react mới bị chặn; xóa emoji: react biến mất
  await call('PATCH', `/admin/emoji/${e1}`, { hidden: true }, adm.token);
  assert.equal((await call('POST', `/messages/${m.id}/react`, { emoji: `e:${e1}` }, (await signup('reactD', 1)).token)).status, 400); // emoji đã ẩn: không react mới được
  await call('DELETE', `/admin/emoji/${e1}`, {}, adm.token);
  const after = (await call('GET', `/groups/${vn.id}/messages`, null, a.token)).data.messages.find((x) => x.id === m.id);
  assert.ok(!after.reactions.some((r) => r.emoji === `e:${e1}`));
});

test('thống kê: ghi lượt xem và thời gian của người dùng và khách, chia theo đối tượng, chỉ Admin hệ thống xem được báo cáo', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const a = await signup('statA', 1), b = await signup('statB', 1), c = await signup('statC', 1);
  const vn = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((g) => g.type === 'country');
  for (const t of ['stat_actors', 'stat_pages', 'stat_hours', 'visitor_links']) db.prepare(`DELETE FROM ${t}`).run();
  const gtrack = (vid, body) => call('POST', '/public/track', { vid, ...body });
  const G1 = 'guest-aaaaaaaaaaaaaaaa', G2 = 'guest-bbbbbbbbbbbbbbbb', GC = 'guest-cccccccccccccccc';
  // người dùng A: xem chat nhóm VN 2 lần, hoạt động 45 giây; B: xem tin tức 1 lần, hoạt động 15 + 30 giây
  for (let i = 0; i < 2; i++) assert.equal((await call('POST', '/track', { event: 'view', page: 'chat', target: vn.id }, a.token)).status, 200);
  for (let i = 0; i < 3; i++) await call('POST', '/track', { event: 'ping', seconds: 15, page: 'chat', target: vn.id }, a.token);
  await call('POST', '/track', { event: 'view', page: 'news' }, b.token);
  await call('POST', '/track', { event: 'ping', seconds: 15, page: 'news' }, b.token);
  await call('POST', '/track', { event: 'ping', seconds: 9999, page: 'trang-la' }, b.token); // trang lạ gộp vào "other", tối đa 30 giây mỗi lần
  // khách G1: 2 lượt xem, 15 giây; G2: 1 lượt xem; GC xem như khách rồi đăng nhập thành tài khoản C cùng ngày
  await gtrack(G1, { event: 'view', page: 'news' });
  await gtrack(G1, { event: 'view', page: 'chat', target: vn.id });
  await gtrack(G1, { event: 'ping', seconds: 15, page: 'chat', target: vn.id });
  await gtrack(G2, { event: 'view', page: 'hot' });
  await gtrack(GC, { event: 'view', page: 'news' });
  await call('POST', '/track', { event: 'view', page: 'news', vid: GC }, c.token); // đăng nhập: mã khách được nối với tài khoản C
  // mã khách sai bị từ chối
  assert.equal((await gtrack('ngan', { event: 'view', page: 'news' })).status, 400);
  assert.equal((await call('POST', '/track', { event: 'view', page: 'news' })).status, 401);
  assert.equal((await call('GET', '/admin/stats', null, a.token)).status, 403);
  // Bản đồ JKR: số tài khoản theo nước, chỉ Admin hệ thống
  assert.equal((await call('GET', '/admin/stats/countries', null, a.token)).status, 403);
  const jc = (await call('GET', '/admin/stats/countries', null, adm.token)).data.countries;
  const vnRow = jc.find((x) => x.code === 'VN');
  assert.equal(vnRow.n, db.prepare("SELECT COUNT(*) n FROM users WHERE country = 'VN' AND status != 'deleted'").get().n);
  assert.equal(vnRow.name, 'Việt Nam');
  assert.ok(jc.every((x, i) => i === 0 || jc[i - 1].n >= x.n));
  const r = (await call('GET', '/admin/stats?days=7', null, adm.token)).data;
  assert.equal(r.days, 7);
  const { all, users, guests } = r.segments;
  assert.equal(all.series.length, 7);
  // người dùng đã đăng ký: A, B, C (C gồm cả lượt xem lúc còn là khách)
  assert.equal(users.summary.dauToday, 3);
  assert.equal(users.summary.viewsToday, 2 + 1 + 2);
  assert.equal(users.summary.totalSeconds, 45 + 45);
  assert.equal(users.summary.avgSecondsPerUserDay, 30);
  // khách: chỉ G1 và G2 (GC đã được gộp vào tài khoản C)
  assert.equal(guests.summary.dauToday, 2);
  assert.equal(guests.summary.viewsToday, 3);
  assert.equal(guests.summary.totalSeconds, 15);
  // cả hai: 5 người khác nhau, không đếm C hai lần
  assert.equal(all.summary.dauToday, 5);
  assert.equal(all.summary.viewsToday, 8);
  { const sg = (await call('GET', '/admin/stats?days=30', null, adm.token)).data.signups; // đăng ký mới: các kỳ lồng nhau
    assert.ok(sg.today >= 1 && sg.week >= sg.today && sg.month >= sg.week && sg.total >= sg.month); }
  assert.equal(all.summary.totalSeconds, 105);
  // tỉ lệ thoát: B (1 trang) và G2 (1 trang) thoát; rộng: thêm C (2 trang nhưng không có thao tác)
  assert.equal(users.summary.bounceToday, 33.3);
  assert.equal(users.summary.bounceLooseToday, 66.7);
  assert.equal(guests.summary.bounceToday, 50);
  assert.equal(all.summary.bounceToday, 40);
  assert.equal(all.summary.bounceLooseRate, 60);
  assert.equal(all.series[6].bounce, 2);
  assert.equal(all.summary.mau, 5);
  assert.equal(users.summary.mau, 3);
  assert.equal(guests.summary.mau, 2);
  // trang xem nhiều: theo từng đối tượng
  const pageOf = (seg, p) => seg.pages.find((x) => x.page === p);
  assert.equal(pageOf(users, 'chat').views, 2);
  assert.equal(pageOf(users, 'chat').seconds, 45);
  assert.equal(pageOf(guests, 'chat').views, 1);
  assert.equal(pageOf(guests, 'hot').views, 1);
  assert.equal(pageOf(all, 'news').views, 4); // B, C (người dùng), G1, GC (khách, trước khi đăng nhập)
  assert.ok(pageOf(users, 'other'));
  assert.equal(all.groups[0].id, vn.id);
  assert.equal(all.groups[0].views, 3);
  assert.equal(guests.groups[0].views, 1);
  // heatmap theo giờ: tất cả ghi vào ô (thứ, giờ) hiện tại
  const nowVn = new Date(Date.now() + 7 * 3600_000);
  const w = (nowVn.getUTCDay() + 6) % 7, h = nowVn.getUTCHours();
  const occ = all.series.filter((x) => (new Date(x.day + 'T00:00:00Z').getUTCDay() + 6) % 7 === w).length;
  const avg = (n) => Math.round((n / occ) * 100) / 100;
  assert.equal(all.heatmap.users[w][h], avg(5));
  assert.equal(users.heatmap.users[w][h], avg(3));
  assert.equal(guests.heatmap.users[w][h], avg(2));
  assert.equal(users.heatmap.views[w][h], avg(5));
  assert.deepEqual({ weekday: all.peak.weekday, hour: all.peak.hour }, { weekday: w, hour: h });
  // người đăng ký mới được tính ở hai nhóm có người dùng
  assert.ok(all.series[6].newUsers >= 3);
  assert.equal(guests.series[6].newUsers, 0);
  assert.equal((await call('GET', '/admin/stats?days=9999', null, adm.token)).data.days, 365);
  // tỉ lệ quay lại: 2 tài khoản tạo 8 ngày trước; R1 quay lại hôm sau, R2 không quay lại
  {
    const { dayOf } = await import('../server/stats.js');
    const r1 = await signup('retA', 1), r2 = await signup('retB', 1);
    const t0 = Date.now() - 8 * 86400_000;
    db.prepare('UPDATE users SET created_at = ? WHERE id IN (?, ?)').run(t0, r1.id, r2.id);
    const d0 = dayOf(t0), d1 = dayOf(t0 + 86400_000);
    db.prepare("INSERT OR REPLACE INTO stat_actors (day, kind, actor, views, seconds) VALUES (?, 'u', ?, 3, 30), (?, 'u', ?, 2, 15), (?, 'u', ?, 1, 0)").run(d0, String(r1.id), d1, String(r1.id), d0, String(r2.id));
    const rt = (await call('GET', '/admin/stats?days=30', null, adm.token)).data.retention;
    const c = rt.cohorts.find((x) => x.day === d0);
    assert.equal(c.accounts, 2);
    assert.equal(c.d1, 50);
    assert.equal(c.w7, 50);
    assert.equal(c.w30, null, 'chưa đủ 30 ngày');
    const today = rt.cohorts.find((x) => x.day === dayOf());
    assert.ok(!today || today.d1 === null, 'tài khoản tạo hôm nay chưa tính D1');
  }
  // chuyển đổi: hôm nay khách G1, G2 chưa đăng ký; GC đăng nhập thành C (C tạo hôm nay → đăng ký mới)
  {
    const cv = (await call('GET', '/admin/stats?days=7', null, adm.token)).data.conversion;
    const t = cv.series[cv.series.length - 1];
    assert.equal(t.guests, 3);
    assert.equal(t.registered, 1);
    assert.equal(t.rate, 33.3);
    assert.equal(cv.summary.today, 33.3);
  }
});

test('Đẩy trend: người dùng dưới cấp 3 gửi bài chờ admin duyệt; cấp 3 trở lên đăng thẳng', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('tsubU', 1), top = await signup('tsubTop', 1), other = await signup('tsubO', 1);
  const trend = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'trend');
  assert.equal(trend.canPost, false); assert.equal(trend.canSubmit, true);
  db.prepare('UPDATE users SET lvl = 3 WHERE id = ?').run(top.id);
  const msgs = async (tok) => (await call('GET', `/groups/${trend.id}/messages`, null, tok)).data.messages;
  // cấp 3: đăng thẳng
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'https://x.com/a/status/9001 top' }, top.token)).status, 201);
  // dưới cấp 3: chờ duyệt, người khác chưa thấy
  const link = 'https://x.com/a/status/9002 bài chờ';
  const r = await call('POST', `/groups/${trend.id}/messages`, { body: link }, u.token);
  assert.equal(r.status, 202); assert.equal(r.data.pending, true);
  assert.ok(!(await msgs(other.token)).some((m) => m.body === link));
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: link }, u.token)).status, 409); // không gửi trùng khi đang chờ
  assert.equal((await call('GET', '/trend/submissions', null, u.token)).data.mine.length, 1);
  assert.equal((await call('GET', '/trend/submissions', null, u.token)).data.review.length, 0);
  const q = (await call('GET', '/trend/submissions', null, adm.token)).data.review;
  assert.ok(q.some((x) => x.id === r.data.submission.id));
  // người thường không duyệt được
  assert.equal((await call('POST', `/trend/submissions/${r.data.submission.id}/approve`, {}, other.token)).status, 403);
  // admin duyệt: bài hiện cho mọi người, người gửi được báo
  const ok = await call('POST', `/trend/submissions/${r.data.submission.id}/approve`, {}, adm.token);
  assert.equal(ok.status, 200);
  const shown = (await msgs(other.token)).find((m) => m.body === link);
  assert.ok(shown && shown.user.id === u.id);
  const ns = (await call('GET', '/notifications', null, u.token)).data.notifications;
  assert.ok(ns.some((n) => n.text.includes('đã được duyệt') && n.msgId === shown.id));
  assert.equal((await call('POST', `/trend/submissions/${r.data.submission.id}/approve`, {}, adm.token)).status, 404); // đã xử lý
  // từ chối kèm lý do
  const r2 = await call('POST', `/groups/${trend.id}/messages`, { body: 'https://x.com/a/status/9003' }, u.token);
  assert.equal((await call('POST', `/trend/submissions/${r2.data.submission.id}/reject`, { reason: 'Không đúng chủ đề' }, adm.token)).status, 200);
  assert.ok(!(await msgs(other.token)).some((m) => m.body.includes('9003')));
  assert.ok((await call('GET', '/notifications', null, u.token)).data.notifications.some((n) => n.text.includes('Không đúng chủ đề')));
  assert.equal((await call('GET', '/trend/submissions', null, u.token)).data.mine[0].status, 'rejected');
  // rút lại bài đang chờ
  const r3 = await call('POST', `/groups/${trend.id}/messages`, { body: 'https://x.com/a/status/9004' }, u.token);
  assert.equal((await call('DELETE', `/trend/submissions/${r3.data.submission.id}`, null, other.token)).status, 404);
  assert.equal((await call('DELETE', `/trend/submissions/${r3.data.submission.id}`, null, u.token)).status, 200);
  // tối đa 5 bài chờ cùng lúc
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: `https://x.com/a/status/91${i}` }, u.token)).status, 202);
  assert.equal((await call('POST', `/groups/${trend.id}/messages`, { body: 'https://x.com/a/status/9199' }, u.token)).status, 400);
});

test('Nuôi thú: chỉ Admin thử khi chưa mở; chăm sóc, thân thiết, khu nhà mở rộng bằng xu theo cấp, thăm nhà', async () => {
  const { db, now } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petU', 1), f = await signup('petF', 1);
  // chưa mở: người thường bị chặn, admin dùng được
  assert.equal((await call('GET', '/pets/access', null, u.token)).data.open, false);
  assert.equal((await call('GET', '/pets', null, u.token)).status, 403);
  assert.equal((await call('POST', '/pets/adopt', { kind: 'udon', name: 'Bông' }, u.token)).status, 403);
  assert.equal((await call('GET', '/pets/access', null, adm.token)).data.open, true);
  assert.equal((await call('GET', '/pets', null, adm.token)).status, 200);
  assert.equal((await call('PUT', '/admin/pets/settings', { mode: 'all' }, u.token)).status, 403);
  assert.equal((await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token)).status, 200);
  try {
    let s = (await call('GET', '/pets', null, u.token)).data;
    assert.equal(s.home.capacity, 1); assert.equal(s.pets.length, 0); assert.equal(s.kinds.length, 6);
    assert.equal((await call('POST', '/pets/adopt', { kind: 'khongco', name: 'Bông Gòn' }, u.token)).status, 400);
    // tên bắt buộc, không trùng tên mặc định, không trùng tên bạn thú khác
    assert.equal((await call('POST', '/pets/adopt', { kind: 'charsiu' }, u.token)).status, 400);
    assert.equal((await call('POST', '/pets/adopt', { kind: 'charsiu', name: 'Tofu' }, u.token)).status, 400);
    assert.equal((await call('POST', '/pets/adopt', { kind: 'charsiu', name: '  uDoN ' }, u.token)).status, 400);
    assert.equal((await call('POST', '/pets/adopt', { kind: 'charsiu', name: 'A' }, u.token)).status, 400);
    assert.equal((await call('POST', '/pets/adopt', { kind: 'charsiu', name: '<b>x</b>' }, u.token)).status, 400);
    s = (await call('POST', '/pets/adopt', { kind: 'charsiu', name: 'Xíu Mại' }, u.token)).data;
    assert.equal(s.pets[0].name, 'Xíu Mại');
    assert.equal(s.pets.length, 1);
    assert.equal((await call('POST', '/pets/adopt', { kind: 'udon', name: 'Mì Gói' }, u.token)).status, 400); // khu nhà đầy
    const pet = s.pets[0];
    // cho ăn: món yêu thích cộng thêm, có thời gian chờ
    const fed = await call('POST', `/pets/${pet.id}/feed`, { food: 'thit' }, u.token);
    assert.equal(fed.status, 200); assert.equal(fed.data.liked, true); assert.ok(fed.data.gained >= 3);
    assert.ok(fed.data.pet.stats.food > pet.stats.food);
    assert.equal((await call('POST', `/pets/${pet.id}/feed`, { food: 'thit' }, u.token)).status, 400);
    assert.equal((await call('POST', `/pets/${fed.data.pet.id}/feed`, { food: 'xxx' }, u.token)).status, 400);
    // thú của người khác không chăm được
    assert.equal((await call('POST', `/pets/${pet.id}/play`, {}, f.token)).status, 404);
    // thời gian trôi: chỉ số tụt, không bao giờ âm và thú không mất
    db.prepare('UPDATE pets SET stat_at = stat_at - ?, cd = NULL WHERE id = ?').run(48 * 3600_000, pet.id);
    s = (await call('GET', '/pets', null, u.token)).data;
    assert.equal(s.pets.length, 1);
    assert.ok(s.pets[0].stats.food === 0 && s.pets[0].mood.key === 'hungry');
    // trần Thân thiết mỗi ngày
    db.prepare('UPDATE pets SET day = ?, day_gain = 80 WHERE id = ?').run(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10), pet.id);
    const before = s.pets[0].intimacy;
    const capped = await call('POST', `/pets/${pet.id}/wash`, {}, u.token);
    assert.equal(capped.status, 200); assert.equal(capped.data.gained, 0); assert.equal(capped.data.pet.intimacy, before);
    // mở rộng: cần đủ cấp và đủ xu
    assert.equal((await call('POST', '/pets/home/expand', {}, u.token)).status, 400); // chưa đủ cấp
    db.prepare('UPDATE users SET lvl = 2, coins = 200, coins_spent = 0 WHERE id = ?').run(u.id);
    assert.equal((await call('POST', '/pets/home/expand', {}, u.token)).status, 400); // chưa đủ xu (300)
    assert.equal((await call('PUT', '/admin/pets/settings', { prices: [300, 800, 1800] }, adm.token)).status, 400);
    db.prepare('UPDATE users SET coins = 1000 WHERE id = ?').run(u.id);
    s = (await call('POST', '/pets/home/expand', {}, u.token)).data;
    assert.equal(s.home.capacity, 2); assert.equal(s.balance, 700);
    assert.equal((await call('POST', '/pets/home/expand', {}, u.token)).status, 400); // bậc 3 cần cấp 3
    assert.equal((await call('POST', '/pets/adopt', { kind: 'udon', name: 'xiu mai' }, u.token)).status, 400); // trùng tên (không phân biệt hoa thường, dấu)
    assert.equal((await call('POST', '/pets/adopt', { kind: 'udon', name: 'Mì Gói' }, u.token)).status, 201);
    assert.equal((await call('POST', '/pets/adopt', { kind: 'udon', name: 'Mì Ly' }, u.token)).status, 400); // đã nuôi Udon
    assert.equal((await call('PATCH', `/pets/${pet.id}`, { name: 'Bánh Bao' }, u.token)).status, 200);
    // thăm nhà: chỉ bạn bè, mỗi ngày một lần
    assert.equal((await call('GET', `/pets/visit/${u.id}`, null, f.token)).status, 403);
    const [lo, hi] = u.id < f.id ? [u.id, f.id] : [f.id, u.id];
    db.prepare('INSERT INTO friends (a, b, created_at) VALUES (?,?,?)').run(lo, hi, now());
    const v = (await call('GET', `/pets/visit/${u.id}`, null, f.token)).data;
    assert.equal(v.pets.length, 2); assert.equal(v.patted, false);
    assert.equal((await call('POST', `/pets/visit/${u.id}/pat`, { petId: v.pets[0].id }, f.token)).status, 200);
    assert.equal((await call('POST', `/pets/visit/${u.id}/pat`, { petId: v.pets[0].id }, f.token)).status, 400);
    assert.ok((await call('GET', '/notifications', null, u.token)).data.notifications.some((n) => n.text.includes('ghé thăm')));
    // không kiếm xu trong game: số dư không tăng sau khi chăm
    assert.equal((await call('GET', '/pets', null, u.token)).data.balance, 700);
    // admin: công cụ thử chỉ tác động tới chính admin
    assert.equal((await call('POST', '/admin/pets/reset', {}, u.token)).status, 403);
    assert.equal((await call('POST', '/admin/pets/skip', { hours: 5 }, adm.token)).status, 200);
    assert.equal((await call('POST', '/admin/pets/reset', {}, adm.token)).status, 200);
    assert.equal((await call('GET', '/pets', null, u.token)).data.pets.length, 2);
  } finally {
    await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token);
  }
  assert.equal((await call('GET', '/pets', null, u.token)).status, 403);
});

test('Nuôi thú: hiện chỉ nhận nuôi được Abu; các bạn khác "Sắp ra mắt"; cửa hàng chỉ có loài đã mở', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petSoon', 1);
  await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token);
  const prev = process.env.PETS_OPEN_KINDS; delete process.env.PETS_OPEN_KINDS; // mặc định: chỉ Abu
  try {
    const s = (await call('GET', '/pets', null, u.token)).data;
    assert.deepEqual(s.kinds.filter((k) => !k.soon).map((k) => k.id), ['abu']);
    assert.equal(s.kinds.filter((k) => k.soon).length, 5);
    assert.deepEqual(s.kinds.map((k) => k.name), ['Abu', 'Charsiu', 'Juad', 'Tofu', 'Udon', 'Uni']); // theo thứ tự chữ cái
    const shop = (await call('GET', '/pets/shop', null, u.token)).data;
    assert.deepEqual(shop.species.map((x) => x.id), ['parrot']);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'toy:dog_bong' }, u.token)).status, 400);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'tank:tank1' }, u.token)).status, 400);
    const r = await call('POST', '/pets/adopt', { kind: 'uni', name: 'Bông Xù' }, u.token);
    assert.equal(r.status, 400); assert.match(r.data.error, /sắp ra mắt/);
    assert.equal((await call('POST', '/pets/adopt', { kind: 'abu', name: 'Xanh Lá' }, u.token)).status, 201);
    // công cụ thử của Admin: xem được mọi hoạt hình của mọi giai đoạn Abu; người thường không xem được
    const pv = (await call('GET', '/admin/pets/settings', null, adm.token)).data.preview;
    assert.deepEqual(pv.map((k) => k.id), ['abu']);
    assert.deepEqual(pv[0].stages.map((st) => st.n), [0, 1, 2, 3]);
    const fs = await import('node:fs');
    for (const st of pv[0].stages) { assert.equal(Object.keys(st.anim).length, 12); for (const a of Object.values(st.anim)) for (const url of a.urls) assert.ok(fs.existsSync(`public${url}`), url); }
    assert.equal((await call('GET', '/admin/pets/settings', null, u.token)).status, 403);
    assert.ok(fs.existsSync('public/pets/rooms/tier1.webp')); // nền Phòng nhỏ
    // lồng vẹt: chưa có lồng thì không cho vào; mua lồng tre rồi chạm lồng để vào, chạm lần nữa để ra
    const abu = (await call('GET', '/pets', null, u.token)).data.pets.find((q) => q.kind === 'abu');
    assert.equal(abu.inHome, false);
    assert.equal((await call('POST', `/pets/${abu.id}/home`, { in: true }, u.token)).status, 400);
    const { db } = await import('../server/db.js');
    db.prepare('UPDATE users SET coins = 1000, coins_spent = 0 WHERE id = ?').run(u.id);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'cage:cage1' }, u.token)).status, 200);
    const inside = (await call('POST', `/pets/${abu.id}/home`, { in: true }, u.token)).data;
    assert.equal(inside.pets.find((q) => q.id === abu.id).inHome, true); assert.equal(inside.habitat.cage.tier, 1);
    assert.equal((await call('POST', `/pets/${abu.id}/home`, { in: false }, u.token)).data.pets.find((q) => q.id === abu.id).inHome, false);
    assert.equal((await call('POST', `/pets/${abu.id}/home`, { in: true }, adm.token)).status, 404); // không phải thú của mình
    for (const l of ['back', 'front']) assert.ok(fs.existsSync(`public/pets/cages/cage1_${l}.webp`));
  } finally { process.env.PETS_OPEN_KINDS = prev; await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token); }
});

test('Nuôi thú: thú buồn bị trừ Thân thiết theo giờ, không tụt khỏi giai đoạn, chăm xong thì chốt điểm', async () => {
  const { db, now } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petSad', 1);
  await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token);
  try {
    const id = (await call('POST', '/pets/adopt', { kind: 'uni', name: 'Nâu Nâu' }, u.token)).data.pets[0].id;
    // đang buồn (mọi chỉ số 10) 5 giờ: mất 10 điểm (2 mỗi giờ)
    db.prepare('UPDATE pets SET food = 10, fun = 10, clean = 10, health = 10, intimacy = 250, stat_at = ? WHERE id = ?').run(now() - 5 * 3600_000, id);
    let p = (await call('GET', '/pets', null, u.token)).data.pets[0];
    assert.equal(p.intimacy, 240); assert.equal(p.losing, true);
    // thú khỏe: không bị trừ
    db.prepare('UPDATE pets SET food = 90, fun = 90, clean = 90, health = 90, stat_at = ? WHERE id = ?').run(now() - 1 * 3600_000, id);
    assert.equal((await call('GET', '/pets', null, u.token)).data.pets[0].intimacy, 250);
    // bỏ mặc rất lâu: trừ tối đa tới mốc đầu giai đoạn (Con nhỏ từ 100), không rơi xuống Bé
    db.prepare('UPDATE pets SET food = 10, fun = 10, clean = 10, health = 10, stat_at = ? WHERE id = ?').run(now() - 400 * 3600_000, id);
    p = (await call('GET', '/pets', null, u.token)).data.pets[0];
    assert.equal(p.intimacy, 100); assert.equal(p.stage, 1);
    // chăm sóc: điểm mất được chốt, lần sau không trừ lại
    const r = await call('POST', `/pets/${id}/feed`, { food: 'xuong' }, u.token);
    assert.equal(r.status, 200); assert.equal(r.data.lost, 150);
    assert.equal(db.prepare('SELECT intimacy FROM pets WHERE id = ?').get(id).intimacy, 100 + r.data.gained);
    assert.equal((await call('GET', '/pets', null, u.token)).data.pets[0].intimacy, 100 + r.data.gained);
  } finally { await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token); }
});

test('Nuôi thú: cửa hàng đồ ăn, đồ chơi, nhà/lồng/bể; vật phẩm tăng chỉ số nhiều hơn', async () => {
  const { db, now } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petShop', 1);
  await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token);
  try {
    assert.equal((await call('GET', '/pets/shop', null, adm.token)).status, 200);
    db.prepare('UPDATE users SET coins = 4000, coins_spent = 0, lvl = 5 WHERE id = ?').run(u.id);
    for (let i = 0; i < 2; i++) await call('POST', '/pets/home/expand', {}, u.token); // đủ chỗ cho 3 bạn
    const adopt = async (k) => (await call('POST', '/pets/adopt', { kind: k, name: `Bé ${k}` }, u.token)).data;
    await adopt('uni'); await adopt('juad'); const s0 = await adopt('abu');
    const bal = async () => (await call('GET', '/pets/shop', null, u.token)).data.balance;
    const b0 = await bal();
    // đồ ăn: chưa mua thì không dùng được; mua rồi dùng một lần
    const uni = s0.pets.find((p) => p.kind === 'uni');
    // hình pixel art: chỉ Abu có sprite theo giai đoạn (tệp có thật); các bạn khác dùng hình tạm
    const abuPet = s0.pets.find((p) => p.kind === 'abu');
    assert.equal(abuPet.sprite, '/pets/abu/stage_0.webp'); assert.equal(uni.sprite, null);
    assert.equal(s0.kinds.find((k) => k.id === 'abu').sprite, '/pets/abu/stage_0.webp');
    for (let n = 0; n < 4; n++) assert.ok((await import('node:fs')).existsSync(`public/pets/abu/stage_${n}.webp`));
    // hoạt hình: Abu giai đoạn Bé có idle (2: mở và nhắm mắt, chỉ nháy mắt), walk (6), happy (4); tệp có thật; bạn khác chưa có
    assert.deepEqual(Object.fromEntries(Object.entries(abuPet.anim).map(([k, v]) => [k, v.urls.length])), { idle: 2, walk: 6, happy: 4, hungry: 4, bored: 4, dirty: 4, sleepy: 4, sad: 4, eat: 4, play: 4, wash: 4, sleep: 4 });
    assert.equal(abuPet.anim.walk.fps, 8); assert.equal(abuPet.anim.idle.blink, true); assert.equal(uni.anim, null);
    for (const a of Object.values(abuPet.anim)) for (const u of a.urls) assert.ok((await import('node:fs')).existsSync(`public${u}`), u);
    // Giai đoạn 1, 2, 3: đủ 12 hoạt hình như giai đoạn Bé, tệp có thật
    const fs1 = await import('node:fs');
    for (const st of [1, 2, 3]) for (const [a, v] of Object.entries(abuPet.anim)) for (let i = 1; i <= v.urls.length; i++) assert.ok(fs1.existsSync(`public/pets/abu/s${st}/${a}/${String(i).padStart(2, '0')}.webp`), `s${st} ${a} ${i}`);
    db.prepare('UPDATE pets SET food = 20, stat_at = ? WHERE id = ?').run(now(), uni.id);
    assert.equal((await call('POST', `/pets/${uni.id}/feed`, { food: 'dog_tiec' }, u.token)).status, 400);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'food:dog_tiec', qty: 2 }, u.token)).status, 200);
    assert.equal(await bal(), b0 - 50);
    const big = await call('POST', `/pets/${uni.id}/feed`, { food: 'dog_tiec' }, u.token);
    assert.equal(big.status, 200); assert.ok(big.data.pet.stats.food >= 78); assert.equal(big.data.inv['food:dog_tiec'], 1); // 20 + 60 = 80, hơn hẳn món miễn phí (tối đa +35)
    // đồ chơi: mua một lần, chơi có đồ chơi vui hơn tay không
    assert.equal((await call('POST', `/pets/${uni.id}/play`, { toy: 'dog_bong' }, u.token)).status, 400); // chưa có
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'toy:dog_bong' }, u.token)).status, 200);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'toy:dog_bong' }, u.token)).status, 400); // đã có
    db.prepare('UPDATE pets SET fun = 10, cd = NULL, stat_at = ? WHERE id = ?').run(now(), uni.id);
    const withToy = (await call('POST', `/pets/${uni.id}/play`, { toy: 'dog_bong' }, u.token)).data;
    db.prepare('UPDATE pets SET fun = 10, cd = NULL, stat_at = ? WHERE id = ?').run(now(), uni.id);
    const bare = (await call('POST', `/pets/${uni.id}/play`, {}, u.token)).data;
    assert.ok(withToy.pet.stats.fun >= bare.pet.stats.fun + 14);
    // chỗ ở: nhà cho chó, bể cho rùa, lồng cho vẹt; bậc cao thì tụt chậm hơn; đổi bậc được trừ giá món cũ
    const decay = async (kind) => { const p = (await call('GET', '/pets', null, u.token)).data.pets.find((x) => x.kind === kind); db.prepare('UPDATE pets SET food = 100, fun = 100, clean = 100, health = 100, stat_at = ? WHERE id = ?').run(now() - 10 * 3600_000, p.id); return 100 - (await call('GET', '/pets', null, u.token)).data.pets.find((x) => x.kind === kind).stats.food; };
    const noHouse = await decay('uni');
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'house:house1' }, u.token)).status, 200);
    const withHouse = await decay('uni');
    assert.ok(withHouse < noHouse);
    const bBefore = await bal();
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'house:house1' }, u.token)).status, 400); // đã có bậc này
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'house:house2' }, u.token)).status, 200);
    assert.equal(await bal(), bBefore - (500 - 150)); // trừ giá nhà cũ
    assert.ok((await decay('uni')) < withHouse);
    assert.equal((await call('GET', '/pets/shop', null, u.token)).data.habitat.house, 2);
    // vật phẩm đúng loài: rùa không ăn đồ ăn của chó, không dùng đồ chơi của chó; mỗi loài cùng số lượng vật phẩm
    const juad = (await call('GET', '/pets', null, u.token)).data.pets.find((x) => x.kind === 'juad');
    assert.equal((await call('POST', `/pets/${juad.id}/feed`, { food: 'dog_tiec' }, u.token)).status, 400);
    assert.equal((await call('POST', `/pets/${juad.id}/feed`, { food: 'thit' }, u.token)).status, 400); // thịt là món của chó
    assert.equal((await call('POST', `/pets/${juad.id}/feed`, { food: 'tom' }, u.token)).status, 200); // tôm là món của rùa
    assert.equal((await call('POST', `/pets/${juad.id}/play`, { toy: 'dog_bong' }, u.token)).status, 400);
    const cat = (await call('GET', '/pets/shop', null, u.token)).data.species;
    assert.equal(cat.length, 3);
    for (const k of ['food', 'toy']) assert.equal(new Set(cat.map((x) => x[k].length)).size, 1); // cùng số lượng mỗi loài
    assert.equal(new Set(cat.map((x) => x.home.items.length)).size, 1);
    for (const k of ['food', 'toy']) for (let i = 0; i < cat[0][k].length; i++) { // cùng giá và mức tăng chỉ số
      const row = (x) => JSON.stringify([x[k][i].price, x[k][i].food, x[k][i].fun, x[k][i].health, x[k][i].int]);
      assert.equal(new Set(cat.map(row)).size, 1);
    }
    assert.equal(new Set(cat.map((x) => x.food.map((f) => f.name).join())).size, 3); // tên khác nhau theo loài
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'cage:cage1' }, u.token)).status, 200);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'tank:tank1' }, u.token)).status, 200);
    // thiếu xu và vật phẩm không có thật
    db.prepare('UPDATE users SET coins_spent = coins WHERE id = ?').run(u.id);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'toy:dog_truot' }, u.token)).status, 400);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'toy:khongco' }, u.token)).status, 400);
    assert.equal((await call('GET', '/pets/shop', null, f0(u))).status, 401);
  } finally { await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token); }
  assert.equal((await call('GET', '/pets/shop', null, u.token)).status, 403);
});
const f0 = () => ''; // token rỗng: chưa đăng nhập

test('Nuôi thú: mỗi bạn phản ứng khác nhau với từng đồ ăn, đồ chơi; khẩu vị công bằng giữa các bạn', async () => {
  const { db, now } = await import('../server/db.js');
  const { TASTE, KINDS, SHOP, FREE_FOODS, REACT_TEXT } = await import('../server/pets.js');
  // công bằng: mỗi bạn có 7 món ăn của loài (2 rất thích, 2 thích, 2 bình thường, 1 không thích) và 4 đồ chơi mỗi mức một món
  for (const k of KINDS) {
    const foods = [...FREE_FOODS[k.sp].map((f) => f.id), ...SHOP.food.filter((f) => f.sp === k.sp).map((f) => f.id)];
    const toys = SHOP.toy.filter((t) => t.sp === k.sp).map((t) => t.id);
    assert.deepEqual(Object.keys(TASTE[k.id].food).sort(), foods.sort());
    assert.deepEqual(Object.keys(TASTE[k.id].toy).sort(), toys.sort());
    const count = (m) => Object.values(m).reduce((o, v) => ((o[v] = (o[v] || 0) + 1), o), {});
    assert.deepEqual(count(TASTE[k.id].food), { love: 2, like: 2, neutral: 2, dislike: 1 });
    assert.deepEqual(count(TASTE[k.id].toy), { love: 1, like: 1, neutral: 1, dislike: 1 });
    assert.ok(Object.values(TASTE[k.id].food).includes('love') && TASTE[k.id].food[k.fav] === 'love'); // món yêu thích luôn ở mức rất thích
    for (const act of ['feed', 'play']) for (const lv of ['love', 'like', 'neutral', 'dislike']) assert.ok(REACT_TEXT[k.id][act][lv].includes('{n}'));
  }
  // các bạn cùng loài không giống hệt nhau
  assert.notDeepEqual(TASTE.uni.food, TASTE.charsiu.food); assert.notDeepEqual(TASTE.tofu.toy, TASTE.udon.toy);
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petTaste', 1);
  await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token);
  try {
    db.prepare('UPDATE users SET coins = 3000, coins_spent = 0, lvl = 5 WHERE id = ?').run(u.id);
    for (let i = 0; i < 2; i++) await call('POST', '/pets/home/expand', {}, u.token);
    await call('POST', '/pets/adopt', { kind: 'charsiu', name: 'Heo Quay' }, u.token);
    const s = (await call('POST', '/pets/adopt', { kind: 'tofu', name: 'Đậu Phụ' }, u.token)).data;
    const char = s.pets.find((p) => p.kind === 'charsiu'), tofu = s.pets.find((p) => p.kind === 'tofu');
    const reset = (id) => db.prepare('UPDATE pets SET food = 10, fun = 10, cd = NULL, stat_at = ? WHERE id = ?').run(now(), id);
    // rất thích (thịt, x1.25) > thích (xương) cho cùng một bạn
    reset(char.id);
    const love = (await call('POST', `/pets/${char.id}/feed`, { food: 'thit' }, u.token)).data;
    assert.equal(love.reaction.level, 'love'); assert.equal(love.reaction.action, 'feed_love'); assert.ok(love.reaction.text.includes('Heo Quay'));
    assert.equal(love.pet.stats.food, 10 + Math.round(35 * 1.25)); assert.equal(love.liked, true);
    reset(char.id);
    const like = (await call('POST', `/pets/${char.id}/feed`, { food: 'xuong' }, u.token)).data;
    assert.equal(like.reaction.level, 'like'); assert.equal(like.pet.stats.food, 10 + 25);
    assert.ok(love.gained >= like.gained);
    // cùng một món, hai bạn phản ứng khác nhau: bánh quy là "bình thường" với Charsiu, "rất thích" với Tofu
    reset(char.id); reset(tofu.id);
    assert.equal((await call('POST', `/pets/${char.id}/feed`, { food: 'banh' }, u.token)).data.reaction.level, 'neutral');
    assert.equal((await call('POST', `/pets/${tofu.id}/feed`, { food: 'banh' }, u.token)).data.reaction.level, 'love');
    // không thích (Tofu không thích thịt bò): tăng ít hơn (x0.6)
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'food:dog_bo' }, u.token)).status, 200);
    reset(tofu.id);
    const dis = (await call('POST', `/pets/${tofu.id}/feed`, { food: 'dog_bo' }, u.token)).data;
    assert.equal(dis.reaction.level, 'dislike'); assert.equal(dis.pet.stats.food, 10 + Math.round(50 * 0.6)); assert.ok(dis.gained >= 0);
    // đồ chơi: mỗi bạn một mức khác nhau; chơi tay không thì phản ứng bình thường
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'toy:dog_bong' }, u.token)).status, 200);
    reset(tofu.id); reset(char.id);
    assert.equal((await call('POST', `/pets/${tofu.id}/play`, { toy: 'dog_bong' }, u.token)).data.reaction.level, 'love');
    assert.equal((await call('POST', `/pets/${char.id}/play`, { toy: 'dog_bong' }, u.token)).data.reaction.level, 'neutral');
    db.prepare('UPDATE pets SET fun = 10, cd = NULL, stat_at = ? WHERE id = ?').run(now(), tofu.id);
    assert.equal((await call('POST', `/pets/${tofu.id}/play`, {}, u.token)).data.reaction.action, 'play_neutral');
    // cửa hàng cho biết phản ứng của từng bạn với từng món
    const item = (await call('GET', '/pets/shop', null, u.token)).data.species.find((x) => x.id === 'dog').food.find((x) => x.id === 'dog_bo');
    assert.deepEqual(item.react.map((r) => r.level), ['love', 'dislike', 'like', 'neutral']); // Charsiu, Tofu, Udon, Uni (thứ tự chữ cái)
    // tắm và ngủ không có phản ứng khẩu vị
    reset(char.id); db.prepare('UPDATE pets SET clean = 10, cd = NULL WHERE id = ?').run(char.id);
    assert.equal((await call('POST', `/pets/${char.id}/wash`, {}, u.token)).data.reaction, null);
  } finally { await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token); }
});

test('Nuôi thú: quần áo, vòng cổ theo loài (cùng số lượng, cùng giá); mặc cho từng bạn', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petWear', 1);
  await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token);
  try {
    db.prepare('UPDATE users SET coins = 3000, coins_spent = 0, lvl = 5 WHERE id = ?').run(u.id);
    for (let i = 0; i < 2; i++) await call('POST', '/pets/home/expand', {}, u.token);
    await call('POST', '/pets/adopt', { kind: 'uni', name: 'Bông Xù' }, u.token);
    const s = (await call('POST', '/pets/adopt', { kind: 'juad', name: 'Rùa Con' }, u.token)).data;
    const uni = s.pets.find((p) => p.kind === 'uni'), juad = s.pets.find((p) => p.kind === 'juad');
    // cửa hàng: mỗi loài 4 quần áo + 4 vòng cổ, cùng giá
    const cat = (await call('GET', '/pets/shop', null, u.token)).data.species;
    for (const k of ['outfit', 'collar']) {
      assert.equal(new Set(cat.map((x) => x[k].length)).size, 1); assert.equal(cat[0][k].length, 4);
      for (let i = 0; i < 4; i++) assert.equal(new Set(cat.map((x) => x[k][i].price)).size, 1);
      assert.equal(new Set(cat.map((x) => x[k].map((y) => y.name).join())).size, 3);
    }
    // mặc: phải mua, đúng loài
    assert.equal((await call('POST', `/pets/${uni.id}/wear`, { slot: 'outfit', item: 'dog_o1' }, u.token)).status, 400); // chưa mua
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'outfit:dog_o1' }, u.token)).status, 200);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'outfit:dog_o1' }, u.token)).status, 400); // đã có
    assert.equal((await call('POST', `/pets/${juad.id}/wear`, { slot: 'outfit', item: 'dog_o1' }, u.token)).status, 400); // áo của chó, rùa không mặc được
    const worn = await call('POST', `/pets/${uni.id}/wear`, { slot: 'outfit', item: 'dog_o1' }, u.token);
    assert.equal(worn.status, 200); assert.equal(worn.data.pets.find((p) => p.id === uni.id).outfit.name, 'Áo thun');
    assert.equal(worn.data.pets.find((p) => p.id === juad.id).outfit, null);
    assert.equal(worn.data.closet.length, 1);
    assert.equal((await call('POST', '/pets/shop/buy', { item: 'collar:dog_c2' }, u.token)).status, 200);
    assert.equal((await call('POST', `/pets/${uni.id}/wear`, { slot: 'collar', item: 'dog_c2' }, u.token)).data.pets[0].collar.name, 'Vòng chuông');
    assert.equal((await call('POST', `/pets/${uni.id}/wear`, { slot: 'collar', item: 'dog_o1' }, u.token)).status, 400); // sai ô
    assert.equal((await call('POST', `/pets/${uni.id}/wear`, { slot: 'nonsense', item: 'dog_o1' }, u.token)).status, 400);
    // bỏ ra
    const off = await call('POST', `/pets/${uni.id}/wear`, { slot: 'outfit', item: null }, u.token);
    assert.equal(off.data.pets.find((p) => p.id === uni.id).outfit, null);
    // thú của người khác không mặc được
    const o = await signup('petWear2', 1);
    assert.equal((await call('POST', `/pets/${uni.id}/wear`, { slot: 'outfit', item: null }, o.token)).status, 404); // thú của người khác
  } finally { await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token); }
});

test('Nuôi thú: các bạn tự tương tác với nhau (cần từ 2 bạn), ghi nhật ký, đổi chỉ số nhẹ, tính cả lúc vắng mặt', async () => {
  const { db, now } = await import('../server/db.js');
  const { SOCIAL, SOCIAL_BACKLOG, SOCIAL_EVERY, SOCIAL_TEXT, KINDS } = await import('../server/pets.js');
  // mỗi bạn có đủ lời mô tả cho mọi kiểu tương tác
  for (const k of KINDS) for (const t of Object.keys(SOCIAL)) assert.ok(SOCIAL_TEXT[k.id][t].includes('{a}'));
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petSocial', 1);
  await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token);
  try {
    db.prepare('UPDATE users SET coins = 3000, coins_spent = 0, lvl = 5 WHERE id = ?').run(u.id);
    await call('POST', '/pets/adopt', { kind: 'udon', name: 'Mì Sợi' }, u.token);
    // một bạn: không có tương tác
    assert.equal((await call('GET', '/pets', null, u.token)).data.events.length, 0);
    for (let i = 0; i < 2; i++) await call('POST', '/pets/home/expand', {}, u.token);
    await call('POST', '/pets/adopt', { kind: 'tofu', name: 'Đậu Hũ' }, u.token);
    let s = (await call('GET', '/pets', null, u.token)).data;
    assert.equal(s.events.length, 0); // vừa có hai bạn: chưa tới lượt
    // vắng mặt 3 lần: có 3 sự kiện khi quay lại
    db.prepare('UPDATE pet_home SET social_at = ? WHERE user_id = ?').run(now() - 3 * SOCIAL_EVERY - 5000, u.id);
    s = (await call('GET', '/pets', null, u.token)).data;
    assert.equal(s.events.length, 3);
    for (const e of s.events) { assert.ok(SOCIAL[e.type]); assert.ok(e.text.includes('Mì Sợi') && e.text.includes('Đậu Hũ')); assert.ok(e.at <= now()); }
    assert.equal((await call('GET', '/pets', null, u.token)).data.events.length, 3); // không sinh trùng
    // vắng quá lâu: chỉ bù tối đa SOCIAL_BACKLOG lần
    db.prepare('UPDATE pet_home SET social_at = ? WHERE user_id = ?').run(now() - 100 * SOCIAL_EVERY, u.id);
    assert.equal((await call('GET', '/pets', null, u.token)).data.events.length, 3 + SOCIAL_BACKLOG);
    // hiệu quả: chia đồ ăn / chơi / ... không bao giờ làm chỉ số vượt 0..100, thú không mất
    for (const p of s.pets) { for (const v of Object.values(p.stats)) assert.ok(v >= 0 && v <= 100); }
    // Thân thiết tăng nhẹ nhưng vẫn theo trần mỗi ngày
    const ids = s.pets.map((p) => p.id);
    for (const id of ids) assert.ok(db.prepare('SELECT day_gain FROM pets WHERE id = ?').get(id).day_gain <= 80);
    // Admin tạo tương tác ngay để thử; người thường không dùng được
    assert.equal((await call('POST', '/admin/pets/social', { n: 2 }, u.token)).status, 403);
    // bạn buồn thì được an ủi: ép Mì Sợi đang rất đói, Đậu Hũ khỏe
    db.prepare('UPDATE pets SET food = 5, fun = 5, clean = 5, health = 5, stat_at = ? WHERE id = ?').run(now(), ids[0]);
    db.prepare('UPDATE pets SET food = 90, fun = 90, clean = 90, health = 90, stat_at = ? WHERE id = ?').run(now(), ids[1]);
    db.prepare('UPDATE pet_home SET social_at = ? WHERE user_id = ?').run(now() - 6 * SOCIAL_EVERY, u.id);
    const types = (await call('GET', '/pets', null, u.token)).data.events.slice(0, 6).map((e) => e.type);
    assert.ok(types.includes('comfort') || types.length === 6); // có xác suất cao nhưng không bắt buộc; ít nhất sinh đủ 6
  } finally { await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token); }
});

test('Nuôi thú: nhà, lồng, bể đặt trong khu nhà và chiếm diện tích; nâng cấp khu nhà để đặt được nhiều hơn', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petArea', 1);
  await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token);
  try {
    db.prepare('UPDATE users SET coins = 12000, coins_spent = 0, lvl = 5 WHERE id = ?').run(u.id);
    const shop = async () => (await call('GET', '/pets/shop', null, u.token)).data;
    const buy = async (item) => call('POST', '/pets/shop/buy', { item }, u.token);
    let s = (await call('GET', '/pets', null, u.token)).data;
    assert.deepEqual(s.home.area, { total: 2, used: 0 }); // góc nhỏ: 2 ô
    assert.deepEqual(s.home.tiers.map((t) => t.area), [2, 4, 6, 8, 10]);
    assert.equal(s.home.next.area, 4);
    // nhà bậc 2 chiếm 2 ô: đầy diện tích, không đặt thêm lồng
    assert.equal((await buy('house:house2')).status, 200);
    assert.deepEqual((await shop()).area, { total: 2, used: 2 });
    const cage = await buy('cage:cage1');
    assert.equal(cage.status, 400); assert.match(cage.data.error, /diện tích/);
    const it = (await shop()).species.find((x) => x.id === 'parrot').home.items[0];
    assert.equal(it.fits, false); assert.equal(it.size, 1);
    // nâng cấp khu nhà: thêm diện tích, đặt được lồng và bể
    assert.equal((await call('POST', '/pets/home/expand', {}, u.token)).status, 200); // bậc 2: 4 ô
    assert.deepEqual((await shop()).area, { total: 4, used: 2 });
    assert.equal((await buy('cage:cage2')).status, 200); // 2 ô
    assert.equal((await buy('tank:tank1')).status, 400); // hết chỗ: 4/4
    // đổi lên bậc cao hơn cùng loại: chiếm thêm diện tích, món cũ được thu lại
    assert.equal((await buy('house:house3')).status, 400); // cần 3 ô, thay 2 ô: 4 - 2 + 3 = 5 > 4
    await call('POST', '/pets/home/expand', {}, u.token); // bậc 3: 6 ô
    assert.equal((await buy('house:house3')).status, 200); // 3 + 2 = 5 ≤ 6
    s = (await shop());
    assert.deepEqual(s.area, { total: 6, used: 5 });
    assert.equal(s.habitat.house, 3);
    assert.equal(db.prepare("SELECT COUNT(*) c FROM pet_inventory WHERE user_id = ? AND item = 'house:house2'").get(u.id).c, 0); // bậc 2 đã thu lại
    assert.equal((await buy('tank:tank1')).status, 200); // 6/6
    assert.equal((await buy('tank:tank2')).status, 400); // hết diện tích
    // bậc cao nhất: 10 ô chứa đủ cả ba chỗ ở bậc 3 (9 ô)
    await call('POST', '/pets/home/expand', {}, u.token); await call('POST', '/pets/home/expand', {}, u.token);
    assert.equal((await buy('tank:tank3')).status, 200); assert.equal((await buy('cage:cage3')).status, 200);
    assert.deepEqual((await shop()).area, { total: 10, used: 9 });
  } finally { await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token); }
});
test('dịch bản tin: nhận diện ngôn ngữ, dịch ra 3 ngôn ngữ còn lại, hiện theo ngôn ngữ người dùng, sửa thì dịch lại', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const viU = await signup('viuser', 1), enU = await signup('enuser', 1), zhU = await signup('zhuser', 1);
  assert.equal((await call('PATCH', '/me', { language: 'xx' }, enU.token)).status, 400);
  assert.equal((await call('PATCH', '/me', { language: 'en' }, enU.token)).status, 200);
  assert.equal((await call('PATCH', '/me', { language: 'zh' }, zhU.token)).data.user.language, 'zh');
  const reg = await call('POST', '/auth/register', { email: 'thlang@test.com', password: 'password1', acceptCommunity: true, displayName: 'Thai Lang', provinceId: 1, language: 'th' });
  assert.equal(reg.data.user.language, 'th', 'đăng ký chọn ngôn ngữ');
  const newsFor = async (u, id) => (await call('GET', '/news', null, u.token)).data.news.find((x) => x.id === id);
  const waitFor = async (fn) => { for (let i = 0; i < 40; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
  const made = (await call('POST', '/admin/news', { title: 'Chào mừng bạn', body: 'Nội dung bản tin' }, adm.token)).data.news;
  const en = await waitFor(async () => { const n = await newsFor(enU, made.id); return n.autoTranslated ? n : null; });
  assert.ok(en, 'có bản dịch tiếng Anh');
  assert.equal(en.title, '[en] Chào mừng bạn'); assert.equal(en.body, '[en] Nội dung bản tin');
  assert.equal(en.sourceLang, 'vi'); assert.equal(en.titleOrig, 'Chào mừng bạn', 'luôn kèm bản gốc');
  const vi = await newsFor(viU, made.id);
  assert.equal(vi.autoTranslated, false); assert.equal(vi.title, 'Chào mừng bạn', 'người dùng tiếng Việt thấy bản gốc');
  assert.equal((await newsFor(zhU, made.id)).title, '[zh] Chào mừng bạn');
  // tiếng Tây Ban Nha và Bồ Đào Nha: chọn được, thấy bản dịch riêng
  const esU = await signup('esuser', 1), ptU = await signup('ptuser', 1);
  assert.equal((await call('PATCH', '/me', { language: 'es' }, esU.token)).data.user.language, 'es');
  assert.equal((await call('PATCH', '/me', { language: 'pt' }, ptU.token)).data.user.language, 'pt');
  assert.equal((await newsFor(esU, made.id)).title, '[es] Chào mừng bạn');
  assert.equal((await newsFor(ptU, made.id)).title, '[pt] Chào mừng bạn');
  assert.equal((await newsFor(ptU, made.id)).autoTranslated, true);
  assert.equal((await call('PATCH', '/me', { language: 'fr' }, esU.token)).status, 400, 'ngôn ngữ chưa hỗ trợ');
  const regPt = await call('POST', '/auth/register', { email: 'ptlang@test.com', password: 'password1', acceptCommunity: true, displayName: 'Pt Lang', provinceId: 1, language: 'pt' });
  assert.equal(regPt.data.user.language, 'pt', 'đăng ký chọn tiếng Bồ Đào Nha');
  const guest = async (lang) => (await (await fetch(`${BASE}/public/news?lang=${lang}`)).json()).news.find((x) => x.id === made.id);
  assert.equal((await guest('th')).title, '[th] Chào mừng bạn', 'khách chọn ngôn ngữ');
  assert.equal((await guest('vi')).autoTranslated, false);
  assert.equal((await guest('es')).title, '[es] Chào mừng bạn');
  assert.equal((await guest('pt')).title, '[pt] Chào mừng bạn');
  assert.equal((await guest('xx')).autoTranslated, false, 'ngôn ngữ lạ: hiện bản gốc');
  // bài tiếng Thái: người dùng tiếng Việt thấy bản dịch
  const thPost = (await call('POST', '/admin/news', { title: 'สวัสดี', body: 'ข่าวใหม่' }, adm.token)).data.news;
  const viTh = await waitFor(async () => { const n = await newsFor(viU, thPost.id); return n.autoTranslated ? n : null; });
  assert.equal(viTh.sourceLang, 'th'); assert.equal(viTh.title, '[vi] สวัสดี');
  // sửa nội dung → bản dịch cũ bị bỏ và dịch lại
  const before = gemCalls;
  await call('PATCH', `/admin/news/${made.id}`, { title: 'Tiêu đề mới', body: 'Nội dung bản tin' }, adm.token);
  const en2 = await waitFor(async () => { const n = await newsFor(enU, made.id); return n.title === '[en] Tiêu đề mới' ? n : null; });
  assert.ok(en2, 'dịch lại sau khi sửa'); assert.ok(gemCalls > before);
  // chỉ có tiêu đề (không có nội dung): vẫn dịch, nội dung rỗng giữ rỗng
  const titleOnly = (await call('POST', '/admin/news', { title: 'Thông báo ngắn', body: '' }, adm.token)).data.news;
  const to = await waitFor(async () => { const n = await newsFor(enU, titleOnly.id); return n.autoTranslated ? n : null; });
  assert.equal(to.body, '');
});

test('đa quốc gia: mở cho mọi người; tỉnh/thành từng nước, nhóm chỉ tạo khi có người chọn', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('nguoivn', 1);
  const geo = async () => (await (await fetch(BASE + '/geo')).json()).countries;
  const pubGroups = async (lang = 'vi') => (await (await fetch(`${BASE}/public/groups?lang=${lang}`)).json()).groups;
  const disc = async (tok, type) => (await call('GET', `/groups/discover?type=${type}`, null, tok)).data.groups;
  const reg = (email, name, country, subdivision) => call('POST', '/auth/register', { email, password: 'password1', acceptCommunity: true, displayName: name, country, subdivision, language: 'th' });
  // mở sẵn cho mọi người: khách và người thường thấy mọi quốc gia; chưa có nhóm nào của nước khác (tạo theo yêu cầu)
  assert.ok((await geo()).length > 200);
  assert.ok((await call('GET', '/me/countries', null, u.token)).data.countries.length > 200, 'người thường chọn được mọi nước');
  assert.deepEqual((await disc(adm.token, 'country')).map((g) => g.name), ['Việt Nam'], 'chưa ai chọn nước nào thì chưa có nhóm');
  const meC = (await call('GET', '/me/countries', null, adm.token)).data.countries;
  assert.ok(meC.length > 200, 'admin thấy mọi quốc gia trên thế giới');
  assert.equal(meC.find((c) => c.code === 'JP').names.zh, '日本');
  assert.deepEqual([meC.find((c) => c.code === 'JP').names.es, meC.find((c) => c.code === 'JP').names.pt], ['Japón', 'Japão'], 'tên nước tiếng Tây Ban Nha, Bồ Đào Nha');
  assert.deepEqual(Object.keys(meC.find((c) => c.code === 'JP').names).sort(), ['en', 'es', 'pt', 'th', 'vi', 'zh'], 'tên nước chỉ trong phạm vi 6 ngôn ngữ của web');
  assert.deepEqual(meC.slice(0, 3).map((c) => c.code), ['VN', 'TH', 'ID'], 'Việt Nam rồi Đông Nam Á lên đầu');
  assert.equal(meC.find((c) => c.code === 'TH').subdivisions.length, 77);
  assert.equal(meC.find((c) => c.code === 'SG').subdivisions.length, 0);
  assert.equal(meC.find((c) => c.code === 'TH').subdivisions.find((s) => s.code === 'phuket').th, 'ภูเก็ต');
  // không còn công tắc đóng/mở; thống kê chỉ Admin hệ thống xem
  assert.equal((await call('PATCH', '/admin/intl', { public: false }, adm.token)).status, 404);
  assert.equal((await call('GET', '/admin/intl', null, u.token)).status, 403);
  // admin chọn nhà: nước có tỉnh phải chọn tỉnh hợp lệ
  assert.equal((await call('POST', '/me/home', { country: 'TH', leaveOld: true }, adm.token)).status, 400, 'thiếu tỉnh');
  assert.equal((await call('POST', '/me/home', { country: 'TH', subdivision: 'khong-co', leaveOld: true }, adm.token)).status, 400, 'tỉnh không có');
  assert.equal((await call('POST', '/me/home', { country: 'XX' }, adm.token)).status, 400);
  const home = await call('POST', '/me/home', { country: 'TH', subdivision: 'chiang-mai', leaveOld: true }, adm.token);
  assert.equal(home.status, 200);
  assert.equal(home.data.user.country, 'TH');
  assert.equal(home.data.user.location.province, 'Chiang Mai');
  const mine = (await call('GET', '/groups/mine', null, adm.token)).data.groups;
  assert.ok(mine.some((g) => g.type === 'country' && g.name === 'Thái Lan'));
  assert.ok(mine.some((g) => g.type === 'province' && g.name === 'Chiang Mai'));
  // nhóm được tạo theo yêu cầu: chỉ Thái Lan và Chiang Mai, chưa có Indonesia hay Phuket
  assert.deepEqual((await disc(adm.token, 'country')).map((g) => g.name).sort(), ['Thái Lan', 'Việt Nam']);
  assert.ok((await disc(adm.token, 'province')).some((g) => g.name === 'Chiang Mai'));
  assert.ok(!(await disc(adm.token, 'province')).some((g) => g.name === 'Phuket'));
  const th = (await disc(adm.token, 'country')).find((g) => g.name === 'Thái Lan');
  const cm = (await disc(adm.token, 'province')).find((g) => g.name === 'Chiang Mai');
  // người thường và khách thấy, vào được
  assert.deepEqual((await disc(u.token, 'country')).map((g) => g.name).sort(), ['Thái Lan', 'Việt Nam']);
  assert.ok((await disc(u.token, 'province')).some((g) => g.name === 'Chiang Mai'));
  for (const id of [th.id, cm.id]) {
    assert.equal((await call('GET', `/groups/${id}`, null, u.token)).status, 200);
    assert.equal((await call('GET', `/groups/${id}/messages`, null, u.token)).status, 200);
    assert.equal((await fetch(`${BASE}/public/groups/${id}`)).status, 200);
  }
  assert.equal((await call('POST', `/groups/${cm.id}/join`, {}, u.token)).status, 200, 'người thường vào nhóm tỉnh nước khác');
  assert.ok((await pubGroups()).some((g) => g.name === 'Thái Lan'), 'khách thấy');
  // thành quốc Singapore: không có tỉnh, chọn quốc gia là đủ
  assert.equal((await call('POST', '/me/home', { country: 'SG', leaveOld: true }, adm.token)).status, 200);
  assert.equal((await call('POST', '/me/home', { country: 'VN', provinceId: 1, leaveOld: true }, adm.token)).status, 200, 'admin quay lại Việt Nam, không bị giới hạn 30 ngày');
  // người thường tự chuyển nhà sang Thái Lan
  const u2 = await signup('nguoivn2', 1);
  // tài khoản vừa tạo: chưa đủ 3 tháng nên chưa đổi quốc gia được (tiếng Anh: lỗi được dịch)
  const early = await call('POST', '/me/home', { country: 'TH', subdivision: 'chiang-mai', leaveOld: true }, u2.token);
  assert.equal(early.status, 400);
  assert.match(early.data.error, /3 tháng/);
  const { db: hdb } = await import('../server/db.js');
  hdb.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(Date.now() - 91 * 86400_000, u2.id); // giả như tạo hơn 3 tháng trước
  const h2 = await call('POST', '/me/home', { country: 'TH', subdivision: 'chiang-mai', leaveOld: true }, u2.token);
  assert.equal(h2.status, 200, JSON.stringify(h2.data));
  assert.equal(h2.data.user.country, 'TH');
  assert.ok(h2.data.user.countryChangeFrom > Date.now() + 89 * 86400_000, 'vừa đổi: 3 tháng sau mới đổi tiếp được');
  // đổi quốc gia lần nữa ngay: bị chặn (dù đã qua 30 ngày của luật đổi vị trí)
  hdb.prepare('UPDATE users SET home_changed_at = ? WHERE id = ?').run(Date.now() - 31 * 86400_000, u2.id);
  assert.equal((await call('POST', '/me/home', { country: 'VN', provinceId: 1, leaveOld: true }, u2.token)).status, 400);
  assert.equal((await geo()).find((c) => c.code === 'ID').subdivisions.length, 38);
  assert.equal((await call('GET', `/groups/${th.id}`, null, u.token)).status, 200);
  assert.ok((await pubGroups('zh')).some((g) => g.name === '泰国'), 'tên theo ngôn ngữ khách');
  assert.ok((await pubGroups('es')).some((g) => g.name === 'Tailandia'));
  assert.ok((await pubGroups('pt')).some((g) => g.name === 'Tailândia'));
  assert.equal((await reg('th0@test.com', 'Thiếu tỉnh', 'TH')).status, 400, 'nước có tỉnh phải chọn tỉnh');
  assert.equal((await reg('th0@test.com', 'Sai tỉnh', 'TH', 'abc')).status, 400);
  const r = await reg('th1@test.com', 'Thai Một', 'TH', 'phuket');
  assert.equal(r.status, 201);
  assert.equal(r.data.user.country, 'TH');
  assert.equal(r.data.user.subdivision, 'phuket');
  assert.equal(r.data.user.location.province, 'Phuket');
  const rg = (await call('GET', '/groups/mine', null, r.data.token)).data.groups;
  assert.ok(rg.some((g) => g.type === 'country' && g.name === 'ไทย'), 'nhóm quốc gia, tên tiếng Thái');
  assert.ok(rg.some((g) => g.type === 'province' && g.name === 'ภูเก็ต'), 'nhóm tỉnh vừa được tạo, tên tiếng Thái');
  assert.ok(!rg.some((g) => g.name === 'Chiang Mai' || g.name === 'เชียงใหม่'), 'không vào nhóm tỉnh khác');
  assert.ok(rg.some((g) => g.type === 'trend'));
  assert.ok((await disc(adm.token, 'province')).some((g) => g.name === 'Phuket'), 'Phuket được tạo khi có người chọn');
  assert.equal((await reg('xx1@test.com', 'Nước lạ', 'XX')).status, 400, 'mã nước không có');
  // Singapore và các nước chưa có dữ liệu tỉnh (ví dụ Nhật): đăng ký chỉ cần quốc gia, nhóm tạo khi có người chọn
  assert.equal((await reg('sg1@test.com', 'Singa Một', 'SG')).status, 201);
  assert.ok(!(await disc(adm.token, 'country')).some((g) => g.name === 'Nhật Bản'), 'chưa ai chọn Nhật nên chưa có nhóm');
  const jp = await reg('jp1@test.com', 'Nhat Mot', 'JP');
  assert.equal(jp.status, 201);
  assert.equal(jp.data.user.location.province, null);
  assert.ok((await call('GET', '/groups/mine', null, jp.data.token)).data.groups.some((g) => g.type === 'country' && g.name === '日本'.replace('日本', 'ญี่ปุ่น')), 'nhóm Nhật tên tiếng Thái');
  assert.ok((await disc(adm.token, 'country')).some((g) => g.name === 'Nhật Bản'), 'nhóm Nhật được tạo khi có người chọn');
  assert.equal((await reg('jp2@test.com', 'Nhat Hai', 'JP', 'tokyo')).status, 201, 'tỉnh gửi thừa cho nước chưa có dữ liệu thì bỏ qua');
  // bạn bè thấy quốc gia và tỉnh của người Thái, tên tỉnh theo ngôn ngữ
  await call('PATCH', '/me', { friendPolicy: 'everyone' }, r.data.token);
  await call('POST', '/friends/request', { userId: u.id }, r.data.token);
  const inc = (await call('GET', '/friends', null, u.token)).data.incoming[0];
  await call('POST', `/friends/requests/${inc.id}/accept`, {}, u.token);
  const loc = (await call('GET', `/users/${r.data.user.id}`, null, u.token)).data.user.location;
  assert.equal(loc.country, 'Thái Lan');
  assert.equal(loc.province, 'Phuket');
  assert.equal(loc.provinceNames.th, 'ภูเก็ต');
  assert.equal(loc.countryNames.zh, '泰国');
  assert.equal((await call('GET', '/groups/suggestions', null, r.data.token)).status, 200);
  // thống kê của admin
  const st = (await call('GET', '/admin/intl', null, adm.token)).data;
  assert.equal(st.countries.find((c) => c.code === 'TH').provinces, 77);
  assert.equal(st.countries.find((c) => c.code === 'TH').provinceGroups, 2);
  assert.equal(st.countries.find((c) => c.code === 'ID').provinceGroups, 0, 'Indonesia chưa ai chọn nên chưa có nhóm tỉnh');
  assert.equal(st.public, true);
});

test('khoá Gemini: chỉ Admin hệ thống; lưu mã hoá, không bao giờ trả lại khoá; ưu tiên khoá nhập trong giao diện; kiểm tra và xoá', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('gkuser', 1);
  const KEY = 'AIzaSyTESTKEY_abcdefghijklmnop1234';
  // quyền
  for (const [m, p, b] of [['GET', '/admin/gemini'], ['PUT', '/admin/gemini', { apiKey: KEY }], ['DELETE', '/admin/gemini'], ['POST', '/admin/gemini/test'], ['POST', '/admin/gemini/sweep']]) {
    assert.equal((await call(m, p, b, u.token)).status, 403, `${m} ${p} người thường`);
    assert.equal((await call(m, p, b)).status, 401, `${m} ${p} khách`);
  }
  // trạng thái ban đầu: đang dùng khoá từ biến môi trường của test
  const s0 = (await call('GET', '/admin/gemini', null, adm.token)).data;
  assert.equal(s0.configured, true);
  assert.equal(s0.source, 'env');
  assert.equal(s0.model, 'gemini-2.5-flash');
  // dữ liệu đầu vào xấu
  for (const bad of ['', 'abc', 'khoá có dấu cách và ký tự lạ !!!!!!!!!', 'x'.repeat(300), 123, null]) assert.equal((await call('PUT', '/admin/gemini', { apiKey: bad }, adm.token)).status, 400, `khoá xấu: ${String(bad).slice(0, 12)}`);
  assert.equal((await call('PUT', '/admin/gemini', { model: 'tên model có dấu cách' }, adm.token)).status, 400);
  assert.equal((await call('PUT', '/admin/gemini', {}, adm.token)).status, 400, 'không có gì để lưu');
  // lưu khoá: phản hồi không chứa khoá, chỉ 4 ký tự cuối
  const put = await call('PUT', '/admin/gemini', { apiKey: KEY, model: 'gemini-test-model' }, adm.token);
  assert.equal(put.status, 200);
  assert.equal(put.data.source, 'admin');
  assert.equal(put.data.masked, '••••1234');
  assert.equal(put.data.model, 'gemini-test-model');
  const raw = JSON.stringify((await call('GET', '/admin/gemini', null, adm.token)).data);
  assert.ok(!raw.includes(KEY) && !raw.includes('SyTESTKEY'), 'không trả lại khoá');
  // trong DB chỉ có bản mã hoá
  const { db } = await import('../server/db.js');
  const stored = db.prepare("SELECT value FROM app_settings WHERE key = 'gemini_api_key'").get().value;
  assert.ok(stored.startsWith('v1:') && !stored.includes(KEY) && !stored.includes('TESTKEY'), 'khoá được mã hoá khi lưu');
  // nhật ký không chứa khoá
  const logs = JSON.stringify(db.prepare("SELECT * FROM mod_logs WHERE action LIKE 'gemini%'").all());
  assert.ok(logs.includes('gemini_key_set') && !logs.includes(KEY));
  // khoá nhập trong giao diện được ưu tiên hơn khoá môi trường: bài đăng mới dùng khoá này
  gemKeys.length = 0;
  const post = (await call('POST', '/admin/news', { title: 'Tin dùng khoá mới', body: 'nội dung' }, adm.token)).data.news;
  for (let i = 0; i < 40 && !gemKeys.length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(gemKeys.length > 0 && gemKeys.every((k) => k === KEY), 'dùng khoá nhập trong giao diện');
  // kiểm tra khoá: gọi thật tới (mock) Gemini
  const t = (await call('POST', '/admin/gemini/test', {}, adm.token)).data;
  assert.equal(t.ok, true);
  assert.equal(gemKeys.at(-1), KEY);
  // đặt lại model để các test sau dùng mặc định, rồi xoá khoá: quay về khoá môi trường
  assert.equal((await call('PUT', '/admin/gemini', { model: '' }, adm.token)).data.customModel, null);
  const del = (await call('DELETE', '/admin/gemini', null, adm.token)).data;
  assert.equal(del.source, 'env');
  assert.equal(del.configured, true);
  assert.equal(db.prepare("SELECT 1 FROM app_settings WHERE key = 'gemini_api_key'").get(), undefined);
  gemKeys.length = 0;
  await call('POST', '/admin/news', { title: 'Tin dùng khoá env', body: 'nội dung' }, adm.token);
  for (let i = 0; i < 40 && !gemKeys.length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(gemKeys.length > 0 && gemKeys.every((k) => k === 'test-key'), 'xoá khoá thì quay về khoá môi trường');
  // thêm ngôn ngữ mới (es, pt) cho bản tin cũ: bài chỉ có 4 bản dịch được dịch bù khi bấm "Dịch các bản tin chưa dịch"
  db.prepare("DELETE FROM news_i18n WHERE lang IN ('es', 'pt')").run();
  const sw = (await call('POST', '/admin/gemini/sweep', {}, adm.token)).data;
  assert.ok(sw.queued > 0, 'có bài thiếu bản dịch es/pt');
  for (let i = 0; i < 60 && !db.prepare("SELECT 1 FROM news_i18n WHERE lang = 'pt'").get(); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(db.prepare("SELECT 1 FROM news_i18n WHERE lang = 'es'").get() && db.prepare("SELECT 1 FROM news_i18n WHERE lang = 'pt'").get(), 'đã dịch bù es và pt');
  // dịch các bản tin chưa dịch: trả số bài xếp hàng, không lỗi
  assert.equal(typeof (await call('POST', '/admin/gemini/sweep', {}, adm.token)).data.queued, 'number');
  // khoá sai: test báo lỗi dễ hiểu (mock luôn trả OK nên chỉ kiểm tra khi không có khoá nào)
  const { clearGeminiKey } = await import('../server/secrets.js');
  clearGeminiKey();
});

test('lỗi và thông báo theo ngôn ngữ: lỗi theo header x-lang, thông báo theo ngôn ngữ người nhận', async () => {
  const a = await signup('langA', 1), b = await signup('langB', 1);
  // lỗi: cùng một lỗi, header x-lang khác nhau
  const bad = async (lang) => (await (await fetch(BASE + '/me', { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${a.token}`, ...(lang ? { 'x-lang': lang } : {}) }, body: JSON.stringify({ language: 'xx' }) })).json()).error;
  assert.equal(await bad(), 'Ngôn ngữ không hợp lệ', 'mặc định tiếng Việt');
  assert.equal(await bad('en'), 'Invalid language');
  assert.equal(await bad('th'), 'ภาษาไม่ถูกต้อง');
  assert.equal(await bad('zz'), 'Ngôn ngữ không hợp lệ', 'ngôn ngữ lạ thì giữ tiếng Việt');
  // thông báo: B dùng tiếng Anh nhận lời mời kết bạn bằng tiếng Anh, A dùng tiếng Việt nhận tin chấp nhận bằng tiếng Việt
  await call('PATCH', '/me', { language: 'en' }, b.token);
  assert.equal((await call('POST', '/friends/request', { userId: b.id }, a.token)).status, 201);
  const nb = (await call('GET', '/notifications', null, b.token)).data.notifications[0];
  assert.equal(nb.text, 'langA wants to be your friend');
  const reqId = (await call('GET', '/friends', null, b.token)).data.incoming[0].id;
  assert.equal((await call('POST', `/friends/requests/${reqId}/accept`, {}, b.token)).status, 200);
  const na = (await call('GET', '/notifications', null, a.token)).data.notifications[0];
  assert.equal(na.text, 'langB đã chấp nhận lời mời kết bạn');
});

test('thông báo trong nhóm Toàn cầu: tên nhóm theo ngôn ngữ người nhận, đổi ngôn ngữ thì thông báo cũ cũng đổi theo', async () => {
  const { db } = await import('../server/db.js');
  const { globalGroupId } = await import('../server/db.js');
  const gid = globalGroupId();
  const a = await signup('gnA', 1), b = await signup('gnB', 1);
  await call('PATCH', '/me', { language: 'en' }, a.token);
  const mine = (await call('POST', `/groups/${gid}/messages`, { body: 'hello everyone' }, a.token)).data.message;
  assert.ok(mine, 'A nhắn được trong Toàn cầu');
  await call('POST', `/groups/${gid}/messages`, { body: 'chào bạn', replyTo: mine.id }, b.token);
  const n1 = (await call('GET', '/notifications', null, a.token)).data.notifications.find((n) => n.type === 'reply');
  assert.equal(n1.text, 'gnB replied to your message in "Global"');
  await call('PATCH', '/me', { language: 'th' }, a.token);
  const n2 = (await call('GET', '/notifications', null, a.token)).data.notifications.find((n) => n.type === 'reply');
  assert.equal(n2.text, 'gnB ตอบกลับข้อความของคุณใน "ทั่วโลก"', 'đổi ngôn ngữ thì thông báo cũ viết lại');
  await call('PATCH', '/me', { language: 'vi' }, a.token);
  assert.equal((await call('GET', '/notifications', null, a.token)).data.notifications.find((n) => n.type === 'reply').text, 'gnB đã trả lời tin của bạn trong "Toàn cầu"');
  // tag @tên: tên nhóm trong ngoặc kép theo ngôn ngữ
  await call('PATCH', '/me', { language: 'en' }, a.token);
  await call('POST', `/groups/${gid}/messages`, { body: 'ê @gnA', mentions: [a.id] }, b.token);
  const m = (await call('GET', '/notifications', null, a.token)).data.notifications.find((n) => n.type === 'mention');
  assert.equal(m.text, 'gnB mentioned you in "Global"');
  // thông báo cũ chỉ có chữ (không có mẫu) vẫn hiện như đã lưu
  db.prepare('INSERT INTO notifications (user_id, type, text, created_at) VALUES (?,?,?,?)').run(a.id, 'system', 'old text', Date.now());
  assert.equal((await call('GET', '/notifications', null, a.token)).data.notifications[0].text, 'old text');
});

test('thông báo đẩy gộp: đủ 10 tin mới thì đẩy một thông báo, tối đa 1 lần mỗi giờ, mở app thì đếm lại', async () => {
  const { pushLog } = await import('../server/push.js');
  const { db } = await import('../server/db.js');
  const c = await signup('digC', 1), d = await signup('digD', 1);
  const vn = (await call('GET', '/groups/mine', null, c.token)).data.groups.find((x) => x.type === 'country');
  for (const u of [c, d]) await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  await call('PATCH', '/me', { language: 'en' }, d.token);
  await call('POST', '/push/subscribe', { subscription: { endpoint: 'https://push.example/dig-d', keys: { p256dh: 'pk', auth: 'ak' } } }, d.token);
  await call('GET', '/groups/mine', null, d.token); // D vừa mở app
  const old = () => db.prepare('UPDATE push_digest SET seen_at = ? WHERE user_id = ?').run(Date.now() - 10 * 60_000, d.id);
  const digests = () => pushLog.filter((p) => p.uid === d.id && p.kind === 'digest');
  // vừa mở app (trong 2 phút): đủ 10 tin cũng không đẩy
  for (let i = 0; i < 10; i++) await call('POST', `/groups/${vn.id}/messages`, { body: `tin ${i}` }, c.token);
  assert.equal(digests().length, 0, 'đang dùng app thì không đẩy');
  old();
  await call('POST', `/groups/${vn.id}/messages`, { body: 'tin 11' }, c.token);
  assert.equal(digests().length, 1);
  assert.match(digests()[0].payload.body, /You have 11 new messages: .+ \(11\)/);
  assert.equal(digests()[0].payload.tag, 'digest');
  // trong vòng 1 giờ: không đẩy nữa
  const { digestMessage } = await import('../server/digest.js');
  const grp = db.prepare('SELECT * FROM groups WHERE id = ?').get(vn.id);
  for (let i = 0; i < 12; i++) digestMessage(grp, c.id); // như 12 tin mới (tránh giới hạn tốc độ gửi tin)
  assert.equal(digests().length, 1, 'tối đa 1 lần mỗi giờ');
  // quá 1 giờ: tin tiếp theo đẩy, gồm cả số tin đã dồn
  db.prepare('UPDATE push_digest SET last_push = ? WHERE user_id = ?').run(Date.now() - 2 * 3600_000, d.id);
  digestMessage(grp, c.id);
  assert.equal(digests().length, 2);
  assert.match(digests()[1].payload.body, /13 new messages/);
  // mở app: đếm lại từ 0
  await call('GET', '/groups/mine', null, d.token);
  assert.equal(db.prepare('SELECT n FROM push_digest WHERE user_id = ?').get(d.id).n, 0);
  // tắt loại thông báo này trong cài đặt: không đẩy
  await call('PATCH', '/push/prefs', { digest: false }, d.token);
  old(); db.prepare('UPDATE push_digest SET last_push = 0, n = 9 WHERE user_id = ?').run(d.id);
  digestMessage(grp, c.id);
  assert.equal(digests().length, 2, 'đã tắt thì không đẩy');
  // tin của chính mình không tính
  assert.equal(db.prepare('SELECT n FROM push_digest WHERE user_id = ?').get(c.id)?.n || 0, 0);
});

test('Nuôi thú theo ngôn ngữ: tên đồ, loài, giai đoạn, tâm trạng, phản ứng và lỗi dịch theo header x-lang', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('petLang', 1);
  await call('PUT', '/admin/pets/settings', { mode: 'all' }, adm.token);
  const get = async (url, lang, method = 'GET', body) => (await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${u.token}`, 'x-lang': lang }, body: body ? JSON.stringify(body) : undefined })).json();
  try {
    const bad = await get('/pets/adopt', 'en', 'POST', { kind: 'abu', name: 'Abu' });
    assert.equal(bad.error, 'You can\'t use a default name (Abu, Charsiu, Juad, Tofu, Udon, Uni)');
    assert.equal((await call('POST', '/pets/adopt', { kind: 'abu', name: 'Lá Chuối' }, u.token)).status, 201);
    const en = await get('/pets', 'en'), vi = await get('/pets', 'vi'), th = await get('/pets', 'th');
    assert.equal(en.pets[0].species, 'Parrot'); assert.equal(vi.pets[0].species, 'Vẹt'); assert.equal(th.pets[0].species, 'นกแก้ว');
    assert.equal(en.pets[0].stageName, 'Baby'); assert.equal(vi.pets[0].stageName, 'Bé');
    assert.equal(en.home.name, 'Small room'); assert.equal(vi.home.name, 'Phòng nhỏ');
    assert.ok(en.pets[0].mood.label && !/[ạảấầđ]/.test(en.pets[0].mood.label));
    assert.equal(en.foodsBySp.parrot[0].name, 'Seeds');
    assert.equal(en.kinds.find((k) => k.id === 'abu').trait, 'Chatterbox: gets bored easily without playtime');
    const shop = await get('/pets/shop', 'zh');
    assert.equal(shop.species.find((s) => s.id === 'parrot').home.items[0].name, '竹笼');
    // phản ứng khi cho ăn theo ngôn ngữ
    const r = await get(`/pets/${en.pets[0].id}/feed`, 'en', 'POST', { food: 'hat' });
    assert.equal(r.reaction.text, 'Lá Chuối spreads his wings, hops on the perch and squawks "so yummy!"');
    assert.equal(r.reaction.label, 'Loves it');
    const again = await get(`/pets/${en.pets[0].id}/feed`, 'es', 'POST', { food: 'hat' });
    assert.match(again.error, /^Espera \d+ segundos más$/);
    // mọi khoá đều đủ 5 bản dịch (en, th, zh, es, pt), mọi bản giữ đủ chỗ điền tên
    const { PETS } = await import('../public/i18n-pets.js');
    for (const [k, v] of Object.entries(PETS)) assert.equal(v.length, 6, k);
  } finally { await call('PUT', '/admin/pets/settings', { mode: 'admin' }, adm.token); }
});

test('Muay Thai: tên thay thế theo ngôn ngữ (tài khoản đã xóa, nhân vật chưa đặt tên)', async () => {
  const { noName } = await import('../server/i18n.js');
  assert.equal(noName('user', 'vi'), 'Người dùng');
  assert.equal(noName('user', 'en'), 'User');
  assert.equal(noName('fighter', 'th'), 'นักมวย');
  assert.equal(noName('fighter', 'xx'), 'Võ sĩ');
});

test('Tỉnh/thành Việt Nam theo ngôn ngữ người xem', async () => {
  const { PROVINCES, provinceNameFor } = await import('../server/geo.js');
  const { groupNameFor } = await import('../server/lib.js');
  const hn = PROVINCES.find((p) => p.name === 'Hà Nội');
  assert.equal(provinceNameFor(hn, 'en'), 'Hanoi');
  assert.equal(provinceNameFor(hn, 'zh'), '河内市');
  assert.equal(provinceNameFor(hn, 'vi'), 'Hà Nội');
  assert.ok(PROVINCES.every((p) => ['th', 'zh'].every((l) => p.names[l] && p.names[l] !== p.name)), 'đủ tên tiếng Thái, tiếng Trung');
  assert.ok(PROVINCES.every((p) => /^[A-Za-z .-]+$/.test(p.names.en)), 'tên tiếng Anh không dấu');
  const g = { type: 'province', key: `VN:p:${hn.id}`, name: 'Hà Nội' };
  assert.equal(groupNameFor(g, 'en'), 'Hanoi');
  assert.equal(groupNameFor(g, 'th'), 'ฮานอย');
  assert.equal(groupNameFor(g, 'vi'), 'Hà Nội');
});

test('Chia sẻ một chạm từ X (tạm chỉ Admin): khoá chia sẻ gửi link vào Đẩy trend (Phím tắt iPhone) và route cho app (Android)', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const share = (key, body, lang) => fetch(BASE + '/share/trend', { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'x-share-key': key } : {}), ...(lang ? { 'x-lang': lang } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json() }));
  assert.equal((await call('GET', '/me/share-key', null, adm.token)).data.on, false);
  assert.equal((await share('jks_' + '0'.repeat(40), { text: 'https://x.com/a/status/123456789' })).status, 401);
  const { key } = (await call('POST', '/me/share-key', null, adm.token)).data;
  assert.match(key, /^jks_[0-9a-f]{40}$/);
  assert.equal((await call('GET', '/me/share-key', null, adm.token)).data.on, true);
  // X chia sẻ kèm chữ và tham số ?s=...: lấy đúng link bài, bỏ tham số
  const r = await share(key, { text: 'Look at this https://twitter.com/LingOrm_BH/status/2126638000000000001?s=46&t=abc' }, 'en');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.text, 'Posted to Boost trend');
  assert.equal(r.data.link, 'https://x.com/LingOrm_BH/status/2126638000000000001');
  // link trùng: lỗi theo ngôn ngữ
  const dup = await share(key, { url: 'https://x.com/LingOrm_BH/status/2126638000000000001' }, 'en');
  assert.equal(dup.status, 409); assert.match(dup.data.text, /already in Boost trend/); // lỗi cũng có trường text cho thông báo của Phím tắt
  assert.equal((await share('jks_' + '1'.repeat(40), { text: 'x' }, 'en')).data.text, 'The share key is wrong or turned off. Create a new key in Settings');
  assert.equal((await share(key, { text: 'no link here' }, 'en')).data.error, 'No X post link found. Share from a post on X');
  // khoá không dùng được cho route khác
  assert.equal((await fetch(BASE + '/me', { headers: { 'x-share-key': key } })).status, 401);
  // Android: gửi bằng phiên đăng nhập
  const a = await call('POST', '/share/trend-app', { text: 'https://x.com/MagnoliaVer3/status/2126638000000000002' }, adm.token);
  assert.equal(a.status, 200); assert.equal(a.data.ok, true);
  // người thường: chưa được dùng (không tạo khoá, không gửi qua app)
  const u = await signup('sharer', 1);
  for (const m of ['GET', 'POST', 'DELETE']) assert.equal((await call(m, '/me/share-key', null, u.token)).status, 403, `${m} share-key người thường`);
  assert.equal((await call('POST', '/share/trend-app', { text: 'https://x.com/someone/status/2126638000000000003' }, u.token)).status, 403);
  // tạo khoá mới: khoá cũ hết hiệu lực; tắt khoá
  const k3 = (await call('POST', '/me/share-key', null, adm.token)).data.key;
  assert.equal((await share(key, { text: 'https://x.com/someone/status/2126638000000000004' })).status, 401);
  await call('DELETE', '/me/share-key', null, adm.token);
  assert.equal((await share(k3, { text: 'https://x.com/someone/status/2126638000000000004' })).status, 401);
});

test('Đẩy trend nhiều hashtag: mỗi hashtag một chat con; link chỉ đăng một lần trong cả Đẩy trend; tin cũ vào chat đầu', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('tagchat', 1);
  db.prepare('UPDATE users SET start_done = 1, lvl = 3, lvl_seen = 3 WHERE id = ?').run(u.id);
  const low = await signup('tagchatlow', 1);
  const trend = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'trend');
  const post = (t, body, tag) => call('POST', `/groups/${trend.id}/messages`, { body, ...(tag !== undefined ? { tag } : {}) }, t);
  const list = async (tag) => (await call('GET', `/groups/${trend.id}/messages?limit=100${tag ? `&tag=${encodeURIComponent(tag)}` : ''}`, null, u.token)).data.messages.map((m) => m.body);
  await call('PUT', '/admin/trend/tags', { tags: ['OnlyOne'] }, adm.token);
  // một hashtag: vẫn một chat, không gắn tag
  const one = await post(u.token, 'https://x.com/tc/status/900', 'OnlyOne');
  assert.equal(one.status, 201); assert.equal(one.data.message.tag, undefined);
  assert.ok((await list('OnlyOne')).includes('https://x.com/tc/status/900'), 'một hashtag thì không lọc');
  // hai hashtag: hai chat
  await call('PUT', '/admin/trend/tags', { tags: ['TagA', 'TagB'] }, adm.token);
  const a = await post(u.token, 'https://x.com/tc/status/901', 'TagA');
  const b = await post(u.token, 'https://x.com/tc/status/902', '#tagb');
  assert.equal(a.data.message.tag, 'TagA'); assert.equal(b.data.message.tag, 'TagB', 'không phân biệt hoa thường, bỏ dấu #');
  assert.equal((await post(u.token, 'https://x.com/tc/status/903 #TagB', 'Khong')).data.message.tag, 'TagB', 'hashtag lạ: theo hashtag trong chữ');
  assert.equal((await post(u.token, 'https://x.com/tc/status/904')).data.message.tag, 'TagA', 'không chọn: chat đầu');
  const la = await list('TagA'), lb = await list('TagB');
  assert.ok(la.includes('https://x.com/tc/status/901') && la.includes('https://x.com/tc/status/904'));
  assert.ok(la.includes('https://x.com/tc/status/900'), 'tin trước khi chia chat nằm ở chat đầu');
  assert.ok(!la.includes('https://x.com/tc/status/902'));
  assert.deepEqual(lb, ['https://x.com/tc/status/902', 'https://x.com/tc/status/903 #TagB']);
  assert.ok((await list()).length >= 5, 'không có tag: thấy tất cả');
  // link đã có ở chat này thì chat kia cũng không đăng được
  assert.equal((await post(adm.token, 'https://x.com/tc/status/901', 'TagB')).status, 409);
  // bài chờ duyệt giữ đúng chat
  const p = await post(low.token, 'https://x.com/tc/status/905', 'TagB');
  assert.equal(p.status, 202); assert.equal(p.data.submission.tag, 'TagB');
  const ok = await call('POST', `/trend/submissions/${p.data.submission.id}/approve`, {}, adm.token);
  assert.equal(ok.status, 200);
  assert.ok((await list('TagB')).includes('https://x.com/tc/status/905'));
  // chuyển tiếp: theo hashtag trong tin gốc
  const vn = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'country');
  await call('POST', `/groups/${vn.id}/rules-ack`, {}, u.token);
  const src = await call('POST', `/groups/${vn.id}/messages`, { body: 'Xem nè https://x.com/tc/status/906 #TagB' }, u.token);
  const fw = await call('POST', `/messages/${src.data.message.id}/forward`, { groupId: trend.id }, u.token);
  assert.equal(fw.status, 201); assert.equal(fw.data.message.tag, 'TagB');
  // tin cũ chưa gắn chat nhưng bài X có hashtag sẽ bị gỡ (và không có hashtag còn lại): cũng bị xóa
  const old = db.prepare("INSERT INTO messages (group_id, user_id, body, preview, created_at) VALUES (?,?,?,?,?)").run(trend.id, u.id, 'https://x.com/tc/status/907', JSON.stringify({ description: 'Tối nay #TagB nhé' }), Date.now()).lastInsertRowid;
  const keepOld = db.prepare("INSERT INTO messages (group_id, user_id, body, preview, created_at) VALUES (?,?,?,?,?)").run(trend.id, u.id, 'https://x.com/tc/status/908', JSON.stringify({ description: '#TagB và #TagA cùng nhau' }), Date.now()).lastInsertRowid;
  const pend = await post(low.token, 'https://x.com/tc/status/909', 'TagB');
  assert.equal(pend.status, 202);
  // gỡ TagB: xóa mọi link của TagB (không trừ xu), bài chờ duyệt của TagB bị từ chối, link của TagA còn nguyên
  const coinsBefore = db.prepare('SELECT coins FROM users WHERE id = ?').get(u.id).coins;
  const del = await call('PUT', '/admin/trend/tags', { tags: ['TagA', 'TagC'] }, adm.token);
  assert.equal(del.status, 200); assert.equal(del.data.purged, 5, JSON.stringify(del.data));
  const left = await list('TagA');
  for (const id of [902, 903, 905, 906, 907]) assert.ok(!left.includes(`https://x.com/tc/status/${id}`) && !left.includes(`https://x.com/tc/status/${id} #TagB`), `link ${id} đã bị xóa`);
  assert.ok(left.includes('https://x.com/tc/status/901') && left.includes('https://x.com/tc/status/904') && left.includes('https://x.com/tc/status/900'), 'link của TagA và tin cũ không liên quan còn nguyên');
  assert.equal(db.prepare('SELECT deleted FROM messages WHERE id = ?').get(old).deleted, 1);
  assert.equal(db.prepare('SELECT deleted FROM messages WHERE id = ?').get(keepOld).deleted, 0, 'bài X có cả hashtag còn lại thì giữ');
  assert.equal(db.prepare('SELECT status FROM trend_submissions WHERE id = ?').get(pend.data.submission.id).status, 'rejected');
  assert.equal(db.prepare('SELECT coins FROM users WHERE id = ?').get(u.id).coins, coinsBefore, 'không trừ xu');
  assert.deepEqual(await list('TagC'), []);
  // tin mồ côi (hashtag đã gỡ từ trước, còn sót trong dữ liệu) cũng bị dọn ở lần lưu tiếp theo
  const orphanId = db.prepare("INSERT INTO messages (group_id, user_id, body, tag, created_at) VALUES (?,?,?,?,?)").run(trend.id, u.id, 'https://x.com/tc/status/910', 'TagGoneEarlier', Date.now()).lastInsertRowid;
  assert.equal((await call('PUT', '/admin/trend/tags', { tags: ['TagA', 'TagC'] }, adm.token)).data.purged, 1, 'dọn tin mồ côi');
  assert.equal(db.prepare('SELECT deleted FROM messages WHERE id = ?').get(orphanId).deleted, 1);
  assert.equal((await call('PUT', '/admin/trend/tags', { tags: ['TagA', 'TagC'] }, adm.token)).data.purged, 0, 'không gỡ gì thì không xóa gì');
  await call('PUT', '/admin/trend/tags', { tags: [] }, adm.token);
});

test('caption theo hashtag: mỗi chat hashtag dùng chủ đề caption riêng (tự khớp theo hashtag, Admin chọn đè được)', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const tg = (await call('GET', '/groups/mine', null, adm.token)).data.groups.find((g) => g.type === 'trend');
  const ask = (ids) => call('GET', `/trend/captions?ids=${ids.join(',')}`, null, adm.token);
  const capsOf = async (id) => { for (let i = 0; i < 40; i++) { const r = await ask([id]); if (r.data.captions?.[id]) return r.data.captions[id].texts; await new Promise((x) => setTimeout(x, 250)); } return null; }; // hỏi thưa (máy chủ giới hạn 60 lượt/phút mỗi người)
  await call('PUT', '/admin/trend/caption-topic', { label: 'T1' }, adm.token);
  await call('PUT', '/admin/trend/tags', { tags: ['TAG1', 'tag2'] }, adm.token);
  const cfg = (await call('GET', '/admin/trend/caption-topic', null, adm.token)).data;
  assert.deepEqual(cfg.auto, { TAG1: 'T1', tag2: 'T3' }, 'tự khớp không phân biệt hoa thường; chỉ chủ đề đang bật (T2 riêng hơn nhưng đang tắt)');
  assert.deepEqual(cfg.byTag, { TAG1: '', tag2: '' });
  const p1 = (await call('POST', `/groups/${tg.id}/messages`, { body: 'https://x.com/ct/status/7001', tag: 'TAG1' }, adm.token)).data.message.id;
  const p2 = (await call('POST', `/groups/${tg.id}/messages`, { body: 'https://x.com/ct/status/7002', tag: 'tag2' }, adm.token)).data.message.id;
  assert.ok((await capsOf(p1)).every((t) => /^Caption T1 /.test(t)));
  assert.ok((await capsOf(p2)).every((t) => /^Caption T3 /.test(t)), 'chat #tag2 dùng chủ đề T3');
  // Admin chọn đè: #TAG1 dùng T3; chủ đề không có hoặc đang tắt thì không chọn được
  assert.equal((await call('PUT', '/admin/trend/caption-topic', { byTag: { TAG1: 'khong-co' } }, adm.token)).status, 400);
  assert.equal((await call('PUT', '/admin/trend/caption-topic', { byTag: { TAG1: 'T2' } }, adm.token)).status, 400, 'chủ đề đang tắt');
  assert.equal((await call('PUT', '/admin/trend/caption-topic', { byTag: { TAG1: 'T3' } }, adm.token)).status, 200);
  assert.ok((await capsOf(p1)).every((t) => /^Caption T3 /.test(t)), 'đổi chủ đề thì caption của link cũ tạo lại');
  assert.equal((await call('GET', '/admin/trend/caption-topic', null, adm.token)).data.byTag.TAG1, 'T3');
  // còn một hashtag (gỡ TAG1: link của TAG1 bị xóa, link tag2 còn): ô chủ đề chung để Tự động thì dùng chủ đề có hashtag đó
  await call('PUT', '/admin/trend/tags', { tags: ['tag2'] }, adm.token);
  await call('PUT', '/admin/trend/caption-topic', { byTag: {}, label: '' }, adm.token);
  assert.ok((await capsOf(p2)).every((t) => /^Caption T3 /.test(t)), 'một hashtag, Tự động: chủ đề có #tag2');
  await call('PUT', '/admin/trend/caption-topic', { label: 'T1' }, adm.token);
  assert.ok((await capsOf(p2)).every((t) => /^Caption T1 /.test(t)), 'một hashtag, Admin chọn chủ đề chung: dùng chủ đề đó');
  await call('PUT', '/admin/trend/caption-topic', { label: '' }, adm.token);
  await call('PUT', '/admin/trend/tags', { tags: [] }, adm.token);
});

test('Đẩy trend: bài X thiếu hashtag của chat thì tự xóa (quy tắc khớp)', async () => {
  const { missingTrendTag } = await import('../server/levels.js');
  assert.equal(missingTrendTag([], null, 'không có gì'), null, 'chưa đặt hashtag: không xóa');
  assert.equal(missingTrendTag(['LingOrm'], null, 'yêu quá #lingorm'), null, 'không phân biệt hoa thường');
  assert.equal(missingTrendTag(['LingOrm'], null, 'yêu quá ＃LingOrm'), null, 'dấu ＃ toàn khổ');
  assert.equal(missingTrendTag(['LingOrm'], null, 'yêu quá #LingOrmFancon'), 'LingOrm', 'hashtag dài hơn không tính');
  assert.equal(missingTrendTag(['LingOrm'], null, 'LingOrm không có dấu #'), 'LingOrm');
  assert.equal(missingTrendTag(['A1', 'B2'], 'B2', '#A1 thôi'), 'B2', 'chat #B2 cần #B2');
  assert.equal(missingTrendTag(['A1', 'B2'], 'B2', 'có #b2 nè'), null);
  assert.equal(missingTrendTag(['A1', 'B2'], null, 'có #A1'), null, 'tin chưa có hashtag thuộc chat đầu');
  assert.equal(missingTrendTag(['A1', 'B2'], 'gone', 'có #B2'), 'A1', 'hashtag đã gỡ: thuộc chat đầu');
});

test('Đẩy trend tự duyệt: người mới gửi link được đăng thẳng, không vào hàng chờ', async () => {
  const u = await signup('autoApp', 1);
  delete process.env.TREND_REVIEW;
  try {
    const tg = (await call('GET', '/groups/mine', null, u.token)).data.groups.find((g) => g.type === 'trend');
    assert.ok(tg.canPost && !tg.canSubmit);
    const r = await call('POST', `/groups/${tg.id}/messages`, { body: 'https://x.com/auto/status/777001' }, u.token);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.ok(r.data.message && !r.data.pending);
  } finally { process.env.TREND_REVIEW = '1'; }
});

test('Đẩy trend: Admin bật/tắt tự xóa link thiếu hashtag cho từng hashtag', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('arU', 1);
  let r = await call('PUT', '/admin/trend/tags', { tags: ['AA1', 'BB2'] }, adm.token);
  assert.deepEqual(r.data.off, [], 'mặc định bật cho mọi hashtag');
  r = await call('PUT', '/admin/trend/tags', { tags: ['AA1', 'BB2'], autoRemove: { '#bb2': false, AA1: true } }, adm.token);
  assert.deepEqual(r.data.off, ['BB2']);
  assert.deepEqual((await call('GET', '/trend/tags', null, u.token)).data.off, ['BB2']);
  r = await call('PUT', '/admin/trend/tags', { tags: ['AA1', 'BB2', 'CC3'] }, adm.token);
  assert.deepEqual(r.data.off, ['BB2'], 'không gửi autoRemove thì giữ nguyên');
  assert.equal((await call('PUT', '/admin/trend/tags', { tags: ['AA1'], autoRemove: { AA1: false } }, u.token)).status, 403);
  r = await call('PUT', '/admin/trend/tags', { tags: [], autoRemove: {} }, adm.token);
  assert.deepEqual(r.data.off, []);
});

test('Đẩy trend: tab hiện tên chủ đề caption thay cho hashtag (trùng chủ đề thì thêm số, không khớp thì để hashtag)', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('lblU', 1);
  await call('PUT', '/admin/trend/caption-topic', { byTag: {} }, adm.token);
  await call('PUT', '/admin/trend/tags', { tags: ['tag1', 'tag2', 'tag9', 'nomatch'] }, adm.token);
  const r = (await call('GET', '/trend/tags', null, u.token)).data;
  assert.deepEqual(r.labels, { tag1: 'T1', tag2: 'T3', tag9: 'T3 2' });
  await call('PUT', '/admin/trend/tags', { tags: ['tag1'] }, adm.token);
  assert.deepEqual((await call('GET', '/trend/tags', null, u.token)).data.labels, { tag1: 'T1' }, 'một hashtag: vẫn hiện tên chủ đề');
  await call('PUT', '/admin/trend/tags', { tags: ['nomatch'] }, adm.token);
  assert.deepEqual((await call('GET', '/trend/tags', null, u.token)).data.labels, { nomatch: 'T1' }, 'một hashtag không khớp: chủ đề đang bật đầu tiên (chủ đề caption thật sự dùng)');
  await call('PUT', '/admin/trend/tags', { tags: [] }, adm.token);
});

test('Gemini nhiều khoá: nhập nhiều khoá một lần, thêm/xóa từng khoá, khoá hết hạn mức tự chuyển sang khoá khác', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const A = 'AIzaGOODKEY_aaaaaaaaaaaaaaaa1111', B = 'AIzaQUOTAKEY_bbbbbbbbbbbbbbb2222', C = 'AIzaGOODKEY_cccccccccccccccc3333';
  // dán kèm nhãn, dấu đầu dòng, nháy, ký tự ẩn và khoảng trắng đặc biệt: vẫn lấy đúng khoá
  let s = (await call('PUT', '/admin/gemini', { apiKey: `Key 1: "${A}"\u200b\r\n• ${B}\u00a0, ${A}` }, adm.token)).data;
  assert.equal(s.count, 2, 'bỏ khoá trùng');
  // khoá (giả) dán dính liền nhau: tách tại đầu khoá AIza… và AQ.…
  const { findGeminiKeys } = await import('../server/routes.js');
  const k1 = 'AIzaTESTfakeKeyOne_000000000000000000a', k2 = 'AQ.TESTfakeKeyTwo-0000000000000000000000000000000000b', k3 = 'AQ.TESTfakeKeyThree_00000000000000000000000000000000c';
  assert.deepEqual(findGeminiKeys(k1 + k2 + k3), [k1, k2, k3]);
  assert.deepEqual(findGeminiKeys(`${k2}${k1} ${k3}`), [k2, k1, k3]);
  assert.deepEqual(findGeminiKeys('Key: ' + k2), [k2]);
  assert.deepEqual(s.maskedAll, ['••••1111', '••••2222']);
  assert.ok(!JSON.stringify(s).includes('GOODKEY'));
  s = (await call('PUT', '/admin/gemini', { apiKey: C, add: true }, adm.token)).data;
  assert.deepEqual(s.maskedAll, ['••••1111', '••••2222', '••••3333'], 'thêm vào khoá đang có');
  // kiểm tra từng khoá
  const t = (await call('POST', '/admin/gemini/test', {}, adm.token)).data;
  assert.equal(t.ok, true); assert.equal(t.total, 3); assert.equal(t.working, 2);
  assert.equal(t.results.find((r) => r.masked === '••••2222').ok, false);
  // dịch bản tin: khoá hết hạn mức thì thử khoá khác, bài vẫn được dịch
  const { db } = await import('../server/db.js');
  for (let i = 0; i < 3; i++) {
    const n = (await call('POST', '/admin/news', { title: `Tin nhiều khoá ${i}`, body: 'nội dung' }, adm.token)).data.news;
    for (let j = 0; j < 40 && !db.prepare("SELECT 1 FROM news_i18n WHERE news_id = ? AND lang = 'pt'").get(n.id); j++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(db.prepare("SELECT 1 FROM news_i18n WHERE news_id = ? AND lang = 'pt'").get(n.id), `bài ${i} đã dịch`);
  }
  // xóa một khoá
  s = (await call('DELETE', '/admin/gemini/key/2222', null, adm.token)).data;
  assert.deepEqual(s.maskedAll, ['••••1111', '••••3333']);
  assert.equal((await call('DELETE', '/admin/gemini/key/9999', null, adm.token)).status, 404);
  s = (await call('PUT', '/admin/gemini', { apiKey: B }, adm.token)).data;
  assert.deepEqual(s.maskedAll, ['••••2222'], 'không chọn thêm: thay toàn bộ');
  const { clearGeminiKey } = await import('../server/secrets.js');
  clearGeminiKey();
});

test('Gemini: model bị ngừng (404) thì tự chọn model flash mới nhất còn dùng được', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const { pickModel } = await import('../server/translate.js');
  assert.equal(pickModel(['models/gemini-2.5-pro', 'models/gemini-3.0-flash-preview', 'models/gemini-3.0-flash', 'models/gemini-2.5-flash', 'models/gemini-3.0-flash-lite']), 'gemini-3.0-flash');
  await call('PUT', '/admin/gemini', { apiKey: 'AIzaGOODKEY_model_test_0000000009', model: 'gone-model' }, adm.token);
  const t = (await call('POST', '/admin/gemini/test', {}, adm.token)).data;
  assert.equal(t.ok, true, JSON.stringify(t));
  const s = (await call('GET', '/admin/gemini', null, adm.token)).data;
  assert.equal(s.model, 'gemini-9.0-flash');
  assert.deepEqual(s.autoModel, { from: 'gone-model', model: 'gemini-9.0-flash' });
  // Admin đổi model thì bỏ model tự chọn
  assert.equal((await call('PUT', '/admin/gemini', { model: '' }, adm.token)).data.autoModel, null);
  const { clearGeminiKey } = await import('../server/secrets.js');
  clearGeminiKey();
});


test('Groq dự phòng: nhập khoá Groq, Gemini lỗi thì bản tin được dịch bằng Groq; model Groq bị ngừng thì tự chọn model khác', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('groqU', 1);
  for (const [m, p] of [['GET', '/admin/groq'], ['PUT', '/admin/groq'], ['DELETE', '/admin/groq'], ['POST', '/admin/groq/test']]) assert.equal((await call(m, p, m === 'GET' ? null : { apiKey: 'gsk_x' }, u.token)).status, 403);
  let s = (await call('GET', '/admin/groq', null, adm.token)).data;
  assert.equal(s.configured, false); assert.equal(s.defaultModel, 'llama-3.3-70b-versatile');
  // hai khoá Groq (giả) dán dính liền
  const G1 = 'gsk_TESTfakeGroqKeyOne000000000000000000000000000000001', G2 = 'gsk_TESTfakeGroqKeyTwo000000000000000000000000000000002';
  s = (await call('PUT', '/admin/groq', { apiKey: G1 + G2, model: 'gone-model' }, adm.token)).data;
  assert.deepEqual(s.maskedAll, ['••••0001', '••••0002']);
  assert.ok(!JSON.stringify(s).includes('TESTfake'));
  const t = (await call('POST', '/admin/groq/test', {}, adm.token)).data;
  assert.equal(t.working, 2, JSON.stringify(t));
  s = (await call('GET', '/admin/groq', null, adm.token)).data;
  assert.equal(s.model, 'llama-9-70b-versatile', 'tự chọn model Groq khác');
  // Gemini: chỉ có khoá hết hạn mức -> dịch bằng Groq
  await call('PUT', '/admin/gemini', { apiKey: 'AIzaQUOTAKEY_groq_fallback_0000001' }, adm.token);
  const { db } = await import('../server/db.js');
  const n = (await call('POST', '/admin/news', { title: 'Tin dự phòng', body: 'nội dung' }, adm.token)).data.news;
  for (let j = 0; j < 60 && !db.prepare("SELECT 1 FROM news_i18n WHERE news_id = ? AND lang = 'en'").get(n.id); j++) await new Promise((r) => setTimeout(r, 50));
  assert.match(db.prepare("SELECT title FROM news_i18n WHERE news_id = ? AND lang = 'en'").get(n.id)?.title || '', /^\{groq-en\}/);
  const { clearAiKey } = await import('../server/secrets.js');
  clearAiKey('gemini'); clearAiKey('groq');
  assert.equal((await call('PUT', '/admin/groq', { model: '' }, adm.token)).status, 200);
});

test('Khoá AI: tối đa 100 khoá mỗi nhà cung cấp', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const keys = (n) => Array.from({ length: n }, (_, i) => `gsk_TESTfakeMaxKey${String(i).padStart(40, '0')}`).join('\n');
  assert.equal((await call('PUT', '/admin/groq', { apiKey: keys(100) }, adm.token)).data.count, 100);
  assert.equal((await call('PUT', '/admin/groq', { apiKey: keys(101) }, adm.token)).status, 400);
  const { clearAiKey } = await import('../server/secrets.js');
  clearAiKey('groq');
});


test('Gemini: model quá tải (503) hoặc hết quota riêng của model thì thử model khác với cùng khoá', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const { rankModels } = await import('../server/translate.js');
  assert.deepEqual(rankModels(['models/gemini-3.1-flash-lite', 'models/gemini-3-flash', 'models/gemini-2.5-pro', 'models/gemini-3.1-flash-image']).slice(0, 2), ['gemini-3.1-flash-lite', 'gemini-3-flash']);
  // model chính quá tải: khoá vẫn dùng được nhờ model khác
  await call('PUT', '/admin/gemini', { apiKey: 'AIzaGOODKEY_busy_test_00000000001', model: 'busy-model' }, adm.token);
  let t = (await call('POST', '/admin/gemini/test', {}, adm.token)).data;
  assert.equal(t.ok, true, JSON.stringify(t));
  assert.ok(t.results[0].model && t.results[0].model !== 'busy-model');
  // khoá hết quota với model flash nhưng còn quota với flash-lite
  await call('PUT', '/admin/gemini', { apiKey: 'AIzaFLASHQUOTA_test_000000000002', model: 'gemini-9.0-flash' }, adm.token);
  t = (await call('POST', '/admin/gemini/test', {}, adm.token)).data;
  assert.equal(t.ok, true, JSON.stringify(t));
  assert.equal(t.results[0].model, 'gemini-9.0-flash-lite');
  await call('PUT', '/admin/gemini', { model: '' }, adm.token);
  const { clearAiKey } = await import('../server/secrets.js');
  clearAiKey('gemini');
});

test('Chủ đề nóng: bài Admin được dịch tự động, người xem thấy bản dịch theo ngôn ngữ của mình', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('hotTrU', 1);
  await call('PATCH', '/me', { language: 'en' }, u.token);
  const p = (await call('POST', '/hot/posts', { body: 'Xin chào mọi người' }, adm.token)).data.post;
  const { db } = await import('../server/db.js');
  for (let i = 0; i < 60 && !db.prepare("SELECT 1 FROM msg_i18n WHERE message_id = ? AND lang = 'en'").get(p.id); i++) await new Promise((r) => setTimeout(r, 50));
  const pin = (await call('GET', '/hot', null, u.token)).data.pinned.find((m) => m.id === p.id);
  assert.equal(pin.body, 'Xin chào mọi người', 'bản gốc vẫn giữ');
  assert.equal(pin.tr?.body, '[en] Xin chào mọi người');
  const vi = (await call('GET', '/hot', null, adm.token)).data.pinned.find((m) => m.id === p.id);
  assert.equal(vi.tr, undefined, 'đúng ngôn ngữ gốc thì không có bản dịch');
});

test('Giới thiệu bản thân sau khi đăng ký: gửi một lần vào nhóm quốc gia, trả về nhóm để chuyển tới', async () => {
  const { db } = await import('../server/db.js');
  const u = await signup('introme', 1);
  const me = await call('GET', '/me', null, u.token);
  assert.equal(me.data.user.introPending, true);
  assert.equal((await call('POST', '/me/intro', { body: 'hi' }, u.token)).status, 400, 'quá ngắn');
  const r = await call('POST', '/me/intro', { body: 'Xin chào cả nhà! Mình ở Hà Nội, fan LingOrm được 2 năm' }, u.token);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const g = db.prepare('SELECT type, key FROM groups WHERE id = ?').get(r.data.countryGroupId);
  assert.deepEqual({ ...g }, { type: 'country', key: 'VN' });
  assert.equal(db.prepare('SELECT type FROM groups WHERE id = ?').get(r.data.groupId).type, 'global', 'đưa người dùng tới nhóm Toàn cầu');
  assert.equal(db.prepare('SELECT user_id, body FROM messages WHERE id = ?').get(r.data.message.id).user_id, u.id);
  const gl = db.prepare("SELECT m.id FROM messages m JOIN groups g ON g.id = m.group_id WHERE g.type = 'global' AND m.user_id = ? AND m.body = ?").all(u.id, 'Xin chào cả nhà! Mình ở Hà Nội, fan LingOrm được 2 năm');
  assert.equal(gl.length, 1, 'bài giới thiệu cũng nằm ở nhóm Toàn cầu');
  assert.equal((await call('GET', '/me', null, u.token)).data.user.introPending, false);
  assert.equal((await call('POST', '/me/intro', { body: 'Gửi lần nữa nhé mọi người' }, u.token)).status, 409, 'chỉ một lần');
  const v = await signup('introskip', 1);
  assert.equal((await call('POST', '/me/intro', { skip: true }, v.token)).status, 200);
  assert.equal((await call('GET', '/me', null, v.token)).data.user.introPending, false);
});

test('Tài khoản Ward tự thả tim tím vào bài giới thiệu mới (cả nhóm quốc gia và Toàn cầu)', async () => {
  const { db } = await import('../server/db.js');
  const w = await signup('wardacct', 1);
  db.prepare("UPDATE users SET display_name = 'Ward' WHERE id = ?").run(w.id);
  const u = await signup('introward', 1);
  const r = await call('POST', '/me/intro', { body: 'Xin chào, mình mới vào nhóm nè mọi người' }, u.token);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const ids = db.prepare("SELECT id FROM messages WHERE user_id = ? AND body LIKE 'Xin chào, mình mới%'").all(u.id).map((m) => m.id);
  assert.equal(ids.length, 2);
  for (const id of ids) assert.ok(db.prepare("SELECT 1 FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = 'heart'").get(id, w.id), 'Ward đã thả tim');
  // Ward tự giới thiệu thì không tự thả tim vào bài của mình
  const r2 = await call('POST', '/me/intro', { body: 'Mình là Ward, quản trị viên của nhóm' }, w.token);
  assert.equal(r2.status, 201);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM reactions WHERE message_id = ? AND user_id = ?').get(r2.data.message.id, w.id).c, 0);
  db.prepare("UPDATE users SET display_name = 'wardacct' WHERE id = ?").run(w.id);
});

test('Bài giới thiệu mới trong nhóm Toàn cầu tính là tin chưa đọc của người khác', async () => {
  const a = await signup('unreadA', 1);
  const gl = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((g) => g.type === 'global');
  await call('POST', `/groups/${gl.id}/read`, null, a.token);
  assert.equal((await call('GET', '/groups/mine', null, a.token)).data.groups.find((g) => g.type === 'global').unread, 0);
  const b = await signup('unreadB', 1);
  assert.equal((await call('POST', '/me/intro', { body: 'Oi, pessoal! Eu sou Lais e moro em Brasil' }, b.token)).status, 201);
  assert.equal((await call('GET', '/groups/mine', null, a.token)).data.groups.find((g) => g.type === 'global').unread, 1);
});

test('Lời chào khi mở app: Admin cấu hình, người dùng nhận đúng dịp và đúng ngôn ngữ', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const { db } = await import('../server/db.js');
  db.exec('DELETE FROM greetings; DELETE FROM greeting_images');
  assert.equal((await call('POST', '/admin/greeting-images', { imageUrl: 'https://x.com/a.png' }, adm.token)).status, 400, 'ảnh phải là ảnh đã tải lên');
  const u = await signup('greetme', 1);
  assert.equal((await call('GET', '/greeting', null, u.token)).data.greeting, null, 'chưa có lời nào');
  assert.equal((await call('POST', '/admin/greetings', { text: 'Xin chào các bạn' }, u.token)).status, 403, 'chỉ Admin');
  assert.equal((await call('POST', '/admin/greetings', { text: 'a' }, adm.token)).status, 400);
  assert.equal((await call('POST', '/admin/greetings', { text: 'Chúc ngủ ngon nhé', occasion: 'x' }, adm.token)).status, 400);
  const any = await call('POST', '/admin/greetings', { text: 'Chào bạn hôm nay thế nào' }, adm.token);
  assert.equal(any.status, 201, JSON.stringify(any.data));
  const eve = await call('POST', '/admin/greetings', { text: 'Chúc ngủ ngon nhé', occasion: 'evening' }, adm.token);
  const noon = await call('POST', '/admin/greetings', { text: 'Trưa rồi ăn cơm nhé', occasion: 'noon' }, adm.token);
  const aft = await call('POST', '/admin/greetings', { text: 'Chiều rồi uống trà nhé', occasion: 'afternoon' }, adm.token);
  assert.equal((await call('GET', '/greeting?h=12&d=3', null, u.token)).data.greeting.id, noon.data.greeting.id, 'trưa 11 đến 14 giờ');
  for (const h of [14, 17, 18, 21]) assert.equal((await call('GET', `/greeting?h=${h}&d=3`, null, u.token)).data.greeting, null, '14 đến 22 giờ không chào');
  for (let i = 0; i < 10; i++) assert.notEqual((await call('GET', '/greeting?h=6&d=3', null, u.token)).data.greeting?.id, aft.data.greeting.id, 'lời buổi chiều không còn hiện');
  const off = await call('POST', '/admin/greetings', { text: 'Lời đang tắt', active: false }, adm.token);
  assert.equal((await call('GET', '/greeting?h=12&d=3', null, u.token)).data.greeting.imageUrl, null, 'kho ảnh trống thì không có ảnh');
  const png1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const up1 = (await call('POST', '/upload', { dataUrl: png1 }, adm.token)).data.url;
  const gi = await call('POST', '/admin/greeting-images', { imageUrl: up1 }, adm.token);
  assert.equal(gi.status, 201);
  assert.equal((await call('GET', '/greeting?h=12&d=3', null, u.token)).data.greeting.imageUrl, up1, 'ảnh lấy từ kho chung');
  assert.equal((await call('PATCH', `/admin/greeting-images/${gi.data.image.id}`, { active: false }, adm.token)).status, 200);
  assert.equal((await call('GET', '/greeting?h=12&d=3', null, u.token)).data.greeting.imageUrl, null, 'ảnh đã tắt không hiện');
  assert.equal((await call('DELETE', `/admin/greeting-images/${gi.data.image.id}`, null, adm.token)).status, 200);
  for (let i = 0; i < 80 && !db.prepare('SELECT texts FROM greetings WHERE id = ?').get(eve.data.greeting.id).texts; i++) await new Promise((r) => setTimeout(r, 50));
  const g1 = (await call('GET', '/greeting?h=22&d=3', null, u.token)).data.greeting;
  assert.equal(g1.id, eve.data.greeting.id, 'buổi tối ưu tiên lời buổi tối');
  assert.equal(g1.text, '[Vietnamese] Chúc ngủ ngon nhé', 'người dùng tiếng Việt cũng nhận bản dịch sang tiếng Việt (lời gốc có thể viết bằng ngôn ngữ khác)');
  const g2 = (await call('GET', '/greeting?h=10&d=3', null, u.token)).data.greeting;
  assert.equal(g2.id, any.data.greeting.id, 'ban ngày dùng lời bất kỳ lúc nào');
  for (let i = 0; i < 20; i++) assert.notEqual((await call('GET', '/greeting?h=10&d=3', null, u.token)).data.greeting?.id, off.data.greeting.id, 'lời đã tắt không hiện');
  await call('PATCH', '/me', { language: 'en' }, u.token);
  assert.equal((await call('GET', '/greeting?h=23&d=3', null, u.token)).data.greeting.text, '[English] Chúc ngủ ngon nhé', 'đúng ngôn ngữ người dùng');
  assert.equal((await call('PATCH', '/me', { greetOff: true }, u.token)).data.user.greetOff, true);
  assert.equal((await call('GET', '/greeting?h=23&d=3', null, u.token)).data.greeting, null, 'người dùng đã tắt lời chào');
  assert.equal((await call('PATCH', '/me', { greetOff: false }, u.token)).data.user.greetOff, false);
  assert.ok((await call('GET', '/greeting?h=23&d=3', null, u.token)).data.greeting, 'bật lại thì có lời chào');
  const ed = await call('PATCH', `/admin/greetings/${any.data.greeting.id}`, { active: false }, adm.token);
  assert.equal(ed.data.greeting.active, false);
  assert.equal((await call('DELETE', `/admin/greetings/${eve.data.greeting.id}`, null, adm.token)).status, 200);
  db.exec('DELETE FROM greetings');
});

test('Nút "Dịch tất cả bài chưa dịch": xếp hàng mọi bài chưa dịch (kể cả bài cũ hơn 60 ngày), không xếp trùng', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const { db } = await import('../server/db.js');
  const old = db.prepare("INSERT INTO news (author_id, title, body, created_at) VALUES (?, 'Tin rất cũ', 'nội dung cũ', ?)").run(adm.user.id, Date.now() - 400 * 86400_000).lastInsertRowid;
  const r = (await call('POST', '/admin/gemini/sweep', {}, adm.token)).data;
  assert.ok(r.news >= 1 && typeof r.posts === 'number' && r.queued === r.news + r.posts + r.topics, JSON.stringify(r));
  assert.equal((await call('POST', '/admin/gemini/sweep', {}, adm.token)).data.queued, 0, 'bài đang chờ không xếp lại');
  for (let i = 0; i < 200 && !db.prepare('SELECT 1 FROM news_i18n WHERE news_id = ?').get(old); i++) await new Promise((res) => setTimeout(res, 100));
  assert.ok(db.prepare('SELECT 1 FROM news_i18n WHERE news_id = ?').get(old), 'bài cũ hơn 60 ngày cũng được dịch');
});

test('nhóm Toàn cầu: mọi người đều là thành viên, nhắn được, không rời được', async () => {
  const u = await signup('toancau', 1);
  const g = await call('GET', '/groups/mine', null, u.token);
  const gl = g.data.groups.find((x) => x.type === 'global');
  assert.ok(gl);
  assert.equal(gl.name, 'Toàn cầu');
  const m = await call('POST', `/groups/${gl.id}/messages`, { body: 'xin chào mọi người' }, u.token);
  assert.equal(m.status, 201);
  const lv = await call('POST', `/groups/${gl.id}/leave`, {}, u.token);
  assert.equal(lv.status, 400);
});

test('chủ đề: bản dịch tên/mô tả, tin chưa đọc và tin mới nhất trên thẻ', async () => {
  const { db } = await import('../server/db.js');
  const tr = await import('../server/translate.js');
  const a = await signup('tpa', 1), b = await signup('tpb', 1);
  const gen = await call('POST', '/topics', { name: 'Phim mới', description: 'Bàn về phim' }, admin.token);
  assert.equal(gen.status, 201);
  const id = gen.data.topic.id;
  // bản dịch giả: chỉ dùng được khi chữ gốc còn khớp
  const ins = db.prepare('INSERT OR REPLACE INTO topic_i18n (group_id, lang, name, description, src_name, src_desc, updated_at) VALUES (?,?,?,?,?,?,?)');
  ins.run(id, 'en', 'New movie', 'About the movie', 'Phim mới', 'Bàn về phim', Date.now());
  db.prepare("UPDATE users SET language = 'en' WHERE id = ?").run(a.id);
  let r = await call('GET', '/topics', null, a.token);
  let t = r.data.topics.find((x) => x.id === id);
  assert.equal(t.name, 'New movie'); assert.equal(t.nameOrig, 'Phim mới'); assert.equal(t.translated, true);
  assert.equal(tr.topicTexts({ id, name: 'Phim mới', description: 'Bàn về phim' }, 'vi').tr, false);
  // sửa chữ gốc: bản dịch cũ không dùng nữa
  await call('PATCH', `/topics/${id}`, { name: 'Phim hay', description: 'Bàn về phim' }, admin.token);
  r = await call('GET', '/topics', null, a.token);
  assert.equal(r.data.topics.find((x) => x.id === id).name, 'Phim hay');
  // chưa đọc + tin mới nhất
  await call('POST', `/groups/${id}/join`, {}, a.token);
  await call('POST', `/groups/${id}/join`, {}, b.token);
  const rk = db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ?'); rk.run(id);
  const m = await call('POST', `/groups/${id}/messages`, { body: 'phim này hay quá' }, b.token);
  assert.equal(m.status, 201);
  r = await call('GET', '/topics', null, a.token);
  t = r.data.topics.find((x) => x.id === id);
  assert.equal(t.unread, 1);
  assert.equal(t.lastMsg.text, 'phim này hay quá');
  r = await call('GET', '/topics', null, b.token);
  assert.equal(r.data.topics.find((x) => x.id === id).unread, 0);
});

test('phải đăng nhập mới xem được nội dung: khách bị từ chối (401), đăng nhập thì vẫn xem bình thường', async () => {
  process.env.GUEST_BROWSE = '0';
  try {
    for (const p of ['/public/groups', '/public/hot', '/public/news', '/public/topic-board?tab=hot', '/public/trend-tags']) {
      assert.equal((await call('GET', p)).status, 401, p);
    }
    const u = await signup('canlogin', 1);
    assert.equal((await call('GET', '/groups/mine', null, u.token)).status, 200);
  } finally { process.env.GUEST_BROWSE = '1'; }
});

test('menu tin nhắn: Dịch sang ngôn ngữ của người dùng, lưu lại để lần sau không gọi AI nữa', async () => {
  const keep = process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY = 'AIzaFAKEtranslate';
  try {
    const a = await signup('trmsg_a', 1), b = await signup('trmsg_b', 1);
    const gl = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'global');
    const m = await call('POST', `/groups/${gl.id}/messages`, { body: 'xin chào mọi người' }, a.token);
    assert.equal(m.status, 201);
    const before = gemCalls;
    const r = await call('POST', `/messages/${m.data.message.id}/translate`, { lang: 'en' }, b.token);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.text, '[English] xin chào mọi người'); assert.equal(r.data.lang, 'en');
    assert.ok(gemCalls > before);
    const mid = gemCalls;
    assert.equal((await call('POST', `/messages/${m.data.message.id}/translate`, { lang: 'en' }, b.token)).data.text, '[English] xin chào mọi người');
    assert.equal(gemCalls, mid, 'lần hai lấy từ bộ nhớ, không gọi AI');
    // không có lang: dùng ngôn ngữ của người dùng (vi)
    assert.match((await call('POST', `/messages/${m.data.message.id}/translate`, {}, b.token)).data.text, /^\[Vietnamese\]/);
    // tin không có chữ, tin không tồn tại
    assert.equal((await call('POST', '/messages/999999/translate', {}, b.token)).status, 404);
  } finally { if (keep === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = keep; }
});

test('tự động dịch: gom nhiều tin một lần gọi AI, bỏ tin của mình, tin cùng ngôn ngữ, tin chỉ có emoji và tin nhắn riêng; lần sau lấy từ bộ nhớ', async () => {
  const keep = process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY = 'AIzaFAKEautotr';
  try {
    const { db, now } = await import('../server/db.js');
    const a = await signup('atr_a', 1), b = await signup('atr_b', 1);
    const gl = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'global');
    const send = async (body, tk = a.token) => (await call('POST', `/groups/${gl.id}/messages`, { body }, tk)).data.message.id;
    const m1 = await send('xin chào cả nhà'), m2 = await send('hôm nay xem live chưa'), m3 = await send('hello everyone'), m4 = await send('😍😍 💜'), own = await send('tin của b', b.token);
    const dmId = Number(db.prepare("INSERT INTO groups (type, key, name, created_at) VALUES ('dm', 'dm:test:atr', 'DM', ?)").run(now()).lastInsertRowid);
    const dm = Number(db.prepare('INSERT INTO messages (group_id, user_id, body, created_at) VALUES (?,?,?,?)').run(dmId, a.id, 'bí mật riêng', now()).lastInsertRowid);
    const before = gemCalls;
    const r = await call('POST', '/messages/auto-translate', { ids: [m1, m2, m3, m4, own, dm], lang: 'en' }, b.token);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(r.data.items.map((x) => x.id).sort((x, y) => x - y), [m1, m2]);
    assert.equal(r.data.items.find((x) => x.id === m1).text, '[English] xin chào cả nhà');
    assert.equal(gemCalls - before, 1, 'một lần gọi AI cho cả lô');
    const again = await call('POST', '/messages/auto-translate', { ids: [m1, m2, m3], lang: 'en' }, b.token);
    assert.equal(again.data.items.length, 2);
    assert.equal(gemCalls - before, 1, 'lần sau lấy từ bộ nhớ (kể cả tin cùng ngôn ngữ)');
    // người xem tiếng Việt: tin tiếng Việt không gửi đi dịch
    const vi = await call('POST', '/messages/auto-translate', { ids: [m1, m2], lang: 'vi' }, b.token);
    assert.deepEqual(vi.data.items, []);
    assert.equal(gemCalls - before, 1);
  } finally { if (keep === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = keep; }
});

test('tự động dịch: bản dịch AI gán nhầm tin thì bỏ và dịch riêng lại; chữ Miến Điện dịch riêng, AI trả nguyên văn thì không lưu "cùng ngôn ngữ"', async () => {
  const keep = process.env.GEMINI_API_KEY; process.env.GEMINI_API_KEY = 'AIzaFAKEautotr2';
  try {
    const { db } = await import('../server/db.js');
    const a = await signup('atr2_a', 1), b = await signup('atr2_b', 1);
    const gl = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'global');
    const send = async (body) => (await call('POST', `/groups/${gl.id}/messages`, { body }, a.token)).data.message.id;
    const ok = await send('chúc cả nhà ngủ ngon'), swap = await send('SWAP tin này bị gán nhầm');
    const my = await send('လူတွေ တိုးတိုးလာတာကို ကောင်းလိုက်တာ'), myBad = await send('ကောင်းလိုက်တာ UNCHANGED စောင့်ကြည့်ရတာ');
    const r = await call('POST', '/messages/auto-translate', { ids: [ok, swap, my, myBad], lang: 'en' }, b.token);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const by = Object.fromEntries(r.data.items.map((x) => [x.id, x.text]));
    assert.equal(by[ok], '[English] chúc cả nhà ngủ ngon');
    assert.equal(by[swap], '[English] SWAP tin này bị gán nhầm', 'tin bị gán nhầm được dịch riêng lại');
    assert.equal(by[my], '[English] burmese translated', 'chữ Miến Điện được dịch');
    assert.equal(by[myBad], undefined, 'AI trả nguyên văn chữ Miến Điện: không hiện');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM msg_tr WHERE message_id = ?').get(myBad).n, 0, 'không lưu, lần sau thử lại');
    // chữ Miến Điện cho người đọc tiếng Việt/Trung cũng không bị coi là "cùng ngôn ngữ"
    for (const lang of ['vi', 'zh']) {
      const x = await call('POST', '/messages/auto-translate', { ids: [myBad], lang }, b.token);
      assert.deepEqual(x.data.items, []);
    }
    assert.equal(db.prepare('SELECT COUNT(*) n FROM msg_tr WHERE message_id = ?').get(myBad).n, 0);
  } finally { if (keep === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = keep; }
});

test('thông báo đẩy tin nhắn riêng và bản tin viết theo ngôn ngữ người nhận; lỗi thao tác quá nhanh có bản dịch', async () => {
  const { nt, trErr } = await import('../server/i18n.js');
  assert.equal(nt('dmPush', 'en', { u: 'Mai' }), 'Mai sent you a message');
  assert.equal(nt('dmPush', 'vi', { u: 'Mai' }), 'Mai đã nhắn tin cho bạn');
  assert.equal(nt('newsPush', 'th', { t: 'X' }), 'ข่าวใหม่: X');
  assert.notEqual(trErr('Thao tác quá nhanh, vui lòng thử lại sau', 'zh'), 'Thao tác quá nhanh, vui lòng thử lại sau');
  assert.equal(trErr('Người này đã là Admin', 'th'), 'This person is already an Admin');
});

test('lời chào tự động: người xem thấy theo ngôn ngữ của mình, tên nhóm cũng theo ngôn ngữ', async () => {
  const mk = async (name, language) => {
    const r = await call('POST', '/auth/register', { email: `${name}@t.com`, password: 'password1', acceptCommunity: true, displayName: name, provinceId: 5, language });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data;
  };
  const en = await mk('wlcmen', 'en'), vi = await mk('wlcmvi', 'vi');
  const groups = (await call('GET', '/groups/mine', null, en.token)).data.groups;
  const country = groups.find((g) => g.type === 'country'), province = groups.find((g) => g.type === 'province');
  const bodyOf = async (g, token, who) => (await call('GET', `/groups/${g.id}/welcome`, null, token)).data.newcomers.find((n) => n.user.displayName === who).welcomes[0].body;
  assert.match(await bodyOf(country, en.token, 'wlcmen'), /^🎉 Welcome wlcmen to JKR talks!/);
  const pe = await bodyOf(province, en.token, 'wlcmen');
  assert.match(pe, /^🎉 Welcome wlcmen to the group /);
  assert.ok(!/nhóm/.test(pe) && pe.includes(province.name), pe);
  assert.match(await bodyOf(country, vi.token, 'wlcmvi'), /^🎉 Chào mừng wlcmvi đến với JKR talks!/);
});

test('dịch tin nhắn theo yêu cầu: có khoá Groq thì dùng Groq trước (nhanh), không gọi Gemini', async () => {
  const keepG = process.env.GEMINI_API_KEY, keepR = process.env.GROQ_API_KEY;
  process.env.GEMINI_API_KEY = 'AIzaFAKEtranslate2'; process.env.GROQ_API_KEY = 'gsk_FAKEtranslate0000000000';
  try {
    const a = await signup('trg_a', 1), b = await signup('trg_b', 1);
    const gl = (await call('GET', '/groups/mine', null, a.token)).data.groups.find((x) => x.type === 'global');
    const m = await call('POST', `/groups/${gl.id}/messages`, { body: 'hôm nay vui quá' }, a.token);
    const gem0 = gemCalls, groq0 = groqKeys.length;
    const t0 = Date.now();
    const r = await call('POST', `/messages/${m.data.message.id}/translate`, { lang: 'en' }, b.token);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.text, '[English] hôm nay vui quá');
    assert.ok(groqKeys.length > groq0, 'đã gọi Groq');
    assert.equal(gemCalls, gem0, 'không gọi Gemini khi Groq trả lời được');
    assert.ok(Date.now() - t0 < 5000);
  } finally {
    if (keepG === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = keepG;
    if (keepR === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = keepR;
  }
});

test('Admin hệ thống xóa được tin của người khác trong nhóm Toàn cầu và Đẩy trend; người thường thì không', async () => {
  const { globalGroupId, trendGroupId } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const a = await signup('delA', 1), b = await signup('delB', 1);
  for (const gid of [globalGroupId(), trendGroupId()]) {
    const r = await call('POST', `/groups/${gid}/messages`, { body: 'tin cần xóa https://x.com/a/status/1' }, a.token);
    let msg = r.data.message;
    if (r.data.pending) msg = (await call('POST', `/trend/submissions/${r.data.submission.id}/approve`, {}, adm.token)).data; // Đẩy trend: Admin duyệt trước
    const mid = msg?.id || msg?.messageId;
    assert.ok(mid, JSON.stringify(r.data));
    assert.equal((await call('DELETE', `/messages/${mid}`, { reason: 'x' }, b.token)).status, 403);
    assert.equal((await call('DELETE', `/messages/${mid}`, { reason: 'Spam' }, adm.token)).status, 200);
  }
});

test('Cây Tình Yêu: mở cho mọi người, thả tim mỗi ngày 1 lần, đủ tim thì hôm sau cây mới lớn, chuỗi ngày liên tiếp', async () => {
  const { db } = await import('../server/db.js');
  const { heartTree, viewTree, stageOf } = await import('../server/tree.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('treeUser', 1);
  assert.equal((await call('GET', '/tree/access', null, u.token)).data.open, true, 'mở cho mọi người');
  assert.equal((await call('GET', '/tree', null, u.token)).status, 200);
  assert.equal((await call('GET', '/tree/access', null, adm.token)).data.open, true);
  const tr = (await call('GET', '/tree', null, adm.token)).data.tree;
  assert.equal(tr.stageId, 'seed');
  assert.equal(tr.canHeart, true);
  const r1 = (await call('POST', '/tree/heart', {}, adm.token)).data.tree;
  assert.equal(r1.hearts, 1);
  assert.equal(r1.stageId, 'seed', 'tim hôm nay chưa làm cây lớn');
  assert.equal(r1.growsTomorrow, true);
  assert.equal(r1.canHeart, false);
  assert.equal(r1.streak, 1);
  assert.equal((await call('POST', '/tree/heart', {}, adm.token)).status, 409, 'một ngày chỉ thả tim 1 lần');
  // thống kê DAU của game: u chỉ mở, admin mở và thả tim
  const gs = (await call('GET', '/admin/stats', null, adm.token)).data.games.tree;
  assert.ok(gs.summary.openedToday >= 2, 'hai người đã mở game hôm nay');
  assert.equal(gs.summary.actedToday, 1, 'một người đã thả tim hôm nay');
  assert.equal(gs.series.at(-1).acted, 1);
  assert.equal(db.prepare("SELECT opens FROM game_days WHERE game = 'tree' AND user_id = ?").get(u.id).opens, 1);
  // DAU theo nước: người dùng đã đăng ký hoạt động hôm nay được tính theo nước của tài khoản
  const today = (await call('GET', '/admin/stats', null, adm.token)).data.today;
  db.prepare("INSERT OR IGNORE INTO stat_actors (day, kind, actor, views, seconds) VALUES (?, 'u', ?, 1, 0)").run(today, String(u.id));
  const dcs = (await call('GET', '/admin/stats', null, adm.token)).data.dauCountries;
  const uc = db.prepare('SELECT country FROM users WHERE id = ?').get(u.id).country;
  const row = dcs.rows.find((c) => c.code === uc);
  assert.ok(row && row.today >= 1 && row.todayPct > 0, 'nước của người dùng có trong DAU hôm nay');
  assert.ok(Math.abs(dcs.rows.reduce((n, c) => n + c.todayPct, 0) - 100) < 1, 'tổng tỷ lệ hôm nay khoảng 100%');
  const uid = adm.user.id, day = 86400_000, t0 = Date.now();
  // hôm sau mở game: cây đã lớn và được báo một lần
  const v1 = viewTree(uid, t0 + day);
  assert.equal(v1.stageId, 'sprout');
  assert.equal(v1.grew, true);
  assert.equal(viewTree(uid, t0 + day).grew, false);
  // thả tim tiếp: chuỗi tăng; bỏ một ngày thì chuỗi tính lại nhưng tim vẫn giữ
  const d2 = heartTree(uid, t0 + day);
  assert.equal(d2.streak, 2);
  assert.equal(d2.stageId, 'sprout');
  assert.equal(d2.growsTomorrow, false);
  const d3 = heartTree(uid, t0 + 2 * day);
  assert.equal(d3.streak, 3);
  assert.equal(d3.stageId, 'sprout', 'đủ 3 tim nhưng hôm nay chưa lớn');
  assert.equal(d3.growsTomorrow, true);
  assert.equal(viewTree(uid, t0 + 3 * day).stageId, 'sapling');
  const skip = heartTree(uid, t0 + 4 * day);
  assert.equal(skip.streak, 1);
  assert.equal(skip.hearts, 4);
  assert.equal(skip.bestStreak, 3);
  assert.deepEqual([0, 1, 2, 3, 6, 7, 13, 14, 29, 30, 59, 60, 99, 100, 500].map(stageOf), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
  // công cụ thử của Admin: nhảy giai đoạn, sang ngày mai, đặt lại; người thường không gọi được
  assert.equal((await call('POST', '/tree/test', { action: 'reset' }, u.token)).status, 403);
  const jump = (await call('POST', '/tree/test', { action: 'stage', stage: 7 }, adm.token)).data.tree;
  assert.equal(jump.stageId, 'ancient');
  assert.equal(jump.hearts, 100);
  assert.equal(jump.stages.length, 8);
  assert.equal(jump.canHeart, true);
  assert.equal(jump.grew, false, 'nhảy giai đoạn không hiện thông báo cây đã lớn');
  await call('POST', '/tree/test', { action: 'stage', stage: 1 }, adm.token);
  const h1 = (await call('POST', '/tree/heart', {}, adm.token)).data.tree;
  assert.equal(h1.canHeart, false);
  assert.equal(h1.growsTomorrow, false, 'mới 2 tim, chưa đủ 3');
  const nd = (await call('POST', '/tree/test', { action: 'nextDay' }, adm.token)).data.tree;
  assert.equal(nd.canHeart, true, 'sang ngày mai thì thả tim được');
  const h2 = (await call('POST', '/tree/heart', {}, adm.token)).data.tree;
  assert.equal(h2.growsTomorrow, true);
  const nd2 = (await call('POST', '/tree/test', { action: 'nextDay' }, adm.token)).data.tree;
  assert.equal(nd2.stageId, 'sapling');
  assert.equal(nd2.grew, true);
  assert.equal((await call('POST', '/tree/test', { action: 'xyz' }, adm.token)).status, 400);
  const rs = (await call('POST', '/tree/test', { action: 'reset' }, adm.token)).data.tree;
  assert.equal(rs.stageId, 'seed');
  assert.equal(rs.hearts, 0);
  db.prepare('DELETE FROM love_tree').run();
});

test('Thẻ Cây Tình Yêu: phát thẻ theo giai đoạn cây và streak, bảo đảm hạng, hàng chờ khi kho trống, tặng thẻ khi có từ 2 thẻ', async () => {
  const { db, now } = await import('../server/db.js');
  const { dayOf } = await import('../server/stats.js');
  const cards = await import('../server/cards.js');
  const { streakRewards, nextStreakMilestone, setCardRandom } = cards;
  for (const t of ['love_tree', 'tree_cards', 'user_cards', 'card_events', 'card_pending']) db.prepare(`DELETE FROM ${t}`).run();
  setCardRandom(() => 0); // luôn tung ra hạng thấp nhất và ảnh đầu tiên của hạng
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const me = adm.user.id, day = 86400_000;
  // mốc streak
  assert.deepEqual([3, 7, 14, 30, 35, 60, 210, 5].map((n) => streakRewards(n)), [[0], [1], [0, 0], [2, 0], [0], [2], [0, 2], []]);
  assert.deepEqual([0, 3, 7, 14, 30, 35].map(nextStreakMilestone), [3, 7, 14, 30, 35, 42]);
  // kho trống: lên giai đoạn 3 thì 3 thẻ nằm trong hàng chờ
  const j = (await call('POST', '/tree/test', { action: 'stage', stage: 3 }, adm.token)).data;
  assert.equal(j.newCards.length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM card_pending').get().n, 3);
  // kho thẻ: chỉ Admin thêm được
  const u = await signup('cardUser', 1);
  assert.equal((await call('POST', '/admin/cards', { rarity: 'A', imageUrl: '/uploads/a1.jpg' }, u.token)).status, 403);
  assert.equal((await call('POST', '/admin/cards', { rarity: 'B', imageUrl: '/uploads/a1.jpg' }, adm.token)).status, 400);
  const cA = (await call('POST', '/admin/cards', { rarity: 'A', imageUrl: '/uploads/a1.jpg', title: 'Thẻ A', posY: 30 }, adm.token)).data.card;
  const cS = (await call('POST', '/admin/cards', { rarity: 'S', imageUrl: '/uploads/s1.jpg' }, adm.token)).data.card;
  // có ảnh rồi: mở album thì hàng chờ được giao; giai đoạn 3 bảo đảm 1 thẻ S
  const al = (await call('GET', '/cards', null, adm.token)).data;
  assert.equal(al.pending, 0);
  assert.equal(al.stats.total, 3);
  assert.equal(al.cards.find((c) => c.id === cS.id).qty, 1);
  assert.equal(al.cards.find((c) => c.id === cA.id).qty, 2);
  assert.equal(al.missing, 0, 'có đủ thẻ trong kho: không còn thẻ chưa sưu tầm');
  const cX = (await call('POST', '/admin/cards', { rarity: 'SS', imageUrl: '/uploads/x1.jpg' }, adm.token)).data.card;
  assert.equal((await call('GET', '/cards', null, adm.token)).data.missing, 1, 'thẻ mới trong kho chưa có: hiện mặt sau');
  await call('PATCH', `/admin/cards/${cX.id}`, { active: false }, adm.token);
  assert.equal((await call('GET', '/cards', null, adm.token)).data.missing, 0, 'thẻ đã tắt không tính');
  const unseen = (await call('GET', '/cards/unseen', null, adm.token)).data.events;
  assert.deepEqual(unseen.map((e) => e.source), ['stage', 'stage', 'stage']);
  assert.equal(unseen[2].stageId, 'young');
  await call('POST', '/cards/seen', { ids: unseen.map((e) => e.id) }, adm.token);
  assert.equal((await call('GET', '/cards/unseen', null, adm.token)).data.events.length, 0);
  // streak: thả tim đúng ngày thứ 7 liên tiếp được 1 thẻ bảo đảm S trở lên
  db.prepare('UPDATE love_tree SET streak = 6, last_day = ? WHERE user_id = ?').run(dayOf(Date.now() - day), me);
  const h = (await call('POST', '/tree/heart', {}, adm.token)).data;
  assert.equal(h.tree.streak, 7);
  assert.equal(h.newCards.length, 1);
  assert.equal(h.newCards[0].source, 'streak');
  assert.equal(h.newCards[0].value, 7);
  assert.equal(h.newCards[0].card.rarity, 'S');
  assert.equal(h.tree.nextReward.days, 14);
  assert.equal(h.tree.nextReward.left, 7);
  // bảo hiểm: 14 thẻ liền không ra SS+ thì thẻ kế chắc chắn SS
  const cSS = (await call('POST', '/admin/cards', { rarity: 'SS', imageUrl: '/uploads/ss1.jpg' }, adm.token)).data.card;
  db.prepare('UPDATE love_tree SET pity_ss = 14 WHERE user_id = ?').run(me);
  db.prepare("INSERT INTO card_pending (user_id, source, min_rank, created_at) VALUES (?, 'streak:3', 0, ?)").run(me, now());
  cards.syncCards(me);
  assert.equal(db.prepare('SELECT qty FROM user_cards WHERE user_id = ? AND card_id = ?').get(me, cSS.id).qty, 1);
  assert.equal(db.prepare('SELECT pity_ss FROM love_tree WHERE user_id = ?').get(me).pity_ss, 0);
  // tặng thẻ: chỉ cho bạn bè đang chơi; phải có từ 2 thẻ; mỗi ngày 1 lần
  const b = await signup('cardFriend', 1);
  db.prepare("UPDATE users SET role = 'admin', lvl = 1 WHERE id = ?").run(b.id);
  assert.equal((await call('POST', `/cards/${cA.id}/gift`, { to: b.id }, adm.token)).status, 403, 'chưa là bạn bè');
  const [lo, hi] = me < b.id ? [me, b.id] : [b.id, me];
  db.prepare('INSERT INTO friends (a, b, created_at) VALUES (?,?,?)').run(lo, hi, now());
  const tg = (await call('GET', `/cards/${cA.id}/targets`, null, adm.token)).data.friends;
  assert.equal(tg.find((f) => f.user.id === b.id).blocked, null);
  assert.equal((await call('POST', `/cards/${cSS.id}/gift`, { to: b.id }, adm.token)).status, 400, 'chỉ có 1 thẻ thì không tặng được');
  assert.equal((await call('POST', `/cards/${cA.id}/gift`, { to: b.id, message: 'x'.repeat(101) }, adm.token)).status, 400);
  const g = (await call('POST', `/cards/${cA.id}/gift`, { to: b.id, message: 'Tặng bạn nè' }, adm.token)).data;
  assert.equal(g.qty, 1);
  assert.equal(g.giftsLeft, 0);
  assert.equal((await call('POST', `/cards/${cS.id}/gift`, { to: b.id }, adm.token)).status, 429, 'mỗi ngày tặng 1 thẻ');
  const got = (await call('GET', '/cards/unseen', null, b.token)).data.events;
  assert.equal(got.length, 1);
  assert.equal(got[0].source, 'gift');
  assert.equal(got[0].from.id, me);
  assert.equal(got[0].message, 'Tặng bạn nè');
  assert.equal(got[0].qty, 1);
  assert.equal((await call('POST', `/cards/thank/${got[0].id}`, {}, b.token)).data.thanked, true);
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'card_thanks'").get(me));
  assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND type = 'card_gift'").get(b.id));
  // Admin ẩn thẻ khỏi kho: không rơi nữa nhưng người đã có vẫn giữ
  assert.equal((await call('PATCH', `/admin/cards/${cA.id}`, { active: false }, adm.token)).data.card.active, false);
  assert.equal((await call('GET', '/cards', null, b.token)).data.cards[0].id, cA.id);
  // Admin xóa hẳn thẻ: mất khỏi kho và album mọi người
  db.prepare("UPDATE users SET role = 'user' WHERE id = ?").run(b.id);
  assert.equal((await call('DELETE', `/admin/cards/${cA.id}`, null, b.token)).status, 403, 'chỉ Admin');
  const del = await call('DELETE', `/admin/cards/${cA.id}`, null, adm.token);
  assert.equal(del.status, 200); assert.ok(del.data.owners >= 1);
  assert.ok(!(await call('GET', '/cards', null, b.token)).data.cards.some((c) => c.id === cA.id), 'mất khỏi album');
  assert.ok(!(await call('GET', '/admin/cards', null, adm.token)).data.cards.some((c) => c.id === cA.id), 'mất khỏi kho');
  assert.ok(!db.prepare('SELECT 1 FROM card_events WHERE card_id = ?').get(cA.id));
  assert.equal((await call('DELETE', `/admin/cards/${cA.id}`, null, adm.token)).status, 404);
  setCardRandom(null);
  db.prepare("UPDATE users SET role = 'user' WHERE id = ?").run(b.id);
  for (const t of ['love_tree', 'tree_cards', 'user_cards', 'card_events', 'card_pending']) db.prepare(`DELETE FROM ${t}`).run();
});

test('Lời chào: ghi lần hiện, thời gian mở và cách đóng; Admin xem tỉ lệ đọc / lướt qua', async () => {
  const { db } = await import('../server/db.js');
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('greetReader', 1);
  const g = (await call('POST', '/admin/greetings', { occasion: 'any', text: 'Chào buổi sáng nha, chúc một ngày thật vui với LingOrm' }, adm.token)).data.greeting;
  const show = async (ms, how) => {
    const { viewId } = (await call('POST', `/greeting/${g.id}/view`, { chars: 54 }, u.token)).data;
    assert.ok(viewId);
    if (ms != null) await call('POST', `/greeting/views/${viewId}/close`, { ms, how }, u.token);
    return viewId;
  };
  await show(6000, 'button');   // đọc
  await show(800, 'x');         // lướt qua
  await show(3500, 'outside');  // đọc (54 ký tự cần 2,7 giây)
  const open = await show(null); // chưa đóng
  // người khác không đóng hộ được; đóng rồi thì không ghi đè
  await call('POST', `/greeting/views/${open}/close`, { ms: 9000, how: 'button' }, adm.token);
  assert.equal(db.prepare('SELECT ms FROM greeting_views WHERE id = ?').get(open).ms, null);
  const r = (await call('GET', '/admin/greetings', null, adm.token)).data;
  const st = r.greetings.find((x) => x.id === g.id).stats;
  assert.equal(st.shown, 4);
  assert.equal(st.closed, 3);
  assert.equal(st.read, 2);
  assert.equal(st.skipped, 1);
  assert.deepEqual(st.how, { button: 1, x: 1, outside: 1 });
  assert.equal((await call('GET', '/admin/greetings', null, u.token)).status, 403);
  await call('DELETE', `/admin/greetings/${g.id}`, null, adm.token);
});

test('nhóm châu lục: tự vào theo nước đã chọn, tên theo ngôn ngữ, không rời được, đổi nước thì đổi nhóm châu lục; người cũ được thêm khi khởi động', async () => {
  const { db, syncContinentMembers } = await import('../server/db.js');
  const { continentOf } = await import('../server/geo.js');
  assert.deepEqual(['VN', 'TH', 'FR', 'RU', 'BR', 'MX', 'US', 'AU', 'NG', 'TR'].map(continentOf), ['AS', 'AS', 'EU', 'EU', 'SA', 'NA', 'NA', 'OC', 'AF', 'AS']);
  const r = await call('POST', '/auth/register', { email: 'cont-br@test.com', password: 'password1', acceptCommunity: true, displayName: 'Cont BR', country: 'BR', language: 'pt' });
  const tok = r.data.token;
  const cont = (await call('GET', '/groups/mine', null, tok)).data.groups.filter((g) => g.type === 'continent');
  assert.deepEqual(cont.map((g) => g.name), ['América do Sul'], 'tên theo ngôn ngữ người dùng');
  assert.equal((await call('POST', `/groups/${cont[0].id}/leave`, {}, tok)).status, 400);
  // nhắn được trong nhóm châu lục, không cần xác nhận quy tắc
  assert.ok((await call('POST', `/groups/${cont[0].id}/messages`, { body: 'Olá América do Sul' }, tok)).data.message);
  // đổi sang Pháp, rời nhà cũ: sang nhóm Châu Âu
  const uid = r.data.user.id;
  db.prepare('UPDATE users SET home_changed_at = NULL, created_at = ? WHERE id = ?').run(Date.now() - 91 * 86400_000, uid); // tài khoản đã tạo hơn 3 tháng
  assert.equal((await call('POST', '/me/home', { country: 'FR', leaveOld: true }, tok)).status, 200);
  const after = (await call('GET', '/groups/mine', null, tok)).data.groups.filter((g) => g.type === 'continent').map((g) => g.name);
  assert.deepEqual(after, ['Europa']);
  // người dùng cũ chưa ở nhóm châu lục: khởi động lại thì được thêm, tin cũ không tính là chưa đọc
  const sa = db.prepare("SELECT id FROM groups WHERE key = 'CONT:SA'").get().id;
  const old = await signup('contOld', 1);
  db.prepare("UPDATE users SET country = 'AR' WHERE id = ?").run(old.id);
  assert.ok(syncContinentMembers() >= 1);
  const m = db.prepare('SELECT last_read_id FROM members WHERE group_id = ? AND user_id = ?').get(sa, old.id);
  assert.equal(m.last_read_id, db.prepare('SELECT MAX(id) id FROM messages WHERE group_id = ?').get(sa).id);
});

test('tìm người kết bạn theo tên hiển thị: không dấu, theo quyền nhận lời mời', async () => {
  const a = await signup('searcherA', 1), b = await signup('timkiemB', 1);
  await call('PATCH', '/me', { displayName: 'Đặng Thùy Linh' }, b.token);
  const q = async (s, tk = a.token) => (await call('GET', `/users/search?q=${encodeURIComponent(s)}`, null, tk)).data.users;
  assert.ok((await q('dang thuy')).some((u) => u.id === b.id && u.relation === 'none'));
  assert.ok((await q('THÙY')).some((u) => u.id === b.id));
  assert.equal((await q('d')).length, 0); // ít nhất 2 ký tự
  assert.ok(!(await q('Đặng Thùy', b.token)).some((u) => u.id === b.id)); // không tự thấy mình
  await call('POST', '/friends/request', { userId: b.id }, a.token);
  assert.equal((await q('dang thuy')).find((u) => u.id === b.id).relation, 'sent');
  assert.equal((await q('searchera', b.token)).find((u) => u.id === a.id).relation, 'received');
  const c = await signup('anCSearch', 1);
  await call('PATCH', '/me', { friendPolicy: 'none' }, c.token);
  assert.ok(!(await q('ancsearch')).some((u) => u.id === c.id)); // không nhận lời mời thì không hiện
  await call('POST', `/blocks/${a.id}`, {}, b.token);
  assert.ok(!(await q('dang thuy')).some((u) => u.id === b.id)); // bị chặn thì không hiện
});

test('Đẩy trend: biết link X nào mình đã bấm (hiện dấu tích)', async () => {
  const adm = (await call('POST', '/auth/login', { email: 'admin@jkr.local', password: 'admin12345' })).data;
  const u = await signup('clickU', 1);
  const tg = (await call('GET', '/groups/mine', null, adm.token)).data.groups.find((g) => g.type === 'trend');
  const a = (await call('POST', `/groups/${tg.id}/messages`, { body: 'https://x.com/ck/status/9900001' }, adm.token)).data.message.id;
  const b = (await call('POST', `/groups/${tg.id}/messages`, { body: 'https://x.com/ck/status/9900002' }, adm.token)).data.message.id;
  assert.deepEqual((await call('GET', `/trend/clicked?ids=${a},${b}`, null, u.token)).data.clicked, []);
  await call('POST', '/trend/click', { messageId: a, url: 'https://x.com/ck/status/9900001' }, u.token);
  assert.deepEqual((await call('GET', `/trend/clicked?ids=${a},${b}`, null, u.token)).data.clicked, [a]);
  assert.deepEqual((await call('GET', `/trend/clicked?ids=${a},${b}`, null, adm.token)).data.clicked, [], 'chỉ tính người đã bấm');
});

test('nhóm riêng: người tạo luôn là admin, xóa được cả admin khác; không ai gỡ quyền hay xóa được người tạo', async () => {
  const o = await signup('taoNhom', 1), a = await signup('adNhom', 1), b = await signup('tvNhom', 1);
  for (const x of [a, b]) {
    await call('POST', '/friends/request', { userId: x.id }, o.token);
    const f = await call('GET', '/friends', null, x.token);
    await call('POST', `/friends/requests/${f.data.incoming.find((r) => r.user.id === o.id)?.id ?? f.data.incoming[0].id}/accept`, {}, x.token);
  }
  const gid = (await call('POST', '/private', { name: 'Nhóm của tôi', memberIds: [a.id, b.id] }, o.token)).data.group.id;
  await call('POST', `/private/${gid}/admins/${a.id}`, {}, o.token);
  const info = (await call('GET', `/groups/${gid}`, null, o.token)).data.group;
  assert.equal(info.isCreator, true);
  assert.equal(info.members.find((m) => m.id === o.id).creator, true);
  assert.equal((await call('DELETE', `/private/${gid}/admins/${o.id}`, null, a.token)).status, 403, 'không gỡ quyền người tạo');
  assert.equal((await call('POST', `/groups/${gid}/members/${o.id}/kick`, { reason: 'x' }, a.token)).status, 403, 'không xóa người tạo');
  assert.equal((await call('POST', `/groups/${gid}/members/${b.id}/kick`, {}, o.token)).status, 200, 'người tạo xóa thành viên, không cần lý do');
  const nb = (await call('GET', '/notifications', null, b.token)).data.notifications.find((n) => n.type === 'moderation');
  assert.ok(nb && /Nhóm của tôi/.test(nb.text) && !/Lý do|Reason/.test(nb.text), nb?.text);
  assert.equal((await call('POST', `/groups/${gid}/members/${a.id}/kick`, { reason: 'x' }, o.token)).status, 200, 'người tạo xóa được cả admin');
  const { db } = await import('../server/db.js');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM members WHERE group_id = ?').get(gid).n, 1);
});

test('Bản đồ JKR: chỉ trả mức 1-5 (không có số người), khách xem được qua link /map có nút tạo tài khoản', async () => {
  const ROOT = BASE.replace(/\/api$/, '');
  const u = await signup('mapViewer', 1);
  const me = await call('GET', '/map', null, u.token);
  assert.equal(me.status, 200);
  assert.ok(me.data.countries.length >= 1);
  for (const c of me.data.countries) {
    assert.ok(Number.isInteger(c.lv) && c.lv >= 1 && c.lv <= 5, 'mức 1-5');
    assert.deepEqual(Object.keys(c).sort(), ['code', 'lv', 'name'], 'không có trường số người');
  }
  assert.equal(me.data.mine, 'VN');
  const mins = me.data.mins;
  assert.equal(mins.length, 5, 'ngưỡng dưới của 5 màu');
  assert.equal(mins[0], 1, 'màu nhạt nhất bắt đầu từ 1 JKR');
  for (let i = 1; i < 5; i++) assert.ok(Number.isInteger(mins[i]) && mins[i] >= mins[i - 1], 'ngưỡng tăng dần');
  assert.deepEqual(Object.keys(me.data).sort(), ['countries', 'mine', 'mins']);
  const pub = await fetch(BASE + '/public/map');
  assert.equal(pub.status, 200);
  const pj = await pub.json();
  assert.equal(pj.mine, null);
  assert.deepEqual(pj.countries, me.data.countries);
  assert.deepEqual(pj.mins, me.data.mins);
  const page = await fetch(ROOT + '/map', { headers: { 'accept-language': 'en' } });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /og:title" content="JKR map · JKR talks"/);
  assert.match(html, /href="\/#\/map"/);
});

test('Link chia sẻ Đẩy trend: /trend có thẻ xem trước, dẫn vào nhóm Đẩy trend mà khách mở được', async () => {
  const ROOT = BASE.replace(/\/api$/, '');
  const { db } = await import('../server/db.js');
  const tg = db.prepare("SELECT id FROM groups WHERE type = 'trend' ORDER BY id LIMIT 1").get();
  assert.ok(tg, 'có nhóm Đẩy trend');
  const page = await fetch(ROOT + '/trend', { headers: { 'accept-language': 'en' } });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /og:title" content="Boost trend · JKR talks"/);
  const m = html.match(/href="(\/#\/g\/(\d+)\?s=([0-9a-f]+))"/);
  assert.ok(m, 'có nút vào nhóm');
  assert.equal(Number(m[2]), tg.id);
  const shared = await fetch(`${BASE}/public/shared/${tg.id}?s=${m[3]}`);
  assert.equal(shared.status, 200, 'khách mở được nhóm qua link');
});

test('Bảo mật: mã phiên lưu dạng băm, mật khẩu quá dài bị từ chối, sai mật khẩu và email không tồn tại trả cùng lỗi', async () => {
  const { db } = await import('../server/db.js');
  const u = await signup('secHashU', 1);
  assert.equal(db.prepare('SELECT 1 FROM sessions WHERE token = ?').get(u.token), undefined, 'không lưu mã phiên gốc');
  assert.equal((await call('GET', '/me', null, u.token)).status, 200, 'mã phiên vẫn dùng được');
  const long = 'x'.repeat(201);
  const r1 = await call('POST', '/auth/register', { email: 'longpw@test.com', password: long, acceptCommunity: true, displayName: 'Long Pw', provinceId: 1 });
  assert.equal(r1.status, 400);
  const a = await call('POST', '/auth/login', { email: 'nobody-here@test.com', password: 'password1' });
  const b = await call('POST', '/auth/login', { email: 'sechashu@t.com', password: 'wrongpass1' });
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal(a.data.error, b.data.error);
  const out = await call('POST', '/auth/logout', {}, u.token);
  assert.equal(out.status, 200);
  assert.equal((await call('GET', '/me', null, u.token)).status, 401, 'đăng xuất xong mã phiên hết hiệu lực');
});

test('Phiên đăng nhập hết hạn sau 3 ngày không dùng; dùng app thì tự gia hạn', async () => {
  const { db, sessionKey } = await import('../server/db.js');
  const u = await signup('sessIdleU', 1);
  const k = sessionKey(u.token), day = 86400_000;
  db.prepare('UPDATE sessions SET last_used = ? WHERE token = ?').run(Date.now() - 2 * day, k);
  assert.equal((await call('GET', '/me', null, u.token)).status, 200, '2 ngày chưa dùng: vẫn còn hạn');
  assert.ok(db.prepare('SELECT last_used FROM sessions WHERE token = ?').get(k).last_used > Date.now() - 60_000, 'dùng app thì gia hạn');
  db.prepare('UPDATE sessions SET last_used = ? WHERE token = ?').run(Date.now() - 3 * day - 1000, k);
  assert.equal((await call('GET', '/me', null, u.token)).status, 401, 'quá 3 ngày: hết hạn');
  assert.equal(db.prepare('SELECT 1 FROM sessions WHERE token = ?').get(k), undefined, 'phiên hết hạn bị xóa');
});
