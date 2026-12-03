// Tạo public/worldmap.json (hình các nước cho Bản đồ JKR trong trang Thống kê) từ dữ liệu Natural Earth 1:50m.
// Chạy một lần khi cần cập nhật: node tools/gen-worldmap.mjs <đường dẫn ne_50m_admin_0_countries.geojson>
// (tải ở https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_countries.geojson)
// Phép chiếu Natural Earth, bỏ Nam Cực, rút gọn đường viền (Douglas-Peucker), mỗi nước một chuỗi path SVG theo mã ISO 2 chữ.
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src) { console.error('Thiếu đường dẫn file geojson'); process.exit(1); }
const geo = JSON.parse(fs.readFileSync(src, 'utf8'));

const W = 1000;
const XMAX = 0.8707 * Math.PI; // nửa chiều ngang của phép chiếu
const S = W / (2 * XMAX);
const LAT_TOP = 84, LAT_BOT = -57;
function proj(lon, lat) {
  const l = (lon * Math.PI) / 180, p = (lat * Math.PI) / 180, p2 = p * p, p4 = p2 * p2;
  const x = l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)));
  const y = p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)));
  return [x, y];
}
const Y0 = proj(0, LAT_TOP)[1];
const H = Math.round((Y0 - proj(0, LAT_BOT)[1]) * S);
const pt = (lon, lat) => { const [x, y] = proj(lon, Math.max(LAT_BOT - 3, Math.min(LAT_TOP + 3, lat))); return [(x + XMAX) * S, (Y0 - y) * S]; };

// Douglas-Peucker
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = len === 1 && !dx && !dy ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay) : Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const area = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; s += x1 * y2 - x2 * y1; } return Math.abs(s / 2); };
const r1 = (v) => Math.round(v * 10) / 10;
function ringPath(r) {
  let out = `M${r1(r[0][0])} ${r1(r[0][1])}`, px = r1(r[0][0]), py = r1(r[0][1]);
  for (let i = 1; i < r.length; i++) {
    const x = r1(r[i][0]), y = r1(r[i][1]);
    const dx = r1(x - px), dy = r1(y - py);
    if (!dx && !dy) continue;
    out += `l${dx} ${dy}`.replace(/ -/g, '-');
    px = x; py = y;
  }
  return out + 'z';
}

// Vùng không có mã riêng trong dữ liệu: gộp vào nước chứa nó
const MERGE = { 'Somaliland': 'SO', 'N. Cyprus': 'CY' };
const shapes = {};
for (const f of geo.features) {
  const p = f.properties;
  let code = p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : MERGE[p.NAME];
  if (!code || code === 'AQ' || code === 'TF' || code === 'HM' || code === 'GS') continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  (shapes[code] ||= []).push(...polys.map((poly) => poly.map((ring) => ring.map(([lo, la]) => pt(lo, la)))));
}

const out = {};
for (const [code, polys] of Object.entries(shapes)) {
  const rings = polys.flat();
  const big = rings.reduce((a, r) => (area(r) > area(a) ? r : a));
  const bigA = area(big);
  let d = '';
  for (const r of rings) {
    const a = area(r);
    if (r !== big && a < 0.6) continue; // đảo quá nhỏ ở cỡ bản đồ này
    const s = simplify(r, 0.35);
    if (s.length >= 3) d += ringPath(s);
  }
  // tâm (để đặt chấm cho nước nhỏ): trọng tâm vùng lớn nhất
  let cx = 0, cy = 0, A = 0;
  for (let i = 0; i < big.length; i++) { const [x1, y1] = big[i], [x2, y2] = big[(i + 1) % big.length]; const k = x1 * y2 - x2 * y1; A += k; cx += (x1 + x2) * k; cy += (y1 + y2) * k; }
  const c = A ? [cx / (3 * A), cy / (3 * A)] : big[0];
  out[code] = { d, x: r1(c[0]), y: r1(c[1]), ...(bigA < 12 ? { s: 1 } : {}) }; // s: nước nhỏ, vẽ thêm chấm tròn
}
// Vùng lãnh thổ có trong danh sách nước của app nhưng không có hình riêng: chỉ vẽ chấm
const DOTS = { GF: [-53, 4], GP: [-61.55, 16.25], MQ: [-61.02, 14.64], RE: [55.5, -21.1], YT: [45.15, -12.8], BQ: [-68.25, 12.18], CC: [96.83, -12.17], CX: [105.62, -10.49], SJ: [16, 78], TK: [-171.8, -9.2], GI: [-5.35, 36.14], TF: [69.5, -49.3] };
for (const [code, [lo, la]] of Object.entries(DOTS)) if (!out[code]) { const [x, y] = pt(lo, la); out[code] = { d: '', x: r1(x), y: r1(y), s: 1 }; }

// Khung nhìn phóng to theo vùng: [x, y, rộng, cao] trên bản đồ
const VIEWS = { asia: [25, -12, 150, 58], sea: [91, -12, 142, 29] };
const views = {};
for (const [k, [lo1, la1, lo2, la2]] of Object.entries(VIEWS)) {
  const ps = [];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) ps.push(pt(lo1 + ((lo2 - lo1) * i) / 10, la1 + ((la2 - la1) * j) / 10));
  const xs = ps.map((q) => q[0]), ys = ps.map((q) => q[1]);
  const x = Math.min(...xs), y = Math.max(0, Math.min(...ys));
  views[k] = [r1(x), r1(y), r1(Math.max(...xs) - x), r1(Math.min(H, Math.max(...ys)) - y)];
}

const file = path.resolve(import.meta.dirname, '../public/worldmap.json');
fs.writeFileSync(file, JSON.stringify({ w: W, h: H, views, c: out }));
console.log(`${file}: ${Object.keys(out).length} vùng, ${(fs.statSync(file).size / 1024).toFixed(0)}KB, ${W}x${H}`);
