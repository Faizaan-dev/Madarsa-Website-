import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');

const STATIC_FILES = [
  'index.html',
  'about.html',
  'courses.html',
  'course-details.html',
  'teachers.html',
  'gallery.html',
  'events.html',
  'fees.html',
  'donation.html',
  'admission.html',
  'contact.html',
  'verify.html',
  'privacy.html',
  'terms.html',
  'robots.txt',
  'sitemap.xml',
];

const STATIC_DIRS = ['assets', 'css', 'js', 'login', 'dashboard'];

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

let copiedCount = 0;

for (const file of STATIC_FILES) {
  const src = path.join(ROOT, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(DIST, file));
    copiedCount += 1;
  }
}

function copyDir(relDir) {
  const srcDir = path.join(ROOT, relDir);
  const dstDir = path.join(DIST, relDir);
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const s = path.join(srcDir, entry.name);
    const d = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDir(path.join(relDir, entry.name));
    } else {
      fs.copyFileSync(s, d);
      copiedCount += 1;
    }
  }
}

for (const dir of STATIC_DIRS) {
  copyDir(dir);
}

console.log(`Production static build complete: ${copiedCount} files assembled in dist/.`);
