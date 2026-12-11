/**
 * Backfill `category` and `optionScheme` on products saved before
 * category-aware options existed. NOT run automatically.
 *
 * Safe by design:
 *  - DRY RUN by default: prints what would change, writes nothing.
 *  - With --apply it only $sets fields that are missing/null. It never
 *    touches sizes, stock, prices, images or variant ids (carts/orders stay valid).
 *  - Products whose stored sizes do not fit their category (e.g. S/M/L on a
 *    tech product) are only REPORTED for the partner to fix in the form.
 *
 * Usage:
 *   node scripts/backfill-option-schemes.mjs            # dry run
 *   node scripts/backfill-option-schemes.mjs --apply    # write
 *   MONGODB_URI=... node scripts/backfill-option-schemes.mjs
 *
 * The app already infers the scheme at read time, so running this is optional.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(__dirname, '../.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const APPLY = process.argv.includes('--apply');
const uri = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/sabaikjaga';

// Keep in sync with src/products/option-schemes.ts
const NO_OPTION_VALUE = 'Standard';
const PRESETS = {
  letter: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'FREE SIZE'],
  shoe: ['39/5', '40/6', '41/7', '42/8', '43/9', '44/10', '45/11', '46/12'],
  'shoe-kids': ['26/8', '27/9', '28/10', '29/11', '30/12', '31/13', '33/1', '34/2', '35/3'],
  waist: ['28', '30', '32', '34', '36', '38', '40'],
  volume: ['30ML', '50ML', '100ML'],
  bangle: ['2.4', '2.6', '2.8', '2.10', 'ADJUSTABLE'],
};
const ALLOWED = {
  clothing: ['letter', 'waist', 'none', 'custom'],
  shoes: ['shoe', 'shoe-kids', 'none', 'custom'],
  jewelry: ['none', 'ring', 'bangle', 'custom'],
  accessories: ['none', 'ring', 'bangle', 'custom'],
  perfumes: ['none', 'volume', 'custom'],
  handbags: ['none', 'custom'],
  gifts: ['none', 'custom'],
  furniture: ['none', 'custom'],
  audio: ['none', 'custom'],
};

function infer(values) {
  if (!values.length) return 'letter';
  if (values.every((v) => v === NO_OPTION_VALUE)) return 'none';
  for (const [id, preset] of Object.entries(PRESETS)) {
    if (values.every((v) => preset.includes(String(v).toUpperCase()))) return id;
  }
  return 'custom';
}

await mongoose.connect(uri);
const db = mongoose.connection.db;
const categories = new Map(
  (await db.collection('categories').find({}).toArray()).map((c) => [String(c._id), c.slug]),
);
const businesses = new Map(
  (await db.collection('businesses').find({}, { projection: { categoryId: 1, name: 1 } }).toArray()).map(
    (b) => [String(b._id), b],
  ),
);

const cursor = db.collection('products').find(
  { isDeleted: { $ne: true }, $or: [{ optionScheme: { $in: [null] } }, { category: { $in: [null] } }] },
  { projection: { name: 1, businessId: 1, category: 1, optionScheme: 1, colorVariants: 1 } },
);

let planned = 0;
const mismatched = [];
for await (const p of cursor) {
  const business = businesses.get(String(p.businessId));
  const category = p.category ?? (business ? categories.get(String(business.categoryId)) ?? null : null);
  const values = (p.colorVariants ?? []).flatMap((v) => (v.sizes ?? []).map((s) => s.size));
  const scheme = p.optionScheme ?? infer(values);
  const set = {};
  if (!p.category && category) set.category = category;
  if (!p.optionScheme) set.optionScheme = scheme;
  if (category && ALLOWED[category] && !ALLOWED[category].includes(scheme)) {
    mismatched.push(`${p._id}  ${p.name}  [${category}] uses ${scheme}: ${[...new Set(values)].join(', ')}`);
  }
  if (!Object.keys(set).length) continue;
  planned += 1;
  console.log(`${APPLY ? 'SET ' : 'WOULD SET'} ${p._id} ${p.name} → ${JSON.stringify(set)}`);
  if (APPLY) await db.collection('products').updateOne({ _id: p._id }, { $set: set });
}

console.log(`\n${APPLY ? 'Updated' : 'Would update'} ${planned} product(s).`);
if (mismatched.length) {
  console.log(
    `\n${mismatched.length} product(s) keep sizes that don't fit their category (left unchanged; partner can switch to "No size" in the edit form):`,
  );
  for (const line of mismatched) console.log(`  ${line}`);
}
await mongoose.disconnect();
