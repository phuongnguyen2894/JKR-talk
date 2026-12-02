// Build giao diện cho bản chạy thật: gộp và nén toàn bộ JS (app.js và mọi module nó import) thành một file,
// nén styles.css và lock.js; tên file có mã băm nội dung (assets/app-XXXX.js) nên trình duyệt lưu cache lâu dài,
// mỗi lần deploy đổi tên file là tải bản mới. Kết quả ở dist/ (máy chủ dùng dist/ nếu có, không thì dùng public/).
// Chạy: node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'public');
const OUT = path.join(ROOT, 'dist');
const ASSETS = path.join(OUT, 'assets');

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true }); // giữ mọi file khác (sw.js, ảnh, css tải sau, link cũ /app.js…)
fs.mkdirSync(ASSETS, { recursive: true });

const common = { bundle: true, minify: true, target: ['es2022', 'safari15'], legalComments: 'none', logLevel: 'warning', write: false };
const hashed = (name, ext, text) => {
  const h = crypto.createHash('sha256').update(text).digest('base64url').slice(0, 10);
  const file = `${name}-${h}.${ext}`;
  fs.writeFileSync(path.join(ASSETS, file), text);
  return `/assets/${file}`;
};

const js = await esbuild.build({ ...common, entryPoints: [path.join(SRC, 'app.js')], format: 'esm' });
const css = await esbuild.build({ ...common, entryPoints: [path.join(SRC, 'styles.css')], loader: { '.css': 'css' }, external: ['*.png', '*.svg', '*.woff2'] });
const lock = await esbuild.build({ ...common, entryPoints: [path.join(SRC, 'lock.js')], format: 'iife' });
const appUrl = hashed('app', 'js', js.outputFiles[0].text);
const cssUrl = hashed('styles', 'css', css.outputFiles[0].text);
const lockUrl = hashed('lock', 'js', lock.outputFiles[0].text);

let html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const swap = (from, to) => {
  if (!html.includes(from)) throw new Error(`index.html không có ${from}`);
  html = html.replace(from, to);
};
swap('href="/styles.css"', `href="${cssUrl}"`);
swap('src="/lock.js"', `src="${lockUrl}"`);
swap('<script type="module" src="/app.js"></script>', `<script type="module" src="${appUrl}"></script>`);
fs.writeFileSync(path.join(OUT, 'index.html'), html);

const kb = (u) => (fs.statSync(path.join(OUT, u)).size / 1024).toFixed(0) + 'KB';
console.log(`build xong: ${appUrl} ${kb(appUrl)}, ${cssUrl} ${kb(cssUrl)}, ${lockUrl} ${kb(lockUrl)}`);
