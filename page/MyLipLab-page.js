// ============================================================
// CODE TRANG "My Lip Lab" — dán vào khung code của trang
// Vai trò: "người trung gian" giữa giao diện (iframe #lipFrame)
// và dữ liệu Wix (CMS, đăng nhập, backend).
//   iframe  --(postMessage)-->  code trang  -->  CMS / backend
//   iframe  <--(postMessage)--  code trang  <--  kết quả
// ============================================================
import wixData from 'wix-data';
import { authentication, currentMember } from 'wix-members-frontend';
import { loadCatalog, buildRecipe, BASE_PRICE } from 'public/lipMix.js';
import wixEcomFrontend from 'wix-ecom-frontend';
import { submitLipOrder, getMyLipOrders, cancelMyLipOrder } from 'backend/lipLab.web';
import { addLipToCart } from 'backend/shop.web';

const DESIGNS = 'LipDesigns';
const MAX_DESIGNS = 20;
let catalog = { palette: [], finishes: [] };

$w.onReady(async function () {
  // Nhận tin nhắn từ iframe
  $w('#lipFrame').onMessage((event) => handleMessage(event.data));

  // Khách đăng nhập / đăng xuất bằng nút CÓ SẴN của website (header)
  // -> Lip Lab tự nhận ra ngay, không cần đăng nhập lại.
  authentication.onLogin(() => pushAll());
  authentication.onLogout(() => pushAll());

  catalog = await loadCatalog();
  await pushAll();
});

// ---------- Gửi tin nhắn sang iframe ----------
function send(type, payload) {
  $w('#lipFrame').postMessage(JSON.stringify(Object.assign({ type }, payload || {})));
}
function reply(action, ok, message, data) {
  send('result', { action, ok, message: message || '', data: data || {} });
}

// Gửi bảng màu + trạng thái đăng nhập, và dữ liệu cá nhân nếu đã đăng nhập
async function pushAll() {
  const loggedIn = authentication.loggedIn();
  let memberName = '';
  if (loggedIn) {
    const member = await currentMember.getMember();
    if (member) {
      memberName = (member.profile && member.profile.nickname) || member.loginEmail || '';
    }
  }
  send('init', {
    palette: catalog.palette,
    finishes: catalog.finishes,
    basePrice: BASE_PRICE,
    loggedIn,
    memberName
  });
  if (loggedIn) {
    await sendDesigns();
    await sendOrders();
  } else {
    send('designs', { items: [] });
    send('orders', { items: [] });
  }
}

// ---------- Xử lý tin nhắn từ iframe ----------
async function handleMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { return; }
  if (!msg || !msg.type) return;

  try {
    switch (msg.type) {
      case 'ready': await pushAll(); break;
      // Mở hộp đăng nhập/đăng ký CỦA WEBSITE (cùng tài khoản thành viên)
      case 'login': authentication.promptLogin({ mode: 'login' }); break;
      case 'saveDesign': await saveDesign(msg.design || {}); break;
      case 'addToCart': await addToCart(msg); break;
      case 'goCart': wixEcomFrontend.navigateToCartPage(); break;
      case 'deleteDesign': await deleteDesign(msg.id); break;
      case 'submitOrder': await submitOrder(msg.order || {}); break;
      case 'cancelOrder': await cancelOrder(msg.id); break;
      default: break;
    }
  } catch (err) {
    console.error('Lip Lab error:', err);
    reply(msg.type, false, 'Có lỗi xảy ra, vui lòng thử lại sau.');
  }
}

// ---------- Thiết kế (LipDesigns) ----------
// Collection có quyền "Site member author" nên code trang đọc/ghi trực tiếp:
// Wix tự đảm bảo mỗi khách chỉ thấy và sửa thiết kế của mình.
// Lưu (thêm mới hoặc cập nhật) 1 thiết kế, trả về { ok, id, title, message }
async function storeDesign(d) {
  if (!authentication.loggedIn()) return { ok: false, message: 'Vui lòng đăng nhập để lưu thiết kế.' };

  const title = String(d.title || '').trim().slice(0, 40);
  if (!title) return { ok: false, message: 'Hãy đặt tên cho màu son trước khi lưu.' };

  const recipe = buildRecipe(catalog.palette, catalog.finishes, d);
  if (recipe.error) return { ok: false, message: recipe.error };

  if (!d.id) {
    const count = await wixData.query(DESIGNS).count();
    if (count >= MAX_DESIGNS) return { ok: false, message: 'Mỗi tài khoản lưu tối đa 20 thiết kế.' };
  }

  const item = {
    title,
    baseColor: d.baseId,                      // Reference tới LipPalette
    mixRecipe: JSON.stringify(recipe.mixes),  // Công thức phối dạng JSON
    intensity: d.intensity,
    finish: d.finish,
    resultHex: recipe.hex
  };
  const saved = d.id
    ? await wixData.update(DESIGNS, Object.assign({ _id: d.id }, item))
    : await wixData.insert(DESIGNS, item);

  await sendDesigns();
  return { ok: true, id: saved._id, title, message: d.id ? `Đã cập nhật “${title}”.` : `Đã lưu “${title}” vào Son của tôi.` };
}

async function saveDesign(d) {
  const r = await storeDesign(d);
  reply('saveDesign', r.ok, r.message, r.ok ? { id: r.id } : {});
}

// ---------- Thêm son tự phối vào GIỎ HÀNG CHUNG ----------
// Từ màn phối màu: lưu thiết kế trước (để có mã thiết kế), rồi gọi backend bỏ vào giỏ Wix.
// Từ "Son của tôi": đã có mã thiết kế, bỏ thẳng vào giỏ.
async function addToCart(msg) {
  if (!authentication.loggedIn()) return reply('addToCart', false, 'Vui lòng đăng nhập để thêm son vào giỏ.');
  let designId = msg.designId;
  if (!designId) {
    const saved = await storeDesign(msg.design || {});
    if (!saved.ok) return reply('addToCart', false, saved.message);
    designId = saved.id;
  }
  const res = await addLipToCart(designId, 1);
  if (!res.ok) return reply('addToCart', false, res.message);
  wixEcomFrontend.refreshCart();   // cập nhật số trên icon giỏ hàng ở header
  reply('addToCart', true, res.message, { id: designId });
}

async function deleteDesign(id) {
  await wixData.remove(DESIGNS, String(id));
  await sendDesigns();
  reply('deleteDesign', true, 'Đã xóa thiết kế.');
}

async function sendDesigns() {
  const res = await wixData.query(DESIGNS).descending('_updatedDate').limit(50).find();
  const items = res.items.map((i) => {
    let mixes = [];
    try { mixes = JSON.parse(i.mixRecipe || '[]'); } catch (e) { mixes = []; }
    const recipe = buildRecipe(catalog.palette, catalog.finishes, {
      baseId: i.baseColor, mixes, intensity: i.intensity, finish: i.finish
    });
    return {
      id: i._id,
      title: i.title,
      baseId: i.baseColor,
      mixes,
      intensity: i.intensity,
      finish: i.finish,
      resultHex: i.resultHex,
      recipeText: recipe.text || 'Công thức không còn hợp lệ (màu đã bị ẩn)',
      finishTitle: recipe.finishTitle || ''
    };
  });
  send('designs', { items });
}

// ---------- Đơn đặt son (qua backend) ----------
async function submitOrder(order) {
  if (!authentication.loggedIn()) return reply('submitOrder', false, 'Vui lòng đăng nhập để đặt son.');
  const res = await submitLipOrder(order);
  if (!res.ok) return reply('submitOrder', false, res.message);
  await sendOrders();
  reply('submitOrder', true, `Đã gửi yêu cầu, mã đơn ${res.orderCode}. Theo dõi ở tab Đơn đặt son.`);
}

async function cancelOrder(id) {
  const res = await cancelMyLipOrder(id);
  if (!res.ok) return reply('cancelOrder', false, res.message);
  await sendOrders();
  reply('cancelOrder', true, 'Đã hủy đơn.');
}

async function sendOrders() {
  const list = await getMyLipOrders();
  const items = list.map((o) => Object.assign({}, o, {
    createdAt: new Date(o.createdAt).toLocaleString('vi-VN')
  }));
  send('orders', { items });
}
