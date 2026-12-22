import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const TARGET_DIRS = ['api', 'lib', 'js', 'scripts', 'tests'];
let checked = 0;
let errors = 0;

function walk(dir) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  const entries = fs.readdirSync(abs, { withFileTypes: true });
  let files = [];
  for (const e of entries) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) {
      files = files.concat(walk(rel));
    } else if (e.name.endsWith('.js') || e.name.endsWith('.mjs')) {
      files.push(rel);
    }
  }
  return files;
}

for (const d of TARGET_DIRS) {
  for (const file of walk(d)) {
    try {
      execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: 'pipe' });
      checked += 1;
    } catch (err) {
      errors += 1;
      console.error(`Syntax error in ${file}:`, err.stderr?.toString() || err.message);
    }
  }
}

for (const jsonFile of ['package.json', 'vercel.json']) {
  try {
    JSON.parse(fs.readFileSync(path.join(ROOT, jsonFile), 'utf8'));
    checked += 1;
  } catch (err) {
    errors += 1;
    console.error(`Invalid JSON in ${jsonFile}:`, err.message);
  }
}

// Check frontend js/ never references server-only secrets
for (const file of walk('js')) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  if (text.includes('SERVICE_ROLE') || text.includes('SUPABASE_SECRET_KEY') || text.includes('RAZORPAY_KEY_SECRET')) {
    errors += 1;
    console.error(`Security violation: server secret referenced in frontend file ${file}`);
  }
}

if (errors > 0) {
  console.error(`Lint failed with ${errors} error(s).`);
  process.exit(1);
}
console.log(`Lint passed: ${checked} files verified cleanly.`);
