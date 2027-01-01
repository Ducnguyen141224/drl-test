import test from "node:test";
import assert from "node:assert/strict";
import { parseFacebookPost, diffFacebookPosts, formatFacebookNotification } from "../src/facebook-events.js";

test("parse bài hoạt động điểm rèn luyện", () => {
  const post = parseFacebookPost({
    page: "Đoàn - Hội Khoa Công nghệ Điện IUH (FEET)",
    text: "[CTXH] Chiến dịch Xuân Yêu Thương 2027 mở đăng ký tham gia tại Đồng Tháp, cộng điểm rèn luyện.",
    url: "https://www.facebook.com/FEET.IUH/posts/pfbid02vrDKdvnoCsrJt5grtuMfq7EMnn7yGbZ3eaA2HCmdb82zKhLZkvxifBTFWY1KAUCNI",
    postedAt: "16:33 31/12/2026",
  });
  assert.ok(post);
  assert.match(post.title, /Xuân Yêu Thương 2027/);
  assert.match(formatFacebookNotification(post), /Bài gốc/);
});

test("bỏ bài không liên quan và chống trùng", () => {
  assert.equal(parseFacebookPost({ text: "Chúc mừng năm mới", url: "https://facebook.com/x" }), null);
  const p = parseFacebookPost({ text: "Hội thảo điểm rèn luyện", url: "https://facebook.com/y" });
  assert.equal(diffFacebookPosts([p.id], [p]).length, 0);
  assert.equal(diffFacebookPosts([], [p]).length, 1);
});
