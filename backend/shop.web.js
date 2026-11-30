// ============================================================
// backend/shop.web.js — GIỎ HÀNG & ĐẶT HÀNG CHUNG CỦA VELOURA
// - addLipToCart: bỏ son tự phối (đã lưu thiết kế) vào giỏ hàng Wix
// - getCheckoutSummary: đọc giỏ Wix, kiểm tra, tính tiền
// - placeShopOrder: tạo đơn (ShopOrders + ShopOrderItems), trừ tồn kho, xóa giỏ
// - getMyShopOrders: đơn hàng của chính người đang đăng nhập
// Gói Free không dùng được Checkout của Wix, nên phần đặt hàng tự làm (COD).
// ============================================================
import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';
import { currentMember } from 'wix-members-backend';
import { currentCart } from 'wix-ecom-backend';
import { inventoryItemsV3 } from '@wix/stores';
import { auth } from '@wix/essentials';
import { loadCatalog, buildRecipe } from 'public/lipMix.js';

const STORES_APP_ID = '215238eb-22a5-4c36-9e7b-e7c08025e04e';
const LIP_PRODUCT_ID = '884b99b2-90a9-45c9-9fb0-a1c00084e758';   // "Son My Lip Lab – màu tự phối"
const LIP_VARIANT_ID = 'de7f2df4-73ff-45e2-b596-23fb66c0fbe1';
const LIP_TEXT_KEY = 'Thông tin son tự phối';                     // ô thông tin của sản phẩm son
const FREESHIP_FROM = 199000;
const SHIPPING_FEE = 30000;
const AUTH = { suppressAuth: true };

// ---------- Tiện ích ----------
async function requireMember() {
  const member = await currentMember.getMember();
  if (!member) throw new Error('NOT_LOGGED_IN');
  return member;
}
function clean(v, max) { return String(v || '').trim().slice(0, max); }
function shippingOf(subtotal) { return subtotal === 0 || subtotal >= FREESHIP_FROM ? 0 : SHIPPING_FEE; }
function makeOrderCode() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return 'VL' + p(d.getDate()) + p(d.getMonth() + 1) + p(d.getHours()) + p(d.getMinutes()) + p(Math.floor(Math.random() * 100));
}
// "wix:image://v1/abc~mv2.webp/name.webp#..." -> "https://static.wixstatic.com/media/abc~mv2.webp"
function imageUrl(wixImage) {
  const m = /^wix:image:\/\/v1\/([^/]+)/.exec(String(wixImage || ''));
  return m ? 'https://static.wixstatic.com/media/' + m[1] : '';
}
function lineText(line) {
  const opts = (line.catalogReference && line.catalogReference.options) || {};
  return (opts.customTextFields && opts.customTextFields[LIP_TEXT_KEY]) || '';
}
// Mô tả biến thể từ descriptionLines, ví dụ "Size: 200ml"
function variantLabel(line) {
  return (line.descriptionLines || [])
    .filter((d) => d.name && d.name.original !== LIP_TEXT_KEY)
    .map((d) => d.name.original + ': ' + ((d.plainText && d.plainText.original) || (d.colorInfo && d.colorInfo.original) || ''))
    .join(' · ');
}

// ---------- 1. Bỏ son tự phối vào giỏ ----------
export const addLipToCart = webMethod(Permissions.SiteMember, async (designId, quantity) => {
  const member = await requireMember();
  const design = await wixData.get('LipDesigns', String(designId), AUTH);
  if (!design || design._owner !== member._id) return { ok: false, message: 'Không tìm thấy thiết kế.' };

  const { palette, finishes } = await loadCatalog();
  let mixes = [];
  try { mixes = JSON.parse(design.mixRecipe || '[]'); } catch (e) { mixes = []; }
  const recipe = buildRecipe(palette, finishes, { baseId: design.baseColor, mixes, intensity: design.intensity, finish: design.finish });
  if (recipe.error) return { ok: false, message: recipe.error };

  const qty = Math.min(Math.max(parseInt(quantity, 10) || 1, 1), 5);
  // Thông tin hiện trong giỏ; "LD:<id>" để trang Đặt hàng kiểm tra lại thiết kế
  const info = `${design.title} | ${recipe.hex} | ${recipe.text} | LD:${design._id}`.slice(0, 500);
  const customTextFields = {};
  customTextFields[LIP_TEXT_KEY] = info;

  await currentCart.addToCurrentCart({
    lineItems: [{
      catalogReference: {
        appId: STORES_APP_ID,
        catalogItemId: LIP_PRODUCT_ID,
        options: { variantId: LIP_VARIANT_ID, customTextFields }
      },
      quantity: qty
    }]
  });
  return { ok: true, message: `Đã thêm “${design.title}” vào giỏ hàng.` };
});

// ---------- 2. Đọc giỏ + kiểm tra (dùng chung cho xem trước và đặt hàng) ----------
async function buildSummary(memberId) {
  let cart = null;
  try { cart = await currentCart.getCurrentCart(); } catch (e) { cart = null; }
  const items = (cart && cart.lineItems) || [];
  if (!items.length) return { empty: true, lines: [], errors: [], subtotal: 0, shippingFee: 0, total: 0 };

  const catalog = await loadCatalog();
  const errors = [];
  const lines = [];

  for (const it of items) {
    const ref = it.catalogReference || {};
    const opts = ref.options || {};
    const qty = it.quantity || 1;
    const unit = Number((it.price && it.price.amount) || 0);
    const line = {
      lineId: it._id,
      productId: ref.catalogItemId,
      variantId: opts.variantId || '',
      name: (it.productName && it.productName.original) || '',
      variantName: variantLabel(it),
      imageUrl: imageUrl(it.image),
      quantity: qty,
      unitPrice: unit,
      lineTotal: unit * qty,
      isLipLab: ref.catalogItemId === LIP_PRODUCT_ID,
      error: ''
    };

    if (line.isLipLab) {
      // Kiểm tra lại thiết kế từ CMS, KHÔNG tin chữ trong giỏ
      const m = /LD:([\w-]+)/.exec(lineText(it));
      const design = m ? await wixData.get('LipDesigns', m[1], AUTH) : null;
      if (!design || (memberId && design._owner !== memberId)) {
        line.error = 'Son này chưa có thiết kế hợp lệ. Hãy xóa khỏi giỏ và thiết kế lại tại My Lip Lab.';
      } else {
        let mixes = [];
        try { mixes = JSON.parse(design.mixRecipe || '[]'); } catch (e) { mixes = []; }
        const r = buildRecipe(catalog.palette, catalog.finishes, { baseId: design.baseColor, mixes, intensity: design.intensity, finish: design.finish });
        if (r.error) line.error = 'Công thức son không còn hợp lệ: ' + r.error;
        else Object.assign(line, { designId: design._id, lipName: design.title, resultHex: r.hex, recipeText: r.text, name: 'Son My Lip Lab – ' + design.title, variantName: r.hex + ' · ' + r.finishTitle });
      }
    } else if (it.availability && it.availability.status === 'NOT_AVAILABLE') {
      line.error = 'Sản phẩm đã hết hàng.';
    }

    // Kiểm tra tồn kho (chỉ với sản phẩm có theo dõi số lượng)
    if (!line.error && !line.isLipLab && line.variantId) {
      const inv = await wixData.query('StoreCatalog/Inventory').eq('variantId', line.variantId).limit(1).find();
      const rec = inv.items[0];
      if (rec) {
        line.inventoryItemId = rec._id;
        line.trackQuantity = !!rec.trackQuantity;
        if (rec.trackQuantity && (rec.quantity || 0) < qty) line.error = `Chỉ còn ${rec.quantity || 0} sản phẩm trong kho.`;
        if (!rec.trackQuantity && rec.inStock === false) line.error = 'Sản phẩm đã hết hàng.';
      }
    }
    if (line.error) errors.push(line.name + ': ' + line.error);
    lines.push(line);
  }

  const subtotal = lines.reduce((a, l) => a + l.lineTotal, 0);
  const shippingFee = shippingOf(subtotal);
  return { empty: false, lines, errors, subtotal, shippingFee, total: subtotal + shippingFee, freeshipFrom: FREESHIP_FROM };
}

export const getCheckoutSummary = webMethod(Permissions.Anyone, async () => {
  const member = await currentMember.getMember();
  return buildSummary(member ? member._id : null);
});

// ---------- 3. Đặt hàng ----------
export const placeShopOrder = webMethod(Permissions.SiteMember, async (form) => {
  const member = await requireMember();
  const f = form || {};
  const customerName = clean(f.customerName, 60);
  const phone = clean(f.phone, 15);
  const address = clean(f.address, 200);
  const note = clean(f.note, 200);
  if (!customerName) return { ok: false, message: 'Vui lòng nhập họ tên.' };
  if (!/^0\d{9}$/.test(phone)) return { ok: false, message: 'Số điện thoại gồm 10 chữ số và bắt đầu bằng 0.' };
  if (address.length < 8) return { ok: false, message: 'Vui lòng nhập địa chỉ nhận hàng đầy đủ.' };

  // Tính lại toàn bộ trên máy chủ ngay lúc đặt
  const s = await buildSummary(member._id);
  if (s.empty) return { ok: false, message: 'Giỏ hàng đang trống.' };
  if (s.errors.length) return { ok: false, message: s.errors[0] };

  const lipLines = s.lines.filter((l) => l.isLipLab);
  const order = await wixData.insert('ShopOrders', {
    title: makeOrderCode(),
    memberId: member._id,
    customerName, phone, address, note,
    itemCount: s.lines.reduce((a, l) => a + l.quantity, 0),
    subtotal: s.subtotal,
    shippingFee: s.shippingFee,
    total: s.total,
    hasLipLab: lipLines.length > 0,
    lipLabTotal: lipLines.reduce((a, l) => a + l.lineTotal, 0),
    paymentMethod: 'COD',
    status: 'Mới',
    adminNote: ''
  }, AUTH);

  await wixData.bulkInsert('ShopOrderItems', s.lines.map((l) => ({
    title: l.name,
    order: order._id,
    orderCode: order.title,
    memberId: member._id,
    productId: l.productId,
    variantId: l.variantId,
    variantName: l.variantName,
    imageUrl: l.imageUrl,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    lineTotal: l.lineTotal,
    isLipLab: l.isLipLab,
    designId: l.designId || '',
    lipName: l.lipName || '',
    resultHex: l.resultHex || '',
    recipeText: l.recipeText || ''
  })), AUTH);

  // Trừ tồn kho ngay khi đặt (chỉ sản phẩm có theo dõi số lượng)
  const decrementData = s.lines
    .filter((l) => l.trackQuantity && l.inventoryItemId)
    .map((l) => ({ inventoryItemId: l.inventoryItemId, decrementBy: l.quantity }));
  if (decrementData.length) {
    try {
      const decrement = auth.elevate(inventoryItemsV3.bulkDecrementInventoryItems);
      await decrement(decrementData, { reason: 'ORDER', restrictInventory: false });
    } catch (e) {
      console.error('Trừ tồn kho lỗi, đơn ' + order.title, e);
    }
  }

  await currentCart.deleteCurrentCart();
  return { ok: true, orderCode: order.title, total: s.total };
});

// ---------- 4. Đơn hàng của tôi ----------
export const getMyShopOrders = webMethod(Permissions.SiteMember, async () => {
  const member = await requireMember();
  const orders = await wixData.query('ShopOrders').eq('memberId', member._id).descending('_createdDate').limit(50).find(AUTH);
  const items = await wixData.query('ShopOrderItems').eq('memberId', member._id).limit(1000).find(AUTH);
  return orders.items.map((o) => ({
    id: o._id,
    orderCode: o.title,
    status: o.status,
    adminNote: o.adminNote || '',
    subtotal: o.subtotal,
    shippingFee: o.shippingFee,
    total: o.total,
    createdAt: o._createdDate,
    lines: items.items.filter((i) => i.order === o._id).map((i) => ({
      name: i.title, variantName: i.variantName, imageUrl: i.imageUrl, quantity: i.quantity,
      lineTotal: i.lineTotal, isLipLab: i.isLipLab, resultHex: i.resultHex, recipeText: i.recipeText
    }))
  }));
});
