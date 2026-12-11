/**
 * Seed demo marketplace data: shops, products, customers, and orders.
 *
 * Runs the shops/products seeder first, then creates COD checkouts and
 * business orders across pending / confirmed / shipped / delivered / cancelled.
 *
 * Usage:
 *   node scripts/seed-demo-data.mjs
 *   node scripts/seed-demo-data.mjs --force
 *   MONGODB_URI=... node scripts/seed-demo-data.mjs
 *
 * Partner logins (from shop seeder): 0300SEED001 … 0300SEED010 / SeedShop123!
 * Seed customers: 0300BUY001 … (no login — checkout identity only)
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadEnvFile() {
  const envPath = resolve(__dirname, '../.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile();

const FORCE = process.argv.includes('--force');
const SKIP_SHOPS = process.argv.includes('--orders-only');
const uri = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/sabaikjaga';
const { ObjectId } = mongoose.Types;

const SLUG_PREFIX = 'seed-';
const IDEMPOTENCY_PREFIX = 'seed-order-';
const CUSTOMER_PHONE_PREFIX = '0300BUY';
const DEFAULT_COMMISSION = 5;

const CUSTOMERS = [
  {
    fullName: 'Ayesha Khan',
    phone: `${CUSTOMER_PHONE_PREFIX}001`,
    email: 'ayesha.seed@example.com',
    city: 'Lahore',
    area: 'Gulberg',
    line1: '12-A Main Boulevard',
  },
  {
    fullName: 'Bilal Ahmed',
    phone: `${CUSTOMER_PHONE_PREFIX}002`,
    email: 'bilal.seed@example.com',
    city: 'Karachi',
    area: 'Clifton',
    line1: '44 Sea View Road',
  },
  {
    fullName: 'Sana Malik',
    phone: `${CUSTOMER_PHONE_PREFIX}003`,
    email: 'sana.seed@example.com',
    city: 'Islamabad',
    area: 'F-7',
    line1: '8 Jinnah Super',
  },
  {
    fullName: 'Omar Raza',
    phone: `${CUSTOMER_PHONE_PREFIX}004`,
    city: 'Multan',
    area: 'Cantt',
    line1: '21 Abdali Road',
  },
  {
    fullName: 'Hira Siddiqui',
    phone: `${CUSTOMER_PHONE_PREFIX}005`,
    email: 'hira.seed@example.com',
    city: 'Rawalpindi',
    area: 'Saddar',
    line1: '3 Mall Road',
  },
];

/** Mix of statuses so partner portal + billing both have something to show. */
const ORDER_PLAN = [
  { status: 'pending', daysAgo: 0 },
  { status: 'pending', daysAgo: 1 },
  { status: 'confirmed', daysAgo: 2 },
  { status: 'confirmed', daysAgo: 3 },
  { status: 'shipped', daysAgo: 4 },
  { status: 'shipped', daysAgo: 5 },
  { status: 'delivered', daysAgo: 7 },
  { status: 'delivered', daysAgo: 10 },
  { status: 'delivered', daysAgo: 14 },
  { status: 'cancelled', daysAgo: 6 },
];

function daysAgo(n) {
  return new Date(Date.now() - n * 86_400_000);
}

function statusHistory(status, createdAt) {
  const history = [{ status: 'pending', at: createdAt }];
  if (status === 'pending') return history;

  const confirmedAt = new Date(createdAt.getTime() + 2 * 3_600_000);
  history.push({ status: 'confirmed', at: confirmedAt });
  if (status === 'confirmed') return history;

  if (status === 'cancelled') {
    history.push({ status: 'cancelled', at: new Date(confirmedAt.getTime() + 3_600_000) });
    return history;
  }

  const shippedAt = new Date(confirmedAt.getTime() + 24 * 3_600_000);
  history.push({ status: 'shipped', at: shippedAt });
  if (status === 'shipped') return history;

  const deliveredAt = new Date(shippedAt.getTime() + 48 * 3_600_000);
  history.push({ status: 'delivered', at: deliveredAt });
  return history;
}

function acceptedAtFor(status, history) {
  if (!['confirmed', 'shipped', 'delivered'].includes(status)) return null;
  return history.find((h) => h.status === 'confirmed')?.at ?? null;
}

function pickSizes(product, qtyWanted) {
  const variants = product.colorVariants ?? [];
  for (const color of variants) {
    for (const size of color.sizes ?? []) {
      if ((size.stock ?? 0) >= qtyWanted) {
        return { color, size, qty: qtyWanted };
      }
    }
  }
  // Fall back to first size even if stock is low (demo data only).
  const color = variants[0];
  const size = color?.sizes?.[0];
  if (!color || !size) return null;
  return { color, size, qty: Math.min(qtyWanted, Math.max(1, size.stock ?? 1)) };
}

function buildLine(product, qtyWanted) {
  const picked = pickSizes(product, qtyWanted);
  if (!picked) return null;
  const { color, size, qty } = picked;
  const unitPrice = Number(color.sellingPrice ?? color.price ?? 0);
  const listPrice = Number(color.price ?? unitPrice);
  const unitCost = Number(color.costPrice ?? Math.round(unitPrice * 0.55));
  const discountType = color.discountType ?? 'none';
  const discountValue = Number(color.discountValue ?? 0);
  return {
    productId: product._id,
    variantId: size._id,
    name: product.name,
    image: color.images?.[0],
    color: color.color ?? null,
    hex: color.hex ?? null,
    size: size.size,
    qty,
    unitPrice,
    listPrice,
    discount: {
      type: discountType,
      value: discountType === 'none' ? 0 : discountValue,
    },
    unitCost,
    lineTotal: unitPrice * qty,
    lineCost: unitCost * qty,
  };
}

function platformFee(subtotal, commissionPercent) {
  const pct = Math.max(0, Math.min(100, Number(commissionPercent) || 0));
  return Math.round((subtotal * pct) / 100);
}

// 1) Shops + products
if (!SKIP_SHOPS) {
  const shopScript = resolve(__dirname, 'seed-shopping-shops.mjs');
  const args = [shopScript, ...(FORCE ? ['--force'] : [])];
  console.log(`\n→ Seeding shops/products…`);
  const result = spawnSync(process.execPath, args, {
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    console.error('Shop seeder failed; aborting.');
    process.exit(result.status ?? 1);
  }
}

await mongoose.connect(uri);
const db = mongoose.connection.db;
console.log(`\n→ Seeding orders on ${db.databaseName}`);

const businesses = db.collection('businesses');
const products = db.collection('products');
const customers = db.collection('customers');
const payments = db.collection('payments');
const checkouts = db.collection('checkouts');
const businessOrders = db.collection('business_orders');

const seedShops = await businesses
  .find({ slug: { $regex: `^${SLUG_PREFIX}` }, status: 'approved' })
  .toArray();

if (!seedShops.length) {
  console.error('No seed shops found. Run without --orders-only, or seed shops first.');
  await mongoose.disconnect();
  process.exit(1);
}

// Ensure commission is set so fee/invoice UI has numbers.
await businesses.updateMany(
  {
    slug: { $regex: `^${SLUG_PREFIX}` },
    $or: [{ commissionPercent: null }, { commissionPercent: { $exists: false } }],
  },
  {
    $set: {
      commissionPercent: DEFAULT_COMMISSION,
      commissionSetAt: new Date(),
      updatedAt: new Date(),
    },
  },
);

if (FORCE) {
  const seedCheckouts = await checkouts
    .find({ idempotencyKey: { $regex: `^${IDEMPOTENCY_PREFIX}` } })
    .toArray();
  const checkoutIds = seedCheckouts.map((c) => c._id);
  const orderIds = seedCheckouts.flatMap((c) => c.businessOrderIds ?? []);
  const customerPhones = CUSTOMERS.map((c) => c.phone);

  if (checkoutIds.length || orderIds.length) {
    const delOrders = await businessOrders.deleteMany({
      $or: [
        { _id: { $in: orderIds } },
        { checkoutId: { $in: checkoutIds } },
      ],
    });
    const delPay = await payments.deleteMany({ checkoutId: { $in: checkoutIds } });
    const delCo = await checkouts.deleteMany({ _id: { $in: checkoutIds } });
    console.log(
      `--force cleared: ${delOrders.deletedCount} orders, ${delPay.deletedCount} payments, ${delCo.deletedCount} checkouts`,
    );
  }

  const delCust = await customers.deleteMany({ phone: { $in: customerPhones } });
  if (delCust.deletedCount) {
    console.log(`--force cleared: ${delCust.deletedCount} seed customers`);
  }
}

const existingSeedOrders = await checkouts.countDocuments({
  idempotencyKey: { $regex: `^${IDEMPOTENCY_PREFIX}` },
});
if (existingSeedOrders > 0 && !FORCE) {
  console.log(
    `Skip orders: ${existingSeedOrders} seed checkouts already exist (pass --force to recreate).`,
  );
  await mongoose.disconnect();
  process.exit(0);
}

const customerDocs = [];
for (const c of CUSTOMERS) {
  const address = {
    line1: c.line1,
    area: c.area,
    city: c.city,
    notes: 'Seed address — safe to delete',
  };
  const doc = {
    _id: new ObjectId(),
    fullName: c.fullName,
    phone: c.phone,
    ...(c.email ? { email: c.email } : {}),
    addresses: [address],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  await customers.insertOne(doc);
  customerDocs.push({ ...doc, _seedCity: c.city, _seedAddress: address });
}
console.log(`+ ${customerDocs.length} customers`);

const productsByBiz = new Map();
for (const shop of seedShops) {
  const list = await products
    .find({ businessId: shop._id, isDeleted: { $ne: true } })
    .limit(8)
    .toArray();
  productsByBiz.set(String(shop._id), list);
}

let createdOrders = 0;
let createdCheckouts = 0;

for (let i = 0; i < ORDER_PLAN.length; i += 1) {
  const plan = ORDER_PLAN[i];
  const shop = seedShops[i % seedShops.length];
  const shopProducts = productsByBiz.get(String(shop._id)) ?? [];
  if (!shopProducts.length) {
    console.warn(`Skip order ${i + 1}: no products for ${shop.slug}`);
    continue;
  }

  const customer = customerDocs[i % customerDocs.length];
  const createdAt = daysAgo(plan.daysAgo);
  const productA = shopProducts[i % shopProducts.length];
  const productB = shopProducts[(i + 1) % shopProducts.length];

  const lines = [buildLine(productA, 1 + (i % 2))];
  if (productB && String(productB._id) !== String(productA._id) && i % 3 !== 0) {
    lines.push(buildLine(productB, 1));
  }
  const validLines = lines.filter(Boolean);
  if (!validLines.length) {
    console.warn(`Skip order ${i + 1}: could not build line items`);
    continue;
  }

  const subtotal = validLines.reduce((s, l) => s + l.lineTotal, 0);
  const deliveryFee = Math.max(0, Number(shop.deliveryFee ?? 0));
  const total = subtotal + deliveryFee;
  const costTotal = validLines.reduce((s, l) => s + l.lineCost, 0);
  const commissionPercent =
    shop.commissionPercent == null ? DEFAULT_COMMISSION : Number(shop.commissionPercent);
  const fee = platformFee(subtotal, commissionPercent);
  const history = statusHistory(plan.status, createdAt);
  const acceptedAt = acceptedAtFor(plan.status, history);

  const checkoutId = new ObjectId();
  const paymentId = new ObjectId();
  const orderId = new ObjectId();
  const contact = {
    fullName: customer.fullName,
    phone: customer.phone,
    ...(customer.email ? { email: customer.email } : {}),
  };
  const shippingAddress = {
    ...customer._seedAddress,
    location: shop.location
      ? { lat: shop.location.lat, lng: shop.location.lng }
      : undefined,
  };

  await businessOrders.insertOne({
    _id: orderId,
    checkoutId,
    customerId: customer._id,
    businessId: shop._id,
    partnerId: shop.partnerId,
    businessSnapshot: {
      name: shop.name,
      slug: shop.slug,
      logoUrl: shop.logoUrl,
    },
    contact,
    shippingAddress,
    items: validLines,
    itemsCount: validLines.reduce((s, l) => s + l.qty, 0),
    subtotal,
    deliveryFee,
    total,
    costTotal,
    commissionPercent,
    platformFee: fee,
    acceptedAt,
    status: plan.status,
    statusHistory: history,
    createdAt,
    updatedAt: history[history.length - 1]?.at ?? createdAt,
  });

  await payments.insertOne({
    _id: paymentId,
    checkoutId,
    customerId: customer._id,
    method: 'cod',
    amount: total,
    status: plan.status === 'delivered' ? 'paid' : 'pending',
    createdAt,
    updatedAt: createdAt,
  });

  await checkouts.insertOne({
    _id: checkoutId,
    customerId: customer._id,
    paymentId,
    businessOrderIds: [orderId],
    contact,
    shippingAddress,
    itemsCount: validLines.reduce((s, l) => s + l.qty, 0),
    subtotal,
    deliveryTotal: deliveryFee,
    total,
    status: plan.status === 'cancelled' ? 'cancelled' : 'placed',
    idempotencyKey: `${IDEMPOTENCY_PREFIX}${String(i + 1).padStart(3, '0')}`,
    createdAt,
    updatedAt: createdAt,
  });

  createdOrders += 1;
  createdCheckouts += 1;
  console.log(
    `+ order ${shop.slug} → ${plan.status} (customer ${customer.phone}, Rs ${total})`,
  );
}

console.log(
  `\nDone. shops=${seedShops.length} checkouts=${createdCheckouts} orders=${createdOrders}`,
);
console.log('Partner login example: 0300SEED001 / SeedShop123!');
console.log('Then open partner orders or /shopping on the storefront.');

await mongoose.disconnect();
