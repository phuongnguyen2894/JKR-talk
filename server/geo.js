// Dữ liệu địa lý MVP: chỉ Việt Nam. Ánh xạ tỉnh/thành -> 3 miền.
// (Câu hỏi mở: 3 miền hay 6 vùng - đổi ở đây, group sẽ tự được tạo theo bảng này.)
export const COUNTRY = { code: 'VN', name: 'Việt Nam' };

export const REGIONS = [
  { code: 'north', name: 'Miền Bắc', short: 'MB' },
  { code: 'central', name: 'Miền Trung', short: 'MT' },
  { code: 'south', name: 'Miền Nam', short: 'MN' },
];

// Tên tỉnh/thành theo ngôn ngữ người xem: tiếng Việt | Latinh không dấu (en, es, pt) | tiếng Thái | tiếng Trung.
// Vài nơi có tên quen riêng cho es/pt (VN_ES_PT). Tên nhóm chat lưu trong DB vẫn là tiếng Việt.
const VN_NAMES = `Hà Nội|Hanoi|ฮานอย|河内市
Hải Phòng|Hai Phong|ไฮฟอง|海防市
Quảng Ninh|Quang Ninh|กว๋างนิญ|广宁省
Hải Dương|Hai Duong|ไห่เซือง|海阳省
Hưng Yên|Hung Yen|หึงเอียน|兴安省
Thái Bình|Thai Binh|ท้ายบิ่ญ|太平省
Hà Nam|Ha Nam|ห่านาม|河南省
Nam Định|Nam Dinh|นามดิ่ญ|南定省
Ninh Bình|Ninh Binh|นิญบิ่ญ|宁平省
Vĩnh Phúc|Vinh Phuc|หวิญฟุก|永福省
Bắc Ninh|Bac Ninh|บั๊กนิญ|北宁省
Bắc Giang|Bac Giang|บั๊กซาง|北江省
Phú Thọ|Phu Tho|ฟู้เถาะ|富寿省
Thái Nguyên|Thai Nguyen|ท้ายเงวียน|太原省
Lạng Sơn|Lang Son|หลั่งเซิน|谅山省
Cao Bằng|Cao Bang|กาวบั่ง|高平省
Bắc Kạn|Bac Kan|บั๊กกั๋น|北件省
Tuyên Quang|Tuyen Quang|เตวียนกวาง|宣光省
Hà Giang|Ha Giang|ห่าซาง|河江省
Lào Cai|Lao Cai|หล่าวกาย|老街省
Yên Bái|Yen Bai|เอียนบ๊าย|安沛省
Điện Biên|Dien Bien|เดี่ยนเบียน|奠边省
Lai Châu|Lai Chau|ลายเจิว|莱州省
Sơn La|Son La|เซินลา|山罗省
Hòa Bình|Hoa Binh|หว่าบิ่ญ|和平省
Thanh Hóa|Thanh Hoa|แทญฮว้า|清化省
Nghệ An|Nghe An|เหงะอาน|乂安省
Hà Tĩnh|Ha Tinh|ห่าติ๋ญ|河静省
Quảng Bình|Quang Binh|กว๋างบิ่ญ|广平省
Quảng Trị|Quang Tri|กว๋างจิ|广治省
Thừa Thiên Huế|Thua Thien Hue|เถื่อเทียน-เว้|承天顺化省
Đà Nẵng|Da Nang|ดานัง|岘港市
Quảng Nam|Quang Nam|กว๋างนาม|广南省
Quảng Ngãi|Quang Ngai|กว๋างหงาย|广义省
Bình Định|Binh Dinh|บิ่ญดิ่ญ|平定省
Phú Yên|Phu Yen|ฟู้เอียน|富安省
Khánh Hòa|Khanh Hoa|คั้ญฮหว่า|庆和省
Ninh Thuận|Ninh Thuan|นิญถ่วน|宁顺省
Bình Thuận|Binh Thuan|บิ่ญถ่วน|平顺省
Kon Tum|Kon Tum|กอนตูม|昆嵩省
Gia Lai|Gia Lai|ซาลาย|嘉莱省
Đắk Lắk|Dak Lak|ดั๊กลั๊ก|多乐省
Đắk Nông|Dak Nong|ดั๊กนง|得农省
Lâm Đồng|Lam Dong|เลิมด่ง|林同省
TP. Hồ Chí Minh|Ho Chi Minh City|นครโฮจิมินห์|胡志明市
Bình Phước|Binh Phuoc|บิ่ญเฟื้อก|平福省
Tây Ninh|Tay Ninh|เต็ยนิญ|西宁省
Bình Dương|Binh Duong|บิ่ญเซือง|平阳省
Đồng Nai|Dong Nai|ด่งนาย|同奈省
Bà Rịa - Vũng Tàu|Ba Ria - Vung Tau|บ่าเสียะ-หวุงเต่า|巴地头顿省
Long An|Long An|ล็องอาน|隆安省
Tiền Giang|Tien Giang|เตี่ยนซาง|前江省
Bến Tre|Ben Tre|เบ๊นแจ|槟椥省
Trà Vinh|Tra Vinh|จ่าวิญ|茶荣省
Vĩnh Long|Vinh Long|หวิญล็อง|永隆省
Đồng Tháp|Dong Thap|ด่งท้าป|同塔省
An Giang|An Giang|อานซาง|安江省
Kiên Giang|Kien Giang|เกียนซาง|坚江省
Cần Thơ|Can Tho|เกิ่นเทอ|芹苴市
Hậu Giang|Hau Giang|เหิ่วซาง|后江省
Sóc Trăng|Soc Trang|ซ้อกจัง|朔庄省
Bạc Liêu|Bac Lieu|บักเลียว|薄辽省
Cà Mau|Ca Mau|ก่าเมา|金瓯省`.split(/\r?\n/).map((l) => l.split('|'));
const VN_ES_PT = { 'Hà Nội': ['Hanói', 'Hanói'], 'TP. Hồ Chí Minh': ['Ciudad Ho Chi Minh', 'Cidade de Ho Chi Minh'] };
const namesOf = (vi) => {
  const r = VN_NAMES.find((x) => x[0] === vi);
  if (!r) return { vi, en: vi, th: vi, zh: vi, es: vi, pt: vi };
  const [es, pt] = VN_ES_PT[vi] || [r[1], r[1]];
  return { vi, en: r[1], th: r[2], zh: r[3], es, pt };
};

const P = (region, names) => names.map((name) => ({ name, names: namesOf(name), region }));

export const PROVINCES = [
  ...P('north', ['Hà Nội', 'Hải Phòng', 'Quảng Ninh', 'Hải Dương', 'Hưng Yên', 'Thái Bình', 'Hà Nam', 'Nam Định', 'Ninh Bình', 'Vĩnh Phúc', 'Bắc Ninh', 'Bắc Giang', 'Phú Thọ', 'Thái Nguyên', 'Lạng Sơn', 'Cao Bằng', 'Bắc Kạn', 'Tuyên Quang', 'Hà Giang', 'Lào Cai', 'Yên Bái', 'Điện Biên', 'Lai Châu', 'Sơn La', 'Hòa Bình']),
  ...P('central', ['Thanh Hóa', 'Nghệ An', 'Hà Tĩnh', 'Quảng Bình', 'Quảng Trị', 'Thừa Thiên Huế', 'Đà Nẵng', 'Quảng Nam', 'Quảng Ngãi', 'Bình Định', 'Phú Yên', 'Khánh Hòa', 'Ninh Thuận', 'Bình Thuận', 'Kon Tum', 'Gia Lai', 'Đắk Lắk', 'Đắk Nông', 'Lâm Đồng']),
  ...P('south', ['TP. Hồ Chí Minh', 'Bình Phước', 'Tây Ninh', 'Bình Dương', 'Đồng Nai', 'Bà Rịa - Vũng Tàu', 'Long An', 'Tiền Giang', 'Bến Tre', 'Trà Vinh', 'Vĩnh Long', 'Đồng Tháp', 'An Giang', 'Kiên Giang', 'Cần Thơ', 'Hậu Giang', 'Sóc Trăng', 'Bạc Liêu', 'Cà Mau']),
].map((p, i) => ({ id: i + 1, ...p }));

export const provinceById = (id) => PROVINCES.find((p) => p.id === Number(id));
// tên tỉnh/thành Việt Nam theo ngôn ngữ (không có thì tiếng Việt)
export const provinceNameFor = (p, lang) => p?.names?.[lang] || p?.name || '';
export const regionByCode = (code) => REGIONS.find((r) => r.code === code);

// ---- Quốc gia trên thế giới (mở rộng đa quốc gia) -------------------------------
// Mọi nước đều ở mức quốc gia; tỉnh/thành chỉ có cho các nước Đông Nam Á (xem geo_sea.js), Việt Nam giữ 3 miền + 63 tỉnh/thành.
// Mọi nước đều mở cho mọi người chọn khi đăng ký và trong Cài đặt.
// Nhóm chat của từng nước CHỈ được tạo khi có người đầu tiên chọn nước đó. Tên nước 6 thứ tiếng lấy từ dữ liệu ICU của Node (Intl.DisplayNames).
const CODES = ('AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ '
  + 'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP '
  + 'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ '
  + 'OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ '
  + 'UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' ');
// Đông Nam Á: hiện đầu danh sách chọn (sau Việt Nam)
export const SEA_CODES = ['VN', 'TH', 'ID', 'MY', 'PH', 'SG', 'KH', 'LA', 'MM', 'BN', 'TL'];
// Tên nước chỉ có trong phạm vi các ngôn ngữ của web: vi, en, th, zh (giản thể), es, pt (Brazil)
const LANGS6 = ['vi', 'en', 'th', 'zh-Hans', 'es', 'pt-BR'];
const dn = Object.fromEntries(LANGS6.map((l) => [l, new Intl.DisplayNames([l], { type: 'region' })]));
const nameIn = (code, l) => { try { const n = dn[l].of(code); return n && n !== code ? n : null; } catch { return null; } };
export const COUNTRIES = CODES.map((code) => {
  const en = nameIn(code, 'en');
  if (!en) return null; // mã không có trong dữ liệu ICU
  const names = { vi: nameIn(code, 'vi') || en, en, th: nameIn(code, 'th') || en, zh: nameIn(code, 'zh-Hans') || en, es: nameIn(code, 'es') || en, pt: nameIn(code, 'pt-BR') || en };
  return { code, name: names.vi, names, sea: SEA_CODES.includes(code) };
}).filter(Boolean).sort((a, b) => (SEA_CODES.indexOf(a.code) + 1 || 999) - (SEA_CODES.indexOf(b.code) + 1 || 999) || a.names.en.localeCompare(b.names.en, 'en'));
export const countryByCode = (code) => COUNTRIES.find((c) => c.code === code);
export const isIntlCountry = (code) => !!countryByCode(code) && code !== COUNTRY.code;

// ---- Châu lục: mỗi nước thuộc một châu lục; người dùng tự vào nhóm châu lục của nước mình ----
const CONTINENT_CODES = {
  AS: 'AE AF AM AZ BD BH BN BT CC CN CX GE HK ID IL IN IO IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
  EU: 'AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK',
  AF: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
  NA: 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
  SA: 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
  OC: 'AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV VU WF WS',
};
export const CONTINENTS = {
  AS: { vi: 'Châu Á', en: 'Asia', th: 'เอเชีย', zh: '亚洲', es: 'Asia', pt: 'Ásia' },
  EU: { vi: 'Châu Âu', en: 'Europe', th: 'ยุโรป', zh: '欧洲', es: 'Europa', pt: 'Europa' },
  AF: { vi: 'Châu Phi', en: 'Africa', th: 'แอฟริกา', zh: '非洲', es: 'África', pt: 'África' },
  NA: { vi: 'Bắc Mỹ', en: 'North America', th: 'อเมริกาเหนือ', zh: '北美洲', es: 'América del Norte', pt: 'América do Norte' },
  SA: { vi: 'Nam Mỹ', en: 'South America', th: 'อเมริกาใต้', zh: '南美洲', es: 'América del Sur', pt: 'América do Sul' },
  OC: { vi: 'Châu Đại Dương', en: 'Oceania', th: 'โอเชียเนีย', zh: '大洋洲', es: 'Oceanía', pt: 'Oceania' },
};
const CONTINENT_OF = {};
for (const [k, list] of Object.entries(CONTINENT_CODES)) for (const c of list.split(' ')) CONTINENT_OF[c] = k;
export const continentOf = (countryCode) => CONTINENT_OF[countryCode] || null;
export const continentKey = (k) => `CONT:${k}`; // khoá nhóm trong bảng groups

// ---- Tag theo nước trong tin nhắn: @thailand, @china, @unitedstates (tên tiếng Anh, chữ thường, bỏ dấu và khoảng trắng) ----
const TAG_OVERRIDE = { HK: 'hongkong', MO: 'macau', PS: 'palestine', CD: 'drcongo', CG: 'congo' };
export const countryTag = (code) => { if (TAG_OVERRIDE[code]) return TAG_OVERRIDE[code]; const c = countryByCode(code); return c ? c.names.en.normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase() : null; };
const TAG_ALIASES = { usa: 'US', us: 'US', america: 'US', uk: 'GB', england: 'GB', korea: 'KR', uae: 'AE', vn: 'VN', hongkongsarchina: 'HK', macao: 'MO', macaosarchina: 'MO' };
export const COUNTRY_BY_TAG = new Map([...COUNTRIES.map((c) => [countryTag(c.code), c.code]), ...Object.entries(TAG_ALIASES)]);
// các nước được tag trong nội dung (theo thứ tự xuất hiện, không trùng)
export function countryTagsIn(body) {
  const out = [];
  for (const m of String(body || '').matchAll(/(?:^|\s)@([A-Za-z]{2,40})(?![\p{L}\p{N}_])/gu)) {
    const code = COUNTRY_BY_TAG.get(m[1].toLowerCase());
    if (code && !out.includes(code)) out.push(code);
  }
  return out;
}
