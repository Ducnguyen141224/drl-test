import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFacebookPost,assessFacebookPost,diffFacebookPosts,formatFacebookNotification,registrationUrl} from '../src/facebook-events.js';
const now=Date.UTC(2027,0,1,3),options={now};
const raw={page:'Đoàn - Hội IUH',url:'https://www.facebook.com/FEET.IUH/posts/123?__cft__=tracking',postedAt:'2026-12-31T09:33:00Z',text:'[ĐRL] Hội thảo Kỹ năng giao tiếp 2027\nMở đăng ký tham gia hội thảo dành cho sinh viên IUH.\nQuyền lợi: được cộng 3 điểm rèn luyện.\nĐăng ký: https://forms.gle/ActiveRegistration\nHạn đăng ký: 10/01/2027'};
const parse=value=>parseFacebookPost(value,options);

test('chỉ nhận bài mở đăng ký có bằng chứng cộng điểm và link chính xác từ bài',()=>{
  const post=parse(raw);assert.ok(post);assert.equal(post.registrationUrl,'https://forms.gle/ActiveRegistration');assert.match(post.pointsEvidence,/3 điểm rèn luyện/u);assert.equal(post.url,'https://www.facebook.com/FEET.IUH/posts/123');
  assert.throws(()=>formatFacebookNotification(post));
  const message=formatFacebookNotification({...post,registrationVerification:{status:'open'}});assert.match(message,/📝 Đăng ký: https:\/\/forms.gle\/ActiveRegistration/u);assert.match(message,/Bài gốc:/u);
});

test('loại bài chỉ nhắc điểm, hướng dẫn, tổng kết, recap và thông báo kết quả',()=>{
  for(const text of ['Hội thảo điểm rèn luyện','Hướng dẫn tra cứu điểm rèn luyện và mở đăng ký khiếu nại.','[RECAP] Hội thảo Kỹ năng giao tiếp\n'+raw.text,'Thông báo kết quả điểm rèn luyện.\n'+raw.text])assert.equal(parse({...raw,text}),null,text);
});

test('không suy diễn cộng điểm từ tình nguyện, chứng nhận hoặc lời hứa chưa xác nhận',()=>{
  for(const evidence of ['Nhận giấy chứng nhận tham gia.','Có thể được cộng điểm rèn luyện.','Dự kiến cộng 3 điểm rèn luyện.','Không được cộng điểm rèn luyện.','Chưa xác nhận cộng điểm rèn luyện.'])assert.equal(parse({...raw,text:raw.text.replace('Quyền lợi: được cộng 3 điểm rèn luyện.',evidence)}),null,evidence);
});

test('loại bài đã đóng, chưa mở, đã quá hạn hoặc bài cũ',()=>{
  assert.equal(assessFacebookPost({...raw,text:raw.text+'\nĐã đóng đăng ký.'},options).reason,'registration_closed');
  assert.equal(parse({...raw,text:raw.text.replace('Mở đăng ký','Sẽ mở đăng ký')}),null);
  assert.equal(assessFacebookPost({...raw,text:raw.text.replace('10/01/2027','30/12/2026')},options).reason,'registration_expired');
  assert.equal(assessFacebookPost({...raw,postedAt:'2025-01-01T00:00:00Z'},options).reason,'old_or_future_post');
});

test('chỉ chọn link đăng ký, không lấy link quyên góp, bình chọn hoặc điểm danh',()=>{
  const text=raw.text+'\nLink bình chọn: https://forms.gle/VoteSomething\nLink quyên góp: https://forms.gle/DonateSomething\nLink điểm danh: https://forms.gle/AttendanceSomething';
  assert.equal(parse({...raw,text}).sourceRegistrationUrl,'https://forms.gle/ActiveRegistration');
  const ambiguous=assessFacebookPost({...raw,text:raw.text+'\nĐăng ký tham gia: https://forms.gle/OtherRegistration'},options);assert.equal(ambiguous.reason,'ambiguous_registration_links');
});

test('giữ nguyên URL, query của form và giải bọc đúng liên kết Facebook',()=>{
  const exact='https://docs.google.com/forms/d/e/ABC123/viewform?entry.123=IUH&usp=sf_link';
  assert.equal(registrationUrl('https://l.facebook.com/l.php?u='+encodeURIComponent(exact)+'&h=tracking'),exact);
  const text=raw.text.replace('https://forms.gle/ActiveRegistration','tại đây');
  const post=parse({...raw,text,links:[{url:'https://l.facebook.com/l.php?u='+encodeURIComponent(exact),offset:text.indexOf('tại đây'),length:7}]});assert.equal(post.registrationUrl,exact);
  for(const value of ['http://forms.gle/ActiveRegistration','https://forms.gle.evil.test/abcde','https://127.0.0.1/forms/abcde','https://docs.google.com/forms/d/e/ABC123/formResponse','https://docs.google.com/forms/d/e/ABC123/edit','https://user:pass@forms.gle/abcde'])assert.equal(registrationUrl(value),null);
});

test('giữ ID bài ổn định và chống trùng bài/link tracking',()=>{
  const post=parse(raw);assert.equal(diffFacebookPosts([post.id],[post]).length,0);assert.equal(diffFacebookPosts([],[post,post]).length,1);
});

test('hạn không có năm qua giao thừa dùng mốc bài gốc, không tự đặt link',()=>{
  const post=parse({...raw,text:raw.text.replace('10/01/2027','03/01')});assert.ok(post.deadline.expires>now);assert.equal(parse({...raw,text:raw.text.replace('https://forms.gle/ActiveRegistration','xem mã QR trong ảnh')}),null);
});
test('phân biệt điểm đầu vào, điểm bằng 0 và quyền lợi thật',()=>{
  const replace=evidence=>parse({...raw,text:raw.text.replace('Quyền lợi: được cộng 3 điểm rèn luyện.',evidence)});
  for(const evidence of ['Điều kiện tham gia: đạt tối thiểu 80 điểm rèn luyện','Cộng 0 điểm rèn luyện','Được cộng 0,0 ĐRL','Sinh viên có 90 điểm rèn luyện','Sẽ được hướng dẫn xem điểm rèn luyện'])assert.equal(replace(evidence),null,evidence);
  for(const evidence of ['Được cộng điểm rèn luyện.','+3 ĐRL','Được cộng 0,5 điểm rèn luyện','Điểm rèn luyện được ghi nhận'])assert.ok(replace(evidence),evidence);
});
