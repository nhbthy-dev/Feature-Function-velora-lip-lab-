// ============================================================
// public/lipMix.js — LOGIC DÙNG CHUNG CỦA MY LIP LAB
// Được dùng ở cả code trang (frontend) và backend.
// Nhiệm vụ: đọc bảng màu từ CMS, kiểm tra công thức hợp lệ,
// tính màu kết quả, tạo chữ mô tả công thức và tính giá.
// ============================================================
import wixData from 'wix-data';

export const BASE_PRICE = 299000;          // Giá cơ bản 1 thỏi son (VND)
export const MAX_MIX_TOTAL = 50;           // Tổng % màu phối tối đa
export const ALLOWED_RATIOS = [0, 10, 20, 30]; // Các mức % cho mỗi màu phối
export const INTENSITIES = [
  { key: 'light', title: 'Nhạt' },
  { key: 'medium', title: 'Vừa' },
  { key: 'deep', title: 'Đậm' }
];

// ---------- Đọc bảng màu và chất son từ CMS ----------
export async function loadCatalog() {
  const [paletteRes, finishRes] = await Promise.all([
    wixData.query('LipPalette').eq('active', true).ascending('sortOrder').limit(100).find(),
    wixData.query('LipFinishes').limit(20).find()
  ]);
  const finishOrder = ['matte', 'satin', 'gloss'];
  const palette = paletteRes.items.map((i) => ({
    _id: i._id, title: i.title, hex: i.hex, type: i.type
  }));
  const finishes = finishRes.items
    .map((i) => ({
      key: i.key, title: i.title,
      description: i.description || '',
      extraPrice: Number(i.extraPrice) || 0
    }))
    .sort((a, b) => finishOrder.indexOf(a.key) - finishOrder.indexOf(b.key));
  return { palette, finishes };
}

// ---------- Chuyển đổi mã màu ----------
// "#C98B7A" -> [201, 139, 122]
export function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16));
}
// [201, 139, 122] -> "#C98B7A"
export function rgbToHex(rgb) {
  return '#' + rgb
    .map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

// ---------- CÔNG THỨC TRỘN MÀU ----------
// Trung bình có trọng số theo từng kênh R, G, B:
//   màu = màuNền × (100 - tổng%)/100 + Σ (màuPhối × %phối/100)
// Sau đó chỉnh độ đậm nhạt:
//   Nhạt: trộn thêm 25% trắng | Vừa: giữ nguyên | Đậm: trộn thêm 20% đen
export function mixColor(baseHex, mixList, intensity) {
  const total = mixList.reduce((sum, m) => sum + m.ratio, 0);
  let rgb = hexToRgb(baseHex).map((v) => v * (100 - total) / 100);
  mixList.forEach((m) => {
    const c = hexToRgb(m.hex);
    rgb = rgb.map((v, i) => v + c[i] * m.ratio / 100);
  });
  if (intensity === 'light') rgb = rgb.map((v) => v * 0.75 + 255 * 0.25);
  if (intensity === 'deep') rgb = rgb.map((v) => v * 0.8);
  return rgbToHex(rgb);
}

// ---------- KIỂM TRA + TÍNH CÔNG THỨC ----------
// design = { baseId, mixes: [{ id, ratio }], intensity, finish }
// Trả về { error } nếu sai, hoặc { hex, text, mixes, finishTitle, unitPrice } nếu hợp lệ.
export function buildRecipe(palette, finishes, design) {
  const base = palette.find((p) => p._id === design.baseId && p.type === 'base');
  if (!base) return { error: 'Màu nền không hợp lệ.' };

  const mixList = [];
  let total = 0;
  for (const m of (design.mixes || [])) {
    const ratio = Number(m.ratio);
    if (!ALLOWED_RATIOS.includes(ratio)) return { error: 'Tỷ lệ phối không hợp lệ.' };
    if (ratio === 0) continue;
    const tone = palette.find((p) => p._id === m.id && p.type === 'mix');
    if (!tone) return { error: 'Màu phối không hợp lệ.' };
    if (mixList.some((x) => x.id === tone._id)) return { error: 'Màu phối bị trùng.' };
    mixList.push({ id: tone._id, title: tone.title, hex: tone.hex, ratio });
    total += ratio;
  }
  if (total > MAX_MIX_TOTAL) return { error: 'Tổng màu phối vượt quá 50%.' };

  const intensity = INTENSITIES.find((i) => i.key === design.intensity);
  if (!intensity) return { error: 'Độ đậm nhạt không hợp lệ.' };
  const finish = finishes.find((f) => f.key === design.finish);
  if (!finish) return { error: 'Chất son không hợp lệ.' };

  const parts = [`${base.title} ${100 - total}%`].concat(mixList.map((m) => `${m.title} ${m.ratio}%`));
  return {
    hex: mixColor(base.hex, mixList, intensity.key),
    text: parts.join(' + ') + ' · ' + intensity.title + ' · ' + finish.title,
    mixes: mixList.map((m) => ({ id: m.id, ratio: m.ratio })),
    finishTitle: finish.title,
    unitPrice: BASE_PRICE + finish.extraPrice
  };
}
