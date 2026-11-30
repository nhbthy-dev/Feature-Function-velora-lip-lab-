// ============================================================
// CODE TRANG "Đặt hàng" (/dat-hang) — trung gian giữa iframe #shopCheckoutFrame
// và backend shop.web.js. Đọc giỏ hàng Wix, gửi đơn, cập nhật icon giỏ.
// ============================================================
import { authentication, currentMember } from 'wix-members-frontend';
import wixLocation from 'wix-location-frontend';
import wixEcomFrontend from 'wix-ecom-frontend';
import { getCheckoutSummary, placeShopOrder } from 'backend/shop.web';

$w.onReady(function () {
  $w('#shopCheckoutFrame').onMessage((event) => handleMessage(event.data));
  authentication.onLogin(() => pushSummary());
  pushSummary();
});

function send(type, payload) {
  $w('#shopCheckoutFrame').postMessage(JSON.stringify(Object.assign({ type }, payload || {})));
}

async function pushSummary() {
  try {
    const loggedIn = authentication.loggedIn();
    let memberName = '';
    if (loggedIn) {
      const m = await currentMember.getMember();
      memberName = (m && ((m.profile && m.profile.nickname) || m.loginEmail)) || '';
    }
    const summary = await getCheckoutSummary();
    send('init', { loggedIn, memberName, summary });
  } catch (err) {
    console.error('Checkout summary:', err);
    send('init', { loggedIn: authentication.loggedIn(), summary: { empty: true, lines: [], errors: ['Không đọc được giỏ hàng, vui lòng tải lại trang.'] } });
  }
}

async function handleMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { return; }
  if (!msg || !msg.type) return;

  if (msg.type === 'ready') await pushSummary();
  if (msg.type === 'login') authentication.promptLogin({ mode: 'login' });
  if (msg.type === 'goCart') wixEcomFrontend.navigateToCartPage();
  if (msg.type === 'goHome') wixLocation.to('/');
  if (msg.type === 'goOrders') wixLocation.to('/don-hang-cua-toi');

  if (msg.type === 'submit') {
    try {
      const res = await placeShopOrder(msg.form || {});
      if (res.ok) {
        wixEcomFrontend.refreshCart();          // icon giỏ hàng về 0
        send('done', { orderCode: res.orderCode, total: res.total });
      } else {
        send('error', { message: res.message });
        await pushSummary();
      }
    } catch (err) {
      console.error('Place order:', err);
      send('error', { message: 'Không đặt được hàng, vui lòng thử lại.' });
    }
  }
}
