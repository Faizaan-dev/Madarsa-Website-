import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { getConfig } from '../lib/config.mjs';
import { getDbAdapter } from '../lib/db/index.mjs';
import { generateSecureTempPassword } from '../lib/security.mjs';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      args[k] = v;
    }
  }
  return args;
}

async function main() {
  const cfg = getConfig();
  const db = getDbAdapter();
  const args = parseArgs(process.argv.slice(2));

  let email = args.email;
  let fullName = args.name;
  let password = args.password;

  if (!email || !fullName) {
    const rl = readline.createInterface({ input, output });
    try {
      fullName = fullName || (await rl.question('Administrator Full Name (e.g. Seema Bi): ')).trim();
      email = email || (await rl.question('Administrator Email: ')).trim();
      const enteredPass = await rl.question('Password (leave blank to auto-generate a strong password): ');
      password = enteredPass.trim() || generateSecureTempPassword(14);
    } finally {
      rl.close();
    }
  } else if (!password) {
    password = generateSecureTempPassword(14);
  }

  if (!email || !email.includes('@')) {
    console.error('A valid administrator email is required.');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exit(1);
  }

  const existing = await db.findOne('profiles', { email: email.toLowerCase() });
  if (existing) {
    console.error(`An account with email "${email}" already exists.`);
    process.exit(1);
  }

  const created = await db.authCreateUser({
    email,
    password,
    fullName: fullName || 'Academy Administrator',
    phone: cfg.academyPhone,
    whatsapp: cfg.academyWhatsapp,
    role: 'super_admin',
    mustChangePassword: Boolean(args['force-change']),
  });

  console.log('\nInitial Super Admin created successfully:');
  console.log(`  Driver:   ${db.driver}`);
  console.log(`  User ID:  ${created.userId}`);
  console.log(`  Email:    ${created.email}`);
  console.log(`  Role:     ${created.role}`);
  if (!args.password) {
    console.log(`  Password: ${password}`);
  }
  console.log('\nKeep this password secure and never commit it to Git.');
}

main().catch((err) => {
  console.error('Failed to create initial Super Admin:', err.message);
  process.exit(1);
});
