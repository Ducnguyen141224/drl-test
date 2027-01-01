// Nguồn Facebook công khai cho bot điểm rèn luyện IUH.
// Chỉ parse dữ liệu bài viết công khai đã lấy được (tiêu đề/nội dung/link/thời gian).
// Không đăng nhập Facebook, không dùng cookie, không vượt CAPTCHA/chống bot.

export const IUH_FACEBOOK_PAGES = [
  { name: "IUH - Trường Đại học Công nghiệp TP.HCM", url: "https://www.facebook.com/sviuh" },
  { name: "Đoàn Thanh niên Đại học Công nghiệp TP.HCM", url: "https://www.facebook.com/doanthanhnien.iuh" },
  { name: "Đoàn - Hội Khoa Công nghệ Điện IUH (FEET)", url: "https://www.facebook.com/FEET.IUH" },
  { name: "Khoa Cơ Khí IUH - ĐH Công Nghiệp TP.HCM", url: "https://www.facebook.com/khoacokhi.iuh" },
  { name: "Đoàn - Hội Khoa Công Nghệ Cơ Khí - IUH", url: "https://www.facebook.com/doankhoacokhi.iuh" },
  { name: "Hội Sinh viên IUH", url: "https://www.facebook.com/hoisinhvienIUH" },
  { name: "Khoa Công nghệ Điện tử IUH", url: "https://www.facebook.com/khoacongnghedientuiuh" },
  { name: "Đoàn Thanh niên - Hội Sinh viên Khoa Công nghệ Thông tin IUH", url: "https://www.facebook.com/doanhoikhoacntt.iuh" },
  { name: "Đoàn - Hội Khoa Khoa học Sức khoẻ FHS - IUH", url: "https://www.facebook.com/DoanHoiKhoaKhoahocSuckhoeFHS" },
  { name: "Đoàn - Hội Khoa Công nghệ Hóa học IUH", url: "https://www.facebook.com/fceiuh" },
];

const KEYWORDS = [
  "điểm rèn luyện", "rèn luyện", "đăng ký tham gia", "mở đăng ký",
  "chiến dịch", "tình nguyện", "hiến máu", "hội thảo", "tọa đàm",
  "cuộc thi", "hội thi", "sinh hoạt", "công tác xã hội", "ctxh",
];

export function isTrainingActivityPost(text = "") {
  const t = text.toLocaleLowerCase("vi-VN");
  return KEYWORDS.some((k) => t.includes(k));
}

export function parseFacebookPost(raw) {
  const text = (raw.text || raw.summary || "").replace(/\s+/gu, " ").trim();
  const url = (raw.url || "").trim();
  if (!text || !url) return null;
  if (!isTrainingActivityPost(text)) return null;
  const titleMatch = text.match(/\[([^\]]{2,20})\]\s*([^.!?\n]{5,120})/u);
  const title = titleMatch ? `[${titleMatch[1]}] ${titleMatch[2].trim()}` : text.slice(0, 120);
  return {
    id: url,
    source: "facebook",
    page: raw.page || raw.author || "Facebook IUH",
    title,
    summary: text.slice(0, 500),
    url,
    postedAt: raw.postedAt || raw.created_at || null,
  };
}

export function diffFacebookPosts(previousIds, posts) {
  const seen = new Set(previousIds || []);
  return posts.filter((p) => p && !seen.has(p.id));
}

export function formatFacebookNotification(post) {
  return [
    `🤝 ${post.title}`,
    `🏫 Trang: ${post.page}`,
    post.postedAt ? `🕐 Đăng lúc: ${post.postedAt}` : "",
    `📝 Tóm tắt: ${post.summary}`,
    `🔗 Bài gốc: ${post.url}`,
  ].filter(Boolean).join("\n");
}
