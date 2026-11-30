// ============================================================
// CODE TRANG "Lip Lab Admin" (/lip-lab-admin)
// Trung gian giữa giao diện quản trị (iframe #lipAdminFrame) và backend admin.
// ============================================================
import { adminGetLipData, adminUpdateLipOrder } from 'backend/lipLabAdmin.web';

$w.onReady(function () {
  $w('#lipAdminFrame').onMessage((event) => handleMessage(event.data));
  loadData();
});

function send(type, payload) {
  $w('#lipAdminFrame').postMessage(JSON.stringify(Object.assign({ type }, payload || {})));
}

function fmtDate(d) {
  return d ? new Date(d).toLocaleString('vi-VN') : '';
}

// Lấy dữ liệu từ backend. Không phải admin -> backend từ chối -> báo "không có quyền"
async function loadData() {
  try {
    const data = await adminGetLipData();
    send('data', {
      orders: data.orders.map((o) => Object.assign({}, o, { createdAt: fmtDate(o.createdAt) })),
      designs: data.designs.map((d) => Object.assign({}, d, { createdAt: fmtDate(d.createdAt) }))
    });
  } catch (err) {
    console.error('Lip Lab admin:', err);
    send('denied', { message: 'Trang này chỉ dành cho quản trị viên. Hãy đăng nhập bằng tài khoản quản lý website.' });
  }
}

async function handleMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { return; }
  if (!msg || !msg.type) return;

  if (msg.type === 'ready' || msg.type === 'refresh') {
    await loadData();
  }

  if (msg.type === 'update') {
    try {
      const res = await adminUpdateLipOrder(msg.id, msg.status, msg.adminNote);
      send('result', {
        ok: res.ok,
        id: msg.id,
        message: res.ok ? `Đã cập nhật đơn ${res.orderCode}.` : res.message
      });
      if (res.ok) await loadData();
    } catch (err) {
      console.error('Lip Lab admin update:', err);
      send('result', { ok: false, id: msg.id, message: 'Không lưu được, vui lòng thử lại.' });
    }
  }
}
