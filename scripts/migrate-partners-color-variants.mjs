/**
 * One-off, idempotent migration:
 *  1. users -> partners (role business_owner|customer -> partner)
 *  2. businesses.ownerId -> partnerId, deliveryFee default 0
 *  3. products.ownerId -> partnerId, sizes[] -> colorVariants[] (single default
 *     variant, color null) and derived minPrice/maxPrice/totalStock
 *
 * Writes an EJSON backup of users/partners, businesses and products to
 * ../db-backups/<timestamp>/ BEFORE changing anything.
 *
 * Usage: node scripts/migrate-partners-color-variants.mjs [--dry-run]
 * Uses MONGODB_URI from the environment, else mongodb://127.0.0.1:27017/sabaikjaga
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const { ObjectId, BSON } = mongoose.mongo;
const DRY = process.argv.includes('--dry-run');
const uri = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/sabaikjaga';
const here = dirname(fileURLToPath(import.meta.url));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = resolve(here, '../../db-backups', stamp);

function computeSellingPrice(price, type, value) {
  if (type === 'percent') return Math.max(0, Math.round(price - (price * value) / 100));
  if (type === 'flat') return Math.max(0, Math.round(price - value));
  return Math.round(price);
}

await mongoose.connect(uri);
const db = mongoose.connection.db;
const report = { dryRun: DRY, backupDir, db: db.databaseName };

const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);

// ---- backup ---------------------------------------------------------------
mkdirSync(backupDir, { recursive: true });
for (const name of ['users', 'partners', 'businesses', 'products']) {
  if (!names.includes(name)) continue;
  const docs = await db.collection(name).find({}).toArray();
  writeFileSync(
    join(backupDir, `${name}.json`),
    BSON.EJSON.stringify(docs, null, 2, { relaxed: false }),
  );
  report[`backup_${name}`] = docs.length;
}

// ---- 1. users -> partners -------------------------------------------------
// A running dev server may have auto-created an EMPTY partners collection
// (index build) before the migration ran. Only an empty one is dropped.
if (names.includes('users') && names.includes('partners')) {
  const count = await db.collection('partners').countDocuments();
  if (count === 0) {
    if (!DRY) await db.dropCollection('partners');
    names.splice(names.indexOf('partners'), 1);
    report.droppedEmptyAutoCreatedPartners = true;
  }
}
if (names.includes('users') && !names.includes('partners')) {
  if (!DRY) await db.renameCollection('users', 'partners');
  report.renamedUsersToPartners = true;
} else if (names.includes('users') && names.includes('partners')) {
  throw new Error('Both users and partners exist — resolve manually before migrating');
}
if (!DRY) {
  const roles = await db
    .collection('partners')
    .updateMany({ role: { $ne: 'partner' } }, { $set: { role: 'partner' } });
  report.partnerRolesUpdated = roles.modifiedCount;
}

// ---- 2. businesses --------------------------------------------------------
const businesses = db.collection('businesses');
if (!DRY) {
  const r1 = await businesses.updateMany(
    { ownerId: { $exists: true } },
    { $rename: { ownerId: 'partnerId' } },
  );
  const r2 = await businesses.updateMany(
    { deliveryFee: { $exists: false } },
    { $set: { deliveryFee: 0 } },
  );
  report.businessesRenamedOwnerId = r1.modifiedCount;
  report.businessesDeliveryFeeSet = r2.modifiedCount;
  for (const idx of await businesses.indexes()) {
    if (idx.key?.ownerId) await businesses.dropIndex(idx.name);
  }
}

// ---- 3. products ----------------------------------------------------------
const products = db.collection('products');
let converted = 0;
let renamed = 0;
const toConvert = await products.find({ colorVariants: { $exists: false } }).toArray();
for (const p of toConvert) {
  const discountType = p.discountType ?? 'none';
  const discountValue = discountType === 'none' ? 0 : Number(p.discountValue ?? 0);
  const price = Math.round(Number(p.price ?? 0));
  const sellingPrice = Number.isFinite(p.sellingPrice)
    ? p.sellingPrice
    : computeSellingPrice(price, discountType, discountValue);
  const sizes = (p.sizes ?? []).map((row) => ({
    _id: new ObjectId(),
    size: row.size,
    stock: Math.max(0, Math.floor(Number(row.quantity ?? 0))),
  }));
  const variant = {
    _id: new ObjectId(),
    color: null,
    hex: null,
    images: p.images ?? [],
    price,
    discountType,
    discountValue,
    sellingPrice,
    costPrice: Math.round(Number(p.costPrice ?? 0)),
    sizes,
  };
  const totalStock = sizes.reduce((s, r) => s + r.stock, 0);
  if (!DRY) {
    await products.updateOne(
      { _id: p._id, colorVariants: { $exists: false } },
      {
        $set: {
          colorVariants: [variant],
          minPrice: sellingPrice,
          maxPrice: sellingPrice,
          totalStock,
        },
        $unset: {
          price: '',
          costPrice: '',
          discountType: '',
          discountValue: '',
          sellingPrice: '',
          sizes: '',
          images: '',
        },
      },
    );
  }
  converted += 1;
}
if (!DRY) {
  const r = await products.updateMany(
    { ownerId: { $exists: true } },
    { $rename: { ownerId: 'partnerId' } },
  );
  renamed = r.modifiedCount;
  for (const idx of await products.indexes()) {
    if (idx.key?.ownerId) await products.dropIndex(idx.name);
  }
}
report.productsConverted = converted;
report.productsRenamedOwnerId = renamed;

report.after = {
  partners: await db.collection(DRY ? 'users' : 'partners').countDocuments(),
  businesses: await businesses.countDocuments(),
  businessesWithPartnerId: await businesses.countDocuments({ partnerId: { $exists: true } }),
  products: await products.countDocuments(),
  productsWithColorVariants: await products.countDocuments({ colorVariants: { $exists: true } }),
  productsWithLegacySizes: await products.countDocuments({ sizes: { $exists: true } }),
};
console.log(JSON.stringify(report, null, 2));
await mongoose.disconnect();
