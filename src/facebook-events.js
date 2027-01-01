// Nguồn Facebook cho bot điểm rèn luyện IUH.
// Parse dữ liệu bài đã đọc được; phiên đăng nhập được quản lý riêng ở lớp vận chuyển.
// Chỉ phát thông báo sau khi kiểm chứng quyền lợi, lời mời và form đăng ký.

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
  { name: "Đoàn khoa Ngoại ngữ IUH", url: "https://www.facebook.com/dknn.iuh" },
  { name: "Đoàn - Hội Khoa Kế toán - Kiểm toán IUH", url: "https://www.facebook.com/tuoitrekhoaktktiuh" },
  { name: "Viện Tài chính - Kế toán IUH", url: "https://www.facebook.com/vtckt.iuh" },
  { name: "CLB Nghiên cứu khoa học Viện Tài chính - Kế toán IUH", url: "https://www.facebook.com/farc.sfa.iuh" },
  { name: "Nhóm IUH - Đại học Công nghiệp TP. Hồ Chí Minh", url: "https://www.facebook.com/groups/1478826775732084" },
  { name: "Nhóm Ban Xung kích - Tình nguyện HSV IUH", url: "https://www.facebook.com/groups/3266273830313091" },
  { name: "Nhóm IUH - Đội Công tác xã hội", url: "https://www.facebook.com/groups/376517212386027" },
  { name: "Sinh viên Khoa Công nghệ Hóa học IUH", url: "https://www.facebook.com/groups/SVCNHH" },
  { name: "Khoa Điện IUH", url: "https://www.facebook.com/groups/khoacongnghedien.iuh" },
  { name: "Khoa Khoa học Cơ bản IUH", url: "https://www.facebook.com/groups/ffs.iuh.edu.vn" },
  { name: "Đoàn – Hội Thương mại và Du lịch IUH", url: "https://www.facebook.com/doankhoathuongmaivadulich.iuh" },
  { name: "Đoàn – Hội Công nghệ Nhiệt lạnh IUH", url: "https://www.facebook.com/doanhoikhoacongnghenhietlanh" },
  { name: "Đoàn – Hội Công nghệ Động lực IUH", url: "https://www.facebook.com/faet.iuh.edu.vn" },
  { name: "Đoàn – Hội May Thời trang IUH", url: "https://www.facebook.com/dtn.hsv.mtt" },
  { name: "Đoàn khoa Quản trị kinh doanh IUH", url: "https://www.facebook.com/DOANKHOAQTKD.IUH" },
  { name: "Đoàn Viện KHCN và Quản lý Môi trường IUH", url: "https://www.facebook.com/vmt.iuh" },
  { name: "Liên chi hội Quản trị kinh doanh IUH", url: "https://www.facebook.com/fba.iuh.edu.vn" },
  { name: "Liên chi hội Luật và Khoa học Chính trị IUH", url: "https://www.facebook.com/lchsvkhoaluatiuh" },
  { name: "Liên chi hội Công nghệ Động lực IUH", url: "https://www.facebook.com/lch.faet.iuh" },
  { name: "Đoàn khoa Hóa IUH", url: "https://www.facebook.com/iuhchem" },
  { name: "Đoàn – Hội Viện Tài chính Kế toán IUH", url: "https://www.facebook.com/tuoitresfa" },
  { name: "Liên chi hội Viện KHCN và Quản lý Môi trường IUH", url: "https://www.facebook.com/lchiesem.iuh" },
  { name: "CLB Kỹ năng IUH", url: "https://www.facebook.com/CAULACBOKYNANGIUH" },
  { name: "Đội Công tác Xã hội IUH", url: "https://www.facebook.com/doictxhiuh" },
];

export const REGISTRATION_FILTER_VERSION=2;
export const fold=text=>String(text||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gu,'d').replace(/Đ/gu,'D').toLowerCase();
const trimEdge=/^[\s\p{Extended_Pictographic}\uFE0E\uFE0F\u200D\u20E3\u2713\u2714\u2611\u25AA-\u25FF•·|–—\-:：]+|[\s\p{Extended_Pictographic}\uFE0E\uFE0F\u200D\u20E3\u2713\u2714\u2611\u25AA-\u25FF•·|–—\-:：]+$/gu;
export const cleanSnippet=(value,max=140)=>{
  const normalized=String(value||'').replace(/[^\S\n]+/gu,' ').replace(/\s+/gu,' ').replace(trimEdge,'').trim();
  return [...normalized].slice(0,max).join('').trim();
};
const activity=/\b(?:hoi thao|toa dam|chuong trinh|chien dich|cuoc thi|hoi thi|hien mau|tap huan|workshop|hoat dong|ngay hoi|su kien|tinh nguyen|tuyen.{0,30}(?:ctv|cong tac vien))\b/u;
const invitation=/\b(?:mo (?:don )?dang k[yіi]|dang k[yіi] (?:tham gia|tham du|du thi|tai|ngay|qua|theo|o |chuong trinh|hoat dong)|link dang k[yіi]|form dang k[yіi]|tuyen (?:tinh nguyen vien|cong tac vien|ctv)|tham gia (?:ngay|tai|qua)|phat dong)\b/u;
const closed=/\b(?:da (?:dong|ket thuc|ngung|dung) (?:don |nhan |viec )?dang k[yіi]|dong cong dang k[yіi]|het (?:han dang k[yіi]|cho dang k[yіi])|ngung nhan (?:don|dang k[yіi])|(?:chua|se) mo dang k[yіi])\b/u;
const retrospective=/\b(?:recap|tong ket|nhin lai|ket qua|hinh anh sau|thu cam on|cam on cac ban da|huong dan (?:tra cuu|tu danh gia)|quy dinh (?:danh gia|diem ren luyen)|khieu nai diem|dieu chinh diem|tra cuu diem)\b/u;
const drlEvidenceActivity=/\b(?:binh chon|giai thuong)\b/u;
const drlEvidenceInvite=/\b(?:nop minh chung|gui minh chung|link nop minh chung)\b/u;
const registrationCue=/\b(?:dang k[yіi]|ghi danh|tham gia tai|tham du tai|registration|register|apply)\b/u;
const wrongLinkPurpose=/\b(?:binh chon|vote|ung ho|quyen gop|chuyen khoan|ket qua|diem danh|check.?in|khao sat|survey|feedback|evaluation|attendance|phan hoi|danh gia|minh chung|nhan giay chung nhan)\b/u;
const evidenceCue=/\b(?:nop minh chung|gui minh chung|minh chung binh chon)\b/u;
const evidenceWrongPurpose=/\b(?:quyen gop|chuyen khoan|khao sat|survey|feedback|diem danh|check.?in)\b/u;

function facebookUrl(value){
  let url;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || !['www.facebook.com', 'facebook.com', 'm.facebook.com'].includes(parsed.hostname) || parsed.username || parsed.password || parsed.port || parsed.href.length>2048) return null;
    parsed.hostname = 'www.facebook.com'; parsed.hash = '';
    for (const key of [...parsed.searchParams.keys()]) if (!['story_fbid', 'id', 'fbid'].includes(key)) parsed.searchParams.delete(key);
    parsed.pathname = parsed.pathname.replace(/\/+$/u, '') || '/';
    parsed.searchParams.sort(); url = parsed.href;
  } catch { return null; }
  return url;
}

// Only known form providers and official IUH shortener are fetched. Preserve form IDs and all source query parameters.
export function registrationUrl(value){
  try{
    let url=new URL(String(value).replace(/&amp;/gu,'&'));
    for(let hop=0;hop<2&&['l.facebook.com','lm.facebook.com'].includes(url.hostname)&&url.pathname==='/l.php';hop++)url=new URL(url.searchParams.get('u'));
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.href.length>2048)return null;
    const valid=url.hostname==='forms.gle'&&/^\/[A-Za-z0-9_-]{5,128}\/?$/u.test(url.pathname)
      ||url.hostname==='iuh.link'&&/^\/[A-Za-z0-9._-]{2,160}\/?$/u.test(url.pathname)
      ||url.hostname==='docs.google.com'&&/^\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[A-Za-z0-9_-]+\/(?:viewform)?\/?$/u.test(url.pathname)
      ||['forms.office.com','forms.cloud.microsoft'].includes(url.hostname)&&(/^\/r\/[A-Za-z0-9_-]+\/?$/u.test(url.pathname)||/^\/Pages\/ResponsePage\.aspx$/u.test(url.pathname));
    if(!valid)return null;
    url.hash='';return url.href;
  }catch{return null;}
}

export function hasNegatedPoints(text){
  for(const original of String(text||'').split(/\n|[.!?]\s+/u)){
    const line=fold(original);
    if(!/(?:diem ren luyen|\bdrl\b)/u.test(line))continue;
    if(/\b(?:khong|chua|du kien|co the|tuy thuoc)\b/u.test(line))return true;
  }
  return false;
}

export function pointsEvidence(text){
  const lines=String(text||'').split(/\n|[.!?]\s+/u);
  for(const original of lines){
    const line=fold(original);
    if(!/(?:diem ren luyen|\bdrl\b)/u.test(line))continue;
    if(/\b(?:khong|chua|du kien|co the|tuy thuoc)\b/u.test(line))continue;
    if(/\b(?:toi thieu|dieu kien tham gia|yeu cau dat|bi tru|tru diem|tra cuu|khieu nai|tu danh gia)\b/u.test(line))continue;
    const amount=line.match(/\b(\d+(?:[.,]\d+)?)\s*(?:diem ren luyen|diem drl|drl)\b/u);
    if(amount&&Number(amount[1].replace(',','.'))===0)continue;
    if(/\b(?:cong(?: them)?|ghi nhan|tich luy|nhan|quyen loi)\s*[:+–-]?\s*(?:\d+(?:[.,]\d+)?\s*)?(?:diem ren luyen|(?:diem )?drl)\b/u.test(line)
      ||/(?:diem ren luyen|\bdrl\b)\s*[:–-]?\s*(?:se )?duoc (?:cong|ghi nhan)\b/u.test(line)
      ||/\+\s*\d+(?:[.,]\d+)?\s*(?:diem ren luyen|diem drl|drl)\b/u.test(line))return cleanSnippet(original,140);
  }
  return null;
}

export function isTrainingActivityPost(text=''){
  const value=fold(text);
  return activity.test(value)&&invitation.test(value)&&!closed.test(value)&&!retrospective.test(value.slice(0,280))&&Boolean(pointsEvidence(String(text)));
}

function deadlineFrom(text,postedAt){
  const base=Date.parse(postedAt||'');
  for(const line of text.split('\n')){
    if(!/\b(?:han (?:cuoi |chot )?(?:dang k[yіi])?|deadline|(?:dang k[yіi]|mo don|mo form|binh chon|nop minh chung).{0,35}(?:den|truoc|het ngay|[-–])|cham nhat)\b/u.test(fold(line)))continue;
    const matches=[...line.matchAll(/\b(\d{1,2})[\/.](\d{1,2})(?:[\/.](20\d{2}))?\b/gu)];
    if(!matches.length)continue;
    const match=matches.at(-1),day=Number(match[1]),month=Number(match[2]);
    if(day<1||day>31||month<1||month>12)continue;
    let year=match[3]?Number(match[3]):Number.isFinite(base)?new Date(base+7*3600000).getUTCFullYear():null;
    if(!year)continue;
    let expires=Date.UTC(year,month-1,day,16,59,59,999);
    if(!match[3]&&Number.isFinite(base)&&expires<base-180*86400000){year++;expires=Date.UTC(year,month-1,day,16,59,59,999);}
    const date=new Date(expires+7*3600000);if(date.getUTCDate()!==day||date.getUTCMonth()!==month-1)continue;
    const clock=[...line.matchAll(/\b(\d{1,2})\s*(?:h|giờ|:)\s*(\d{2})?\b/giu)].at(-1);
    if(clock&&Number(clock[1])<=23)expires=Date.UTC(year,month-1,day,Number(clock[1])-7,Number(clock[2]||0));
    return {expires,text:cleanSnippet(line,120)};
  }
  return null;
}

function extractEventMeta(text){
  let eventTime='',location='';
  for(const rawLine of text.split('\n')){
    const line=rawLine.trim();
    if(!line)continue;
    const folded=fold(line);
    if(!location){
      const m=line.match(/địa\s+điểm(?:\s+(?:tổ\s+chức|diễn\s+ra))?\s*[:：]\s*(.+)/iu);
      if(m)location=cleanSnippet(m[1],110);
    }
    if(!eventTime&&!/\b(?:han|deadline|dang k[yіi]|mo don|mo form|binh chon|nop minh chung)\b/u.test(folded)){
      const m=line.match(/thời\s+gian(?:\s+(?:tổ\s+chức|diễn\s+ra))?\s*[:：]\s*(.+)/iu);
      if(m)eventTime=cleanSnippet(m[1],110);
    }
  }
  return {eventTime,location};
}

function extractTitle(text){
  const titleMatch=text.match(/\[([^\]]{2,20})\]\s*([^.!?\n]{5,120})/u);
  if(titleMatch)return cleanSnippet(`[${titleMatch[1]}] ${titleMatch[2].trim()}`,120);
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean).slice(0,5);
  const headlineHint=/\b(?:chien dich|hoi thao|toa dam|cuoc thi|hoi thi|hien mau|tap huan|workshop|ngay hoi|tuyen|binh chon|xuan yeu thuong|xuan tinh nguyen)\b/u;
  for(const rawLine of lines){
    const cleaned=cleanSnippet(rawLine,120);
    if(cleaned.length<10||rawLine.length>160||/^[“"#]/u.test(cleaned))continue;
    if(headlineHint.test(fold(cleaned)))return cleaned;
  }
  for(const rawLine of lines){
    const cleaned=cleanSnippet(rawLine,120);
    if(cleaned.length>=10&&!/^[“"#]/u.test(cleaned))return cleaned;
  }
  return cleanSnippet(lines[0]||text,120);
}

function linkContext(text,offset,length){
  const start=text.lastIndexOf('\n',offset)+1,end=text.indexOf('\n',offset+length);
  const line=text.slice(start,end<0?text.length:end);
  if(registrationCue.test(fold(line)))return line.slice(0,800);
  const previous=text.slice(0,Math.max(0,start-1)).split('\n').at(-1)||'';
  return (previous+'\n'+line).slice(0,800);
}

export function registrationCandidates(text,links=[],{allowEvidenceSubmit=false}={}){
  const candidates=[];
  for(const match of text.matchAll(/(?:https?:\/\/|(?:forms\.gle|docs\.google\.com\/forms|forms\.office\.com\/r|iuh\.link)\/)[^\s<>"“”]+/giu)){
    const visible=match[0].replace(/[.,;!)\]}]+$/u,'');
    candidates.push({url:visible.startsWith('http')?visible:'https://'+visible,context:linkContext(text,match.index,match[0].length)});
  }
  for(const link of links.slice(0,20)){
    if(!link||typeof link.url!=='string')continue;
    const context=Number.isInteger(link.offset)&&link.offset>=0&&link.offset<text.length?linkContext(text,link.offset,Number(link.length)||0):String(link.context||'').slice(0,800);
    candidates.push({url:link.url,context});
  }
  const found=new Map();
  for(const candidate of candidates){
    const url=registrationUrl(candidate.url),context=fold(candidate.context);
    if(!url||!registrationCue.test(context)||wrongLinkPurpose.test(context))continue;
    if(!found.has(url))found.set(url,{url,context:candidate.context.trim().slice(0,400)});
  }
  if(found.size||!allowEvidenceSubmit)return [...found.values()].slice(0,4);
  for(const candidate of candidates){
    const url=registrationUrl(candidate.url),context=fold(candidate.context);
    if(!url||!evidenceCue.test(context)||evidenceWrongPurpose.test(context))continue;
    if(!found.has(url))found.set(url,{url,context:candidate.context.trim().slice(0,400)});
  }
  return [...found.values()].slice(0,4);
}

export function assessFacebookPost(raw,{now=Date.now(),allowFormPointsCheck=false}={}){
  if(!raw||typeof raw!=='object')return {reason:'invalid_post'};
  const text=String(raw.text||raw.content||raw.summary||'').normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu,char=>char==='\n'?'\n':' ').replace(/[^\S\n]+/gu,' ').trim();
  const url=facebookUrl(raw.url);
  if(!text||!url||text.length>20000)return {reason:'invalid_post'};
  const value=fold(text),headline=value.slice(0,280);
  if(retrospective.test(headline))return {reason:'retrospective'};
  if(closed.test(value))return {reason:'registration_closed'};
  const evidence=pointsEvidence(text);
  const isEvidenceSubmission=Boolean(evidence&&drlEvidenceActivity.test(value)&&drlEvidenceInvite.test(value));
  if(!activity.test(value)&&!isEvidenceSubmission)return {reason:'not_an_activity'};
  if(!invitation.test(value)&&!isEvidenceSubmission)return {reason:'not_open_registration'};
  if(!evidence&&(!allowFormPointsCheck||hasNegatedPoints(text)))return {reason:'no_confirmed_training_points'};
  const postedAt=raw.postedAt||raw.created_at||null;
  const deadline=deadlineFrom(text,postedAt);
  if(deadline&&deadline.expires<now)return {reason:'registration_expired'};
  const postedTime=Date.parse(postedAt||'');
  if(Number.isFinite(postedTime)&&(postedTime>now+86400000||now-postedTime>30*86400000))return {reason:'old_or_future_post'};
  const links=registrationCandidates(text,Array.isArray(raw.links)?raw.links:[],{allowEvidenceSubmit:isEvidenceSubmission});
  if(!links.length)return {reason:'no_exact_registration_link'};
  if(links.length>1)return {reason:'ambiguous_registration_links',links};
  const title=extractTitle(text);
  const {eventTime,location}=extractEventMeta(text);
  const post={
    id: url,
    source: "facebook",
    page: String(raw.page || raw.author || "Facebook IUH").replace(/\s+/gu, ' ').slice(0, 150),
    title,
    summary: text.replace(/\s+/gu,' ').slice(0,500),
    content:text,links:Array.isArray(raw.links)?raw.links.slice(0,20):[],
    url,
    postedAt,pointsEvidence:evidence||null,pointsSource:evidence?'post':'pending_form',
    eventTime,location,deadline:deadline||null,isEvidenceSubmission,
    registrationCandidates:links,sourceRegistrationUrl:links[0].url,
    registrationUrl:links[0].url,registrationVerification:{status:'unverified'},
    filterVersion:REGISTRATION_FILTER_VERSION,
  };
  if(!evidence)return {reason:'needs_form_points',candidateForFormPoints:post};
  return {reason:'candidate',post};
}
export const parseFacebookPost=(raw,options)=>assessFacebookPost(raw,options).post||null;

export function diffFacebookPosts(previousIds, posts) {
  const seen = new Set(previousIds || []);
  return posts.filter((p) => { if (!p || seen.has(p.id)) return false; seen.add(p.id); return true; });
}

export function formatFacebookNotification(post) {
  if(post.filterVersion!==REGISTRATION_FILTER_VERSION||post.registrationVerification?.status!=='open'||!post.pointsEvidence||!registrationUrl(post.registrationUrl)||new URL(post.registrationUrl).hostname==='iuh.link')throw Error('Registration must be verified before notification');
  const benefitLabel=post.pointsSource==='form'?'✅ Quyền lợi (theo form):':'✅ Quyền lợi theo bài:';
  const deadlineText=post.deadline?.text?cleanSnippet(post.deadline.text.replace(/^(?:hạn(?:\s+(?:chót|cuối))?(?:\s+đăng\s+ký)?|deadline)\s*[:：]?\s*/iu,''),120):'';
  return [
    '🎯 Mở đăng ký hoạt động có điểm rèn luyện',
    cleanSnippet(post.title,120),
    `🏫 Trang: ${post.page}`,
    `${benefitLabel} ${cleanSnippet(post.pointsEvidence,140)}`,
    post.eventTime?`📅 Thời gian: ${cleanSnippet(post.eventTime,110)}`:'',
    post.location?`📍 Địa điểm: ${cleanSnippet(post.location,110)}`:'',
    deadlineText?`⏰ Hạn: ${deadlineText}`:'',
    `📝 Đăng ký: ${post.registrationUrl}`,
    `🔗 Bài gốc: ${post.url}`,
  ].filter(Boolean).join("\n");
}
