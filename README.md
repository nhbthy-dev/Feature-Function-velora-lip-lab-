# Veloura – My Lip Lab

Tính năng đặc trưng **My Lip Lab** của website Veloura (Wix Studio, gói Free):
khách hàng tự phối màu son từ bảng màu có sẵn, xem màu mô phỏng ngay, lưu thiết kế,
gửi yêu cầu đặt son và theo dõi trạng thái đơn. Admin quản lý đơn và thiết kế trên trang riêng.

- Trang khách: `/my-lip-lab`
- Trang quản trị: `/lip-lab-admin` (ẩn khỏi menu, chỉ admin)

## Kiến trúc

```
[Giao diện – iframe Embed HTML]  ⇄ postMessage ⇄  [Code trang Velo]  →  CMS LipDesigns (quyền author)
                                                       │
                                                       └→ [Backend web module]  →  CMS LipOrderRequests (chỉ Admin)
```

- **Giao diện** chạy trong phần tử *Embed code* (iframe), không gọi trực tiếp được API Wix.
- **Code trang** làm trung gian: nhận tin nhắn từ iframe, đọc/ghi CMS, gọi backend, gửi kết quả về.
- **Backend** (`*.web.js`) chạy trên máy chủ Wix: kiểm tra đăng nhập/quyền, tự tính lại màu và giá,
  ghi đơn bằng `suppressAuth`.
- **`public/lipMix.js`** chứa công thức trộn màu dùng chung cho frontend và backend.
- Đăng nhập dùng chung tài khoản thành viên của website (`wix-members-frontend`).

## Cấu trúc thư mục

| File | Đặt ở đâu trong Wix | Vai trò |
|---|---|---|
| `iframe/lipLab-giaodien.html` | Embed code trên trang **My Lip Lab**, ID `lipFrame` | Giao diện khách: phối màu, Son của tôi, Đơn đặt son |
| `iframe/lipLabAdmin-giaodien.html` | Embed code trên trang **Lip Lab Admin**, ID `lipAdminFrame` | Giao diện quản trị: thống kê, lọc/tìm đơn, đổi trạng thái, xem thiết kế |
| `public/lipMix.js` | Public → `lipMix.js` | Đọc bảng màu, kiểm tra và tính công thức, giá |
| `backend/lipLab.web.js` | Backend → web module `lipLab` | Gửi đơn, lấy đơn của tôi, hủy đơn (SiteMember) |
| `backend/lipLabAdmin.web.js` | Backend → web module `lipLabAdmin` | Lấy toàn bộ đơn/thiết kế, cập nhật đơn (Admin) |
| `page/MyLipLab-page.js` | Code trang My Lip Lab | Trung gian iframe ⇄ CMS/backend cho khách |
| `page/LipLabAdmin-page.js` | Code trang Lip Lab Admin | Trung gian iframe ⇄ backend admin |

## CMS collections

| Collection | Field chính | Quyền |
|---|---|---|
| `LipPalette` | title, hex, type (`base`/`mix`), sortOrder, active | Xem: Anyone · Sửa: Admin |
| `LipFinishes` | title, key (`matte`/`satin`/`gloss`), description, extraPrice | Xem: Anyone · Sửa: Admin |
| `LipDesigns` | title, baseColor (Reference → LipPalette), mixRecipe (JSON), intensity, finish, resultHex | Thêm: Site member · Xem/sửa/xóa: Site member author |
| `LipOrderRequests` | orderCode, title, resultHex, recipeText, finish, quantity, unitPrice, customerName, phone, address, note, status, adminNote, memberId | Chỉ Admin (khách ghi qua backend) |

Trạng thái đơn: `Mới → Đã xác nhận → Đang pha → Đã giao` (hoặc `Hủy`). Khách chỉ hủy được đơn `Mới`.

## Công thức trộn màu

Trung bình có trọng số theo kênh R, G, B:

```
màu = màuNền × (100 − tổng%)/100 + Σ màuPhối × %phối/100
```

Mỗi màu phối 0/10/20/30%, tổng tối đa 50%. Độ đậm: Nhạt = +25% trắng, Vừa = giữ nguyên, Đậm = +20% đen.
Chất son (lì/satin/bóng) mô phỏng bằng lớp gradient trắng trong suốt phủ lên màu.

## Bảo mật và giới hạn

- Backend tự tính lại màu/giá bằng `buildRecipe()`, không tin dữ liệu gửi từ trình duyệt.
- Đơn được lọc theo `memberId`: mỗi khách chỉ thấy đơn của mình.
- Hàm quản trị khai báo `Permissions.Admin`.
- Mỗi khách lưu tối đa 20 thiết kế, tối đa 5 đơn đang chờ (tiết kiệm hạn mức 10.000 item CMS của gói Free).
- Gói Free không có thanh toán online: đơn là *yêu cầu đặt*, thanh toán tiền mặt khi nhận hàng.

## Cài đặt nhanh

1. Tạo 4 collection như bảng trên và nhập bảng màu.
2. Tạo trang `my-lip-lab` và `lip-lab-admin`, thêm phần tử *Embed code*, dán file HTML tương ứng, đặt đúng ID.
3. Tạo `public/lipMix.js` và 2 web module backend, dán code.
4. Dán code trang vào từng trang, Xuất bản.
5. Chỉnh màu giao diện bằng các biến CSS ở đầu file HTML (`--primary`, `--ink`, `--line`…).
