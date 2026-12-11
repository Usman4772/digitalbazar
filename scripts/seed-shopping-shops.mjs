/**
 * Seed ~10 approved shops with 6+ products each for marketplace / Start shopping testing.
 *
 * Idempotent: shops use slug prefix `seed-`. Re-run skips existing seed shops
 * unless you pass --force (deletes prior seed partners/businesses/products first).
 *
 * Usage:
 *   node scripts/seed-shopping-shops.mjs
 *   node scripts/seed-shopping-shops.mjs --force
 *   MONGODB_URI=... node scripts/seed-shopping-shops.mjs
 *
 * Partner login for seeded shops: phone 0300SEED001 … 0300SEED010, password SeedShop123!
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

/** Load key=value pairs from sij-nest.js/.env if present (no dotenv dependency). */
function loadEnvFile() {
  const envPath = resolve(dirname(fileURLToPath(import.meta.url)), '../.env');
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
const uri = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/sabaikjaga';
const { ObjectId } = mongoose.Types;

const PASSWORD = 'SeedShop123!';
const SLUG_PREFIX = 'seed-';
const PRODUCTS_PER_SHOP = 6;

const CATEGORIES = [
  { name: 'Clothing', slug: 'clothing' },
  { name: 'Shoes', slug: 'shoes' },
  { name: 'Handbags', slug: 'handbags' },
  { name: 'Accessories', slug: 'accessories' },
  { name: 'Perfumes', slug: 'perfumes' },
  { name: 'Gifts', slug: 'gifts' },
  { name: 'Jewelry', slug: 'jewelry' },
  { name: 'Furniture & home', slug: 'furniture' },
  { name: 'Tech & audio', slug: 'audio' },
];

const SHOPS = [
  {
    name: 'Lahore Loom Co',
    slug: 'seed-lahore-loom',
    city: 'Lahore',
    category: 'clothing',
    lat: 31.5204,
    lng: 74.3587,
    products: [
      ['Soft knit sweater', 'Warm everyday layer', 3200, 'photo-1434389677669-e08b4cac3105'],
      ['Everyday cotton tee', 'Soft cotton basics', 1850, 'photo-1521572163474-6864f9cf17ab'],
      ['Relaxed denim jacket', 'Classic blue wash', 5900, 'photo-1543076447-215ad9ba6923'],
      ['Linen summer shirt', 'Breathable fit', 2750, 'photo-1489987707025-afc232f7ea0f'],
      ['Wide-leg trousers', 'Neutral tone', 4100, 'photo-1594633312681-425c7b97ccd1'],
      ['Cozy hoodie', 'Fleece lined', 3500, 'photo-1556821840-3a63f95609a7'],
    ],
  },
  {
    name: 'Karachi Kick Lab',
    slug: 'seed-karachi-kicks',
    city: 'Karachi',
    category: 'shoes',
    lat: 24.8607,
    lng: 67.0011,
    products: [
      ['Red track sneakers', 'Sizes 36–44', 5800, 'photo-1542291026-7eec264c27ff'],
      ['Everyday low-tops', 'Warm orange', 4900, 'photo-1549298916-b41d501d3772'],
      ['Street trainers', 'Neutral tones', 6500, 'photo-1600269452121-4f2416e55c28'],
      ['Classic casuals', 'Everyday fit', 4200, 'photo-1560343090-f0409e92791a'],
      ['Running trail shoe', 'Grip sole', 7200, 'photo-1460353581641-37baddab0fa2'],
      ['Slip-on canvas', 'Easy wear', 3100, 'photo-1525966222134-fcfa4f54ef37'],
    ],
  },
  {
    name: 'Islamabad Carry',
    slug: 'seed-islamabad-carry',
    city: 'Islamabad',
    category: 'handbags',
    lat: 33.6844,
    lng: 73.0479,
    products: [
      ['Structured handbag', 'Medium brown', 4600, 'photo-1548036328-c9fa89d128fa'],
      ['Daypack 18L', 'Everyday carry', 3200, 'photo-1553062407-98eeb64c6a62'],
      ['Leather carryall', 'Large soft look', 5900, 'photo-1584917865442-de89df76afd3'],
      ['City shoulder bag', 'Compact', 3800, 'photo-1559563458-527698bf5295'],
      ['Crossbody pouch', 'Hands-free', 2450, 'photo-1566150905458-1bf1fc113f0d'],
      ['Weekend tote', 'Canvas', 2900, 'photo-1590874103328-eac38a683ce7'],
    ],
  },
  {
    name: 'Multan Home Atelier',
    slug: 'seed-multan-home',
    city: 'Multan',
    category: 'furniture',
    lat: 30.1575,
    lng: 71.5249,
    products: [
      ['Lounge accent chair', 'Soft upholstery', 24500, 'photo-1567538096630-e0c55bd6374c'],
      ['Sculptural side chair', 'Natural finish', 18900, 'photo-1598300042247-d088f8ab3a91'],
      ['Warm light pendant', 'Ceiling mount', 6800, 'photo-1507473885765-e6ed057f782c'],
      ['Ceramic table piece', '24 cm', 2450, 'photo-1578749556568-bc2c40e68b61'],
      ['Oak side table', 'Compact', 12500, 'photo-1533090481720-856c6e3c1fdc'],
      ['Linen cushion set', 'Pair of 2', 3200, 'photo-1584100936595-c0654b55a2e2'],
    ],
  },
  {
    name: 'Faisalabad Fragrance',
    slug: 'seed-faisalabad-fragrance',
    city: 'Faisalabad',
    category: 'perfumes',
    lat: 31.4504,
    lng: 73.135,
    products: [
      ['Amber & wood', '50 ml', 4200, 'photo-1541643600914-78b084683601'],
      ['Soft petals', '50 ml floral', 3650, 'photo-1594035910387-fea47794261f'],
      ['Morning air', '75 ml fresh', 5100, 'photo-1615634260167-c8cdede054de'],
      ['After hours', '50 ml warm', 4800, 'photo-1587017539504-67cfbddac569'],
      ['Citrus lane', '30 ml', 2900, 'photo-1592945403244-b3fbafd7f539'],
      ['Velvet musk', '100 ml', 6200, 'photo-1547887538-8476ed3ddd5e'],
    ],
  },
  {
    name: 'Peshawar Audio Hub',
    slug: 'seed-peshawar-audio',
    city: 'Peshawar',
    category: 'audio',
    lat: 34.0151,
    lng: 71.5249,
    products: [
      ['Studio over-ear', 'Wireless yellow', 6900, 'photo-1505740420928-5e560c06d30e'],
      ['Everyday headphones', 'Deep black', 5400, 'photo-1583394838336-acd977736f90'],
      ['Compact earbuds', 'Case included', 4100, 'photo-1590658268037-6bf12165a8df'],
      ['Portable speaker', 'IPX splash', 7800, 'photo-1608043152269-423dbba4e7e1'],
      ['Desk mic kit', 'USB-C', 5600, 'photo-1590602847861-f357a9332bbc'],
      ['Travel earhooks', 'Light fit', 2200, 'photo-1484704849700-f032a568e944'],
    ],
  },
  {
    name: 'Rawalpindi Sparkle',
    slug: 'seed-rawalpindi-sparkle',
    city: 'Rawalpindi',
    category: 'jewelry',
    lat: 33.5651,
    lng: 73.0169,
    products: [
      ['Gold-tone hoop set', 'Pair', 2800, 'photo-1535632066927-ab7c9ab60908'],
      ['Layered necklace', 'Adjustable', 3500, 'photo-1599643478518-a784e5dc4c8f'],
      ['Stackable rings', 'Set of 3', 2100, 'photo-1605100804763-247f67b3557e'],
      ['Charm bracelet', 'Everyday', 2650, 'photo-1611591437281-460bfbe1220a'],
      ['Pearl studs', 'Classic', 1900, 'photo-1515562141207-7a88fb7ce338'],
      ['Statement cuff', 'Brass look', 4200, 'photo-1573408301185-9146fe634ad0'],
    ],
  },
  {
    name: 'Sialkot Gift Box',
    slug: 'seed-sialkot-gifts',
    city: 'Sialkot',
    category: 'gifts',
    lat: 32.4945,
    lng: 74.5229,
    products: [
      ['Curated gift box', 'Ready to wrap', 4500, 'photo-1549465220-1a8b9238cd48'],
      ['Keepsake journal', 'Lined pages', 1800, 'photo-1544947950-fa07a98d237f'],
      ['Candle trio', 'Warm scents', 3200, 'photo-1602607388654-da61bc67b3a5'],
      ['Mug & coaster set', 'Ceramic', 2100, 'photo-1514228742587-6b155407fccf'],
      ['Photo frame duo', 'Wood finish', 2400, 'photo-1513519245088-0e12902e35ca'],
      ['Surprise hamper', 'Assorted', 6800, 'photo-1513201099705-a9746e1e201f'],
    ],
  },
  {
    name: 'Hyderabad Accents',
    slug: 'seed-hyderabad-accents',
    city: 'Hyderabad',
    category: 'accessories',
    lat: 25.396,
    lng: 68.3578,
    products: [
      ['Leather belt', 'Adjustable', 2200, 'photo-1624222247344-550fb60583fd'],
      ['Wool scarf', 'Soft weave', 2800, 'photo-1520903920243-00d872a2d1c9'],
      ['Cap classic', 'Cotton', 1500, 'photo-1588850561407-ed78c282e89b'],
      ['Sunglasses', 'UV lens', 3100, 'photo-1511499767150-a48a237f0083'],
      ['Card holder', 'Slim', 1200, 'photo-1627123424574-724758594f63'],
      ['Watch strap pack', 'Two tones', 1900, 'photo-1523275335684-37898b6baf30'],
    ],
  },
  {
    name: 'Quetta Thread House',
    slug: 'seed-quetta-thread',
    city: 'Quetta',
    category: 'clothing',
    lat: 30.1798,
    lng: 66.975,
    products: [
      ['Embroidered kurta', 'Hand detail', 4800, 'photo-1594938298603-c8148c4dae35'],
      ['Wool shawl', 'Winter weight', 5600, 'photo-1434389677669-e08b4cac3105'],
      ['Cargo trousers', 'Utility', 3900, 'photo-1624378439575-d8705ad7ae80'],
      ['Baseball tee', 'Contrast sleeve', 2100, 'photo-1521572163474-6864f9cf17ab'],
      ['Rain shell', 'Light packable', 6400, 'photo-1543076447-215ad9ba6923'],
      ['Lounge set', 'Two piece', 5200, 'photo-1489987707025-afc232f7ea0f'],
      ['Beanie rib', 'Merino blend', 1400, 'photo-1576871337632-b9aef4c17daf'],
    ],
  },
];

const COLORS = [
  { color: 'Black', hex: '#1a1a1a' },
  { color: 'Sand', hex: '#c4a882' },
  { color: 'Navy', hex: '#1e3a5f' },
];

function unsplash(id) {
  return `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=80`;
}

function logoFor(name) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#2c2925"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#f5f0e8" font-family="Georgia,serif" font-size="88">${initials}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function stockStatus(total) {
  if (total <= 0) return 'sold_out';
  if (total <= 5) return 'low_stock';
  return 'in_stock';
}

function buildProduct({ partnerId, businessId, name, description, price, photoId, index }) {
  const hasDiscount = index % 4 === 0;
  const discountType = hasDiscount ? 'percent' : 'none';
  const discountValue = hasDiscount ? 10 : 0;
  const sellingPrice = hasDiscount
    ? Math.round(price - (price * discountValue) / 100)
    : price;
  const costPrice = Math.round(sellingPrice * 0.55);

  const colorVariants = COLORS.map((c, ci) => {
    const sizes = ['S', 'M', 'L'].map((size) => ({
      _id: new ObjectId(),
      size,
      stock: 4 + ((index + ci) % 5),
    }));
    return {
      _id: new ObjectId(),
      color: c.color,
      hex: c.hex,
      images: [unsplash(photoId)],
      price,
      discountType,
      discountValue,
      sellingPrice,
      costPrice,
      sizes,
    };
  });

  const totalStock = colorVariants.reduce(
    (sum, v) => sum + v.sizes.reduce((s, row) => s + row.stock, 0),
    0,
  );

  return {
    _id: new ObjectId(),
    businessId,
    partnerId,
    name,
    description,
    colorVariants,
    minPrice: sellingPrice,
    maxPrice: sellingPrice,
    totalStock,
    stockStatus: stockStatus(totalStock),
    hasDiscount,
    isDeleted: false,
    clickCount: Math.floor(Math.random() * 12),
    createdAt: new Date(Date.now() - index * 86_400_000),
    updatedAt: new Date(),
  };
}

await mongoose.connect(uri);
const db = mongoose.connection.db;
console.log(`Connected to ${db.databaseName}`);

const partners = db.collection('partners');
const businesses = db.collection('businesses');
const products = db.collection('products');
const categories = db.collection('categories');

// Ensure categories
const categoryBySlug = new Map();
for (const cat of CATEGORIES) {
  const existing = await categories.findOne({ slug: cat.slug });
  if (existing) {
    categoryBySlug.set(cat.slug, existing._id);
  } else {
    const doc = { ...cat, createdAt: new Date(), updatedAt: new Date() };
    const { insertedId } = await categories.insertOne(doc);
    categoryBySlug.set(cat.slug, insertedId);
    console.log(`Created category ${cat.slug}`);
  }
}

if (FORCE) {
  const seedBiz = await businesses.find({ slug: { $regex: `^${SLUG_PREFIX}` } }).toArray();
  const bizIds = seedBiz.map((b) => b._id);
  const partnerIds = [...new Set(seedBiz.map((b) => String(b.partnerId)))].map(
    (id) => new ObjectId(id),
  );
  if (bizIds.length) {
    const delP = await products.deleteMany({ businessId: { $in: bizIds } });
    const delB = await businesses.deleteMany({ _id: { $in: bizIds } });
    const delPartners = await partners.deleteMany({ _id: { $in: partnerIds } });
    console.log(
      `--force cleared: ${delP.deletedCount} products, ${delB.deletedCount} shops, ${delPartners.deletedCount} partners`,
    );
  }
}

const passwordHash = await bcrypt.hash(PASSWORD, 10);
let createdShops = 0;
let createdProducts = 0;
let skipped = 0;

for (let i = 0; i < SHOPS.length; i += 1) {
  const shop = SHOPS[i];
  const existing = await businesses.findOne({ slug: shop.slug });
  if (existing) {
    skipped += 1;
    console.log(`Skip existing ${shop.slug}`);
    continue;
  }

  const phone = `0300SEED${String(i + 1).padStart(3, '0')}`;
  let partner = await partners.findOne({ phone });
  if (!partner) {
    const partnerDoc = {
      _id: new ObjectId(),
      name: `${shop.name} Owner`,
      phone,
      passwordHash,
      role: 'partner',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await partners.insertOne(partnerDoc);
    partner = partnerDoc;
  }

  const categoryId = categoryBySlug.get(shop.category);
  if (!categoryId) throw new Error(`Missing category ${shop.category}`);

  const businessId = new ObjectId();
  await businesses.insertOne({
    _id: businessId,
    partnerId: partner._id,
    name: shop.name,
    slug: shop.slug,
    categoryId,
    city: shop.city,
    logoUrl: logoFor(shop.name),
    description: `${shop.name} — seeded marketplace shop in ${shop.city} for Start shopping tests.`,
    status: 'approved',
    address: `${10 + i} Seed Street`,
    location: { lat: shop.lat, lng: shop.lng },
    deliveryFee: i % 2 === 0 ? 150 : 0,
    deliveryAreas: [shop.city],
    estimatedDelivery: '2–4 days',
    whatsappPhone: phone,
    commissionPercent: 5,
    commissionSetAt: new Date(),
    secondaryCategoryIds: [],
    socialLinks: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  createdShops += 1;

  const list = shop.products.slice(0, Math.max(PRODUCTS_PER_SHOP, shop.products.length));
  const docs = list.map(([name, description, price, photoId], index) =>
    buildProduct({
      partnerId: partner._id,
      businessId,
      name,
      description,
      price,
      photoId,
      index,
    }),
  );
  await products.insertMany(docs);
  createdProducts += docs.length;
  console.log(`+ ${shop.slug}: ${docs.length} products (login ${phone} / ${PASSWORD})`);
}

console.log(
  `\nDone. shops=${createdShops} products=${createdProducts} skipped=${skipped}`,
);
console.log('Open http://localhost:3000/shopping to test Start shopping.');

await mongoose.disconnect();
