// ============================================================
// backend/lipLab.web.js — BACKEND CỦA MY LIP LAB (phía khách hàng)
// Chạy trên máy chủ Wix, khách không xem/sửa được code này.
// - submitLipOrder: tạo yêu cầu đặt son
// - getMyLipOrders: lấy đơn của CHÍNH người đang đăng nhập
// - cancelMyLipOrder: khách hủy đơn khi đơn còn "Mới"
// ============================================================
import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';
import { currentMember } from 'wix-members-backend';
import { loadCatalog, buildRecipe } from 'public/lipMix.js';

const ORDERS = 'LipOrderRequests';
const AUTH = { suppressAuth: true }; // Backend ghi/đọc thay khách (collection chỉ cho Admin)
const MAX_OPEN_ORDERS = 5;          // Mỗi khách tối đa 5 đơn đang chờ

// Lấy thành viên đang đăng nhập, không có thì báo lỗi
async function requireMember() {
  const member = await currentMember.getMember();
  if (!member) throw new Error('NOT_LOGGED_IN');
  return member;
}

// Cắt khoảng trắng và giới hạn độ dài chuỗi
function clean(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

// Mã đơn dễ đọc, ví dụ LL301142 (ngày 30, giờ 11, phút 42) + 2 số ngẫu nhiên
function makeOrderCode() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return 'LL' + pad(d.getDate()) + pad(d.getHours()) + pad(d.getMinutes()) + pad(Math.floor(Math.random() * 100));
}

// ---------- 1. Gửi yêu cầu đặt son ----------
export const submitLipOrder = webMethod(Permissions.SiteMember, async (input) => {
  const member = await requireMember();
  const design = (input && input.design) || {};

  // Tự tính lại màu ở backend, KHÔNG tin mã màu khách gửi lên
  const { palette, finishes } = await loadCatalog();
  const recipe = buildRecipe(palette, finishes, design);
  if (recipe.error) return { ok: false, message: recipe.error };

  const title = clean(design.title, 40) || 'Son chưa đặt tên';
  const customerName = clean(input.customerName, 60);
  const phone = clean(input.phone, 15);
  const address = clean(input.address, 200);
  const note = clean(input.note, 200);
  const quantity = Number(input.quantity);

  if (!customerName) return { ok: false, message: 'Vui lòng nhập họ tên.' };
  if (!/^0\d{9}$/.test(phone)) return { ok: false, message: 'Số điện thoại gồm 10 chữ số và bắt đầu bằng 0.' };
  if (address.length < 8) return { ok: false, message: 'Vui lòng nhập địa chỉ nhận hàng đầy đủ.' };
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 5) return { ok: false, message: 'Số lượng từ 1 đến 5.' };

  const openCount = await wixData.query(ORDERS)
    .eq('memberId', member._id)
    .eq('status', 'Mới')
    .count(AUTH);
  if (openCount >= MAX_OPEN_ORDERS) {
    return { ok: false, message: 'Bạn đang có 5 đơn chờ xác nhận. Vui lòng chờ shop xử lý trước.' };
  }

  const item = {
    title,
    resultHex: recipe.hex,
    recipeText: recipe.text,
    finish: design.finish,
    quantity,
    unitPrice: recipe.unitPrice,
    customerName,
    phone,
    address,
    note,
    status: 'Mới',
    adminNote: '',
    memberId: member._id,
    orderCode: makeOrderCode()
  };
  await wixData.insert(ORDERS, item, AUTH);
  return { ok: true, orderCode: item.orderCode };
});

// ---------- 2. Lấy đơn của tôi ----------
export const getMyLipOrders = webMethod(Permissions.SiteMember, async () => {
  const member = await requireMember();
  const res = await wixData.query(ORDERS)
    .eq('memberId', member._id)          // CHỈ đơn của người đang đăng nhập
    .descending('_createdDate')
    .limit(50)
    .find(AUTH);
  // Chỉ trả về những field khách cần xem
  return res.items.map((o) => ({
    id: o._id,
    orderCode: o.orderCode,
    title: o.title,
    resultHex: o.resultHex,
    recipeText: o.recipeText,
    quantity: o.quantity,
    unitPrice: o.unitPrice,
    status: o.status,
    adminNote: o.adminNote || '',
    createdAt: o._createdDate
  }));
});

// ---------- 3. Hủy đơn ----------
export const cancelMyLipOrder = webMethod(Permissions.SiteMember, async (orderId) => {
  const member = await requireMember();
  const order = await wixData.get(ORDERS, String(orderId), AUTH);
  if (!order || order.memberId !== member._id) {
    return { ok: false, message: 'Không tìm thấy đơn.' };
  }
  if (order.status !== 'Mới') {
    return { ok: false, message: 'Shop đã xác nhận đơn này nên không thể hủy. Vui lòng liên hệ shop.' };
  }
  order.status = 'Hủy';
  await wixData.update(ORDERS, order, AUTH);
  return { ok: true };
});
