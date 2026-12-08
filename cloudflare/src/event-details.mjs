// Extract only explicitly labelled event fields, never infer from deadlines/names.
export const cleanDetail=value=>String(value||'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'').replace(/\s+/gu,' ').trim().slice(0,300);
export function eventDetails(text='') {
  const marker=/(thời gian(?:\s+(?:tổ chức|diễn ra|bắt đầu|kết thúc|đăng ký))?|ngày(?:\s+(?:tổ chức|diễn ra|bắt đầu|kết thúc))|giờ(?:\s+(?:tổ chức|bắt đầu|kết thúc))?|địa điểm(?:\s+(?:tổ chức|diễn ra))?|hạn đăng ký|kết thúc đăng ký|đơn vị tổ chức|nội dung(?: hoạt động)?|đối tượng(?: tham gia)?|số lượng|điểm(?: tích lũy)?|ghi chú|yêu cầu|liên hệ|đóng|close)\s*[:：]/giu;
  const matches=[...text.matchAll(marker)];let eventTime='',location='';
  for(let i=0;i<matches.length;i++) {
    const match=matches[i],label=cleanDetail(match[1]).toLowerCase();
    const lines=text.slice(match.index+match[0].length,matches[i+1]?.index??text.length).split(/\n|\r/u);
    const kept=[];for(const line of lines){if(/^\s*(?:đóng|close|×)\s*$/iu.test(line))break;kept.push(line);}
    const value=cleanDetail(kept.join(' ')).replace(/[;|]\s*$/u,'').trim();
    if(!value)continue;
    if(label.startsWith('địa điểm')&&!location)location=value;
    else if(!label.includes('đăng ký')&&/^(?:thời gian|ngày|giờ)/u.test(label))eventTime=cleanDetail([eventTime,value].filter(Boolean).join('; '));
  }
  return {eventTime,location};
}
