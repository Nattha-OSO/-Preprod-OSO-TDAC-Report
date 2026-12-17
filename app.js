/* ============================================================
   app.js — OSO-TDAC Operational Report (GitHub Pages + Supabase)
   ระบบรายงานการตรวจสอบระบบ TDAC (Website + Kiosk) ณ ท่าอากาศยานสุวรรณภูมิ
   สถาปัตยกรรมหลังบ้านเดียวกับ OSO Evaluation (auth/RBAC/audit/report/auto-email)
   ============================================================ */

// ---------- ค่าคงที่ ----------
const APP_VERSION='71';   // เลข build สำหรับ cache-busting (?v=) และเวอร์ชันของร่างใน localStorage
const APP_RELEASE='2026.11.01';   // เวอร์ชันของระบบที่แสดงให้ผู้ใช้เห็น (ปี.เดือน.รุ่นย่อย)
const KIOSK_COUNT=20;
const KIOSKS=Array.from({length:KIOSK_COUNT},(_,i)=>'IMM'+String(i+1).padStart(3,'0'));
const ZONES=[
  {title:'Zone 1 · ช่องตรวจตม.ฝั่งตะวันตก',ids:KIOSKS.slice(0,6)},
  {title:'Zone 2 · fast track',ids:KIOSKS.slice(6,10)},
  {title:'Zone 3 · ช่องตรวจตม.ฝั่งตะวันออก',ids:KIOSKS.slice(10,16)},
  {title:'Zone 4 · พิธีการ',ids:KIOSKS.slice(16,20)}
];
const SUBSYS=[{t:'system',l:'System'},{t:'rustdesk',l:'RustDesk'},{t:'network',l:'Network'}];
const SHIFTS=['IMP/D 10:00','IMP/N 22:00'];
// เจ้าหน้าที่ ตม. ประจำจุดของเครื่องนั้น ๆ: '' ยังไม่ระบุ · 'yes' มี · 'no' ไม่มี
const IMM_LABEL={'':'👮 ตม. ประจำจุด? (ต้องเลือก)','yes':'👮 มี ตม. ประจำจุด','no':'🚫 ไม่มี ตม. ประจำจุด','mixed':'👮 ข้อมูลเดิมต่างกัน — เลือกใหม่ทั้งโซน'};
const IMM_REMARK={'yes':'มีเจ้าหน้าที่ ตม. ประจำจุด','no':'ไม่มีเจ้าหน้าที่ ตม. ประจำจุด'};
// เครื่องที่ยังมีหัวข้อ ⏳ เพราะมีผู้โดยสารใช้งานอยู่ — เก็บเป็นบรรทัดในหมายเหตุ (ไม่ต้องเพิ่มคอลัมน์ฐานข้อมูล)
const PAX_REMARK='ผู้โดยสารใช้งานอยู่';
// รายละเอียดการเชื่อมต่อ/เวอร์ชัน APK ที่บันทึกพร้อมผลทดสอบความเร็วรายเครื่อง
const SPEED_PROFILE_DEFAULT='Wi-Fi AOT TDAC / APK 1.0.7';   // ponytail: ทุกเครื่อง (IMM001-020) ใช้ Wi-Fi AOT TDAC / APK 1.0.7 เหมือนกัน; ถ้าเครื่องใดต่างออกไปให้เพิ่มแผนที่ id->profile
function speedProfile(id){return SPEED_PROFILE_DEFAULT;}
const THAI_MONTHS=['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];

// ---------- globals ----------
let user=null, data={reports:[],officers:[],summary:{}};
let view='dashboard', filter='', detailId=0;
let editCtx=null, lastEditLink='', lastEditExpires='';   // โหมดแก้ไขรายงานจากลิงก์ในอีเมล
const LOADING='<div class="loading"><div class="spinner"></div>กำลังโหลด...</div>';

// ---------- helpers ----------
function showReleaseLabels(){document.querySelectorAll('[data-release]').forEach(e=>{e.textContent='เวอร์ชัน '+APP_RELEASE;});}
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const num=x=>Number(x||0);
function js(s){return String(s==null?'':s).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/[\r\n]/g,' ');}
function capL(t){const x=SUBSYS.find(s=>s.t===t);return x?x.l:t;}
function fmtDateTime24(v,seconds){if(!v)return '';try{return new Date(v).toLocaleString('th-TH',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:seconds?'2-digit':undefined,hourCycle:'h23'});}catch(e){return String(v);}}
function fmtDateTime(v){return fmtDateTime24(v);}
function normalizeTime24(v){
  const s=String(v||'').trim();if(!s)return '';
  let m=/^(\d{1,2})\s*[:.]\s*(\d{1,2})\s*([ap]m)?$/i.exec(s)||/^(\d{1,2})(\d{2})\s*([ap]m)?$/i.exec(s);if(!m||m[3])return null;
  let h=Number(m[1]),mi=Number(m[2]);const ap=(m[3]||'').toLowerCase();
  if(ap){if(h<1||h>12)return null;if(ap==='am'&&h===12)h=0;else if(ap==='pm'&&h<12)h+=12;}
  return h>23||mi>59?null:String(h).padStart(2,'0')+':'+String(mi).padStart(2,'0');
}
function timeInputValue(id){const e=$(id);if(!e)return '';const v=normalizeTime24(e.value);if(v===null){e.classList.add('invalidf');e.focus();toast('กรุณากรอกเวลาเป็นรูปแบบ 24 ชั่วโมง เช่น 09:30 หรือ 22:00',true);throw new Error('invalid-time');}e.classList.remove('invalidf');e.value=v;return v;}
function bindTime24(root){(root||document).querySelectorAll('.time24').forEach(e=>{if(e._t24)return;e._t24=1;e.addEventListener('input',()=>{e.classList.remove('invalidf');});e.addEventListener('change',()=>{const v=normalizeTime24(e.value);if(v===null)e.classList.add('invalidf');else{e.classList.remove('invalidf');e.value=v;}});e.addEventListener('blur',()=>{const v=normalizeTime24(e.value);if(v===null)e.classList.add('invalidf');else{e.classList.remove('invalidf');e.value=v;}});});}
function thaiDate(d){return d.getDate()+' '+THAI_MONTHS[d.getMonth()]+' '+(d.getFullYear()+543);}
function parseDate(s){if(!s)return null;const d=new Date(String(s).length<=10?(s+'T00:00:00'):s);return isNaN(d.getTime())?null:d;}
function dispDate(s){const d=parseDate(s);return d?thaiDate(d):(s||'-');}
const pctTone=p=>p>=95?'excellent':p>=85?'good':p>=70?'fair':p>=50?'weak':'critical';
let tt;function toast(m,err){const e=$('toast');e.textContent=m;e.className='toast show'+(err?' err':'');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('show'),2800);}

// ---------- Supabase client ----------
let sb=null;
(function(){
  const cfg=window.APP_CONFIG||{};
  if(cfg.SUPABASE_URL && !String(cfg.SUPABASE_URL).startsWith('PASTE') && !String(cfg.SUPABASE_URL).startsWith('CHANGE')){
    sb=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);
  }
})();

// ---------- สลับหน้าจอ ----------
function hideAll(){['public','login','register','resetpw'].forEach(id=>{const el=$(id);if(el)el.classList.add('hidden');});$('app').classList.remove('ready');}
function showLogin(){hideAll();$('login').classList.remove('hidden');}
function showRegister(){hideAll();const r=$('register');if(r)r.classList.remove('hidden');const eb=$('regError');if(eb)eb.classList.add('hidden');const m=$('regPassMeter');if(m)m.style.display='none';resetRegPassEye();}
function resetRegPassEye(){const i=$('regPass');if(i)i.type='password';const b=$('regPassEye');if(b){b.textContent='👁';b.style.color='#64748b';}}
function togglePass(inpId,btn){const i=$(inpId);if(!i)return;const show=i.type==='password';i.type=show?'text':'password';if(btn){btn.textContent=show?'🙈':'👁';btn.style.color=show?'#1749c4':'#64748b';}i.focus();}
function toggleRegPass(){const i=$('regPass'),b=$('regPassEye');if(!i)return;const show=i.type==='password';i.type=show?'text':'password';if(b){b.textContent=show?'🙈':'👁';b.style.color=show?'#1749c4':'#64748b';}i.focus();}
function regPassStrength(){
  const inp=$('regPass'),m=$('regPassMeter');if(!inp||!m)return;
  const p=inp.value||'';if(!p){m.style.display='none';return;}
  m.style.display='block';let s=0;
  if(p.length>=6)s++;if(p.length>=10)s++;if(/[a-z]/.test(p)&&/[A-Z]/.test(p))s++;if(/[0-9]/.test(p))s++;if(/[^A-Za-z0-9]/.test(p))s++;
  const levels=[{w:'22%',c:'#ef4444',t:'อ่อนมาก'},{w:'44%',c:'#f59e0b',t:'อ่อน'},{w:'64%',c:'#eab308',t:'ปานกลาง'},{w:'84%',c:'#22c55e',t:'ดี'},{w:'100%',c:'#16a34a',t:'แข็งแรง'}];
  const lv=levels[Math.min(levels.length-1,Math.max(0,s-1))];
  const bar=$('regPassBar'),txt=$('regPassText');if(bar){bar.style.width=lv.w;bar.style.background=lv.c;}
  const okMin=p.length>=6&&/[A-Za-z]/.test(p)&&/[0-9]/.test(p);
  if(txt){txt.style.color=lv.c;txt.textContent='ความแข็งแรง: '+lv.t+(okMin?' ✓':' — ยังไม่ครบเกณฑ์ (ต้องมีตัวอักษร+ตัวเลข อย่างน้อย 6 ตัว)');}
}
function gotoLogin(){showLogin();}
function boot(){$('public').classList.add('hidden');$('login').classList.add('hidden');$('app').classList.add('ready');refresh();checkAdmin();loadPerms();loadMyProfile();startRealtime();logAction('login','auth',user&&user.email);}
function showPublic(){hideAll();if($('pubEditInvalid'))$('pubEditInvalid').classList.add('hidden');$('public').classList.remove('hidden');$('pubThanks').classList.add('hidden');$('pubForm').style.display='flex';initPublicForm();loadPublicOfficers().then(restoreDraftAfterLoad).catch(()=>restoreDraftAfterLoad());}

window.onload=async function(){
  showReleaseLabels();
  if(!sb){showPublic();initPublicForm();toast('ยังไม่ได้ตั้งค่า Supabase ใน config.js',true);return;}
  sb.auth.onAuthStateChange((event)=>{if(event==='PASSWORD_RECOVERY'){sessionStorage.setItem('pw_recovery','1');showResetPw();}});
  if(sessionStorage.getItem('pw_recovery')==='1'||String(location.hash).indexOf('type=recovery')>=0){sessionStorage.setItem('pw_recovery','1');showResetPw();return;}
  const editHash=parseEditHash(location.hash);
  if(editHash){await startEditMode(editHash);return;}
  try{const {data:s}=await sb.auth.getSession();if(s&&s.session){enterApp(s.session.user);}else showPublic();}
  catch(e){showPublic();}
};
window.addEventListener('hashchange',()=>{const e=parseEditHash(location.hash);if(e&&(!editCtx||editCtx.id!==e.id||editCtx.token!==e.token))location.reload();});

// ---------- การอนุมัติ + บทบาท ----------
function setUser(u){const r=(u&&u.app_metadata&&u.app_metadata.role)||'senior';user={email:u.email,role:r,isAdmin:r==='admin',displayName:u.email,username:u.email};}
const APPROVED_ROLES=['admin','senior','manager'];
function userRole(u){return (u&&u.app_metadata&&u.app_metadata.role)||'';}
function isApproved(u){return APPROVED_ROLES.indexOf(userRole(u))>=0;}
async function enterApp(u){
  if(isApproved(u)){setUser(u);boot();return true;}
  try{await sb.auth.signOut();}catch(_){}
  showLogin();showLoginInfo('บัญชีนี้กำลังรอผู้ดูแลระบบอนุมัติ — เมื่อได้รับอนุมัติแล้วจึงเข้าใช้งานได้',true);
  return false;
}
async function checkAdmin(){
  user.isAdmin=(user.role==='admin');
  try{const {data,error}=await sb.functions.invoke('admin-users',{body:{action:'whoami'}});if(!error&&data&&data.isAdmin){user.isAdmin=true;user.role='admin';}}catch(e){}
  applyRoleUI();
}

// ===== ความสามารถกลางของระบบ (RBAC) =====
const CAPS=[
  {key:'view_reports',     label:'ดู/ออกรายงาน (DOCX, CSV)',                 def:{senior:true, manager:true}},
  {key:'edit_report',      label:'แก้ไขรายงานการตรวจสอบ',                     def:{senior:true, manager:true}},
  {key:'delete_report',    label:'ลบรายงานการตรวจสอบ',                       def:{senior:true, manager:false}},
  {key:'manage_directory', label:'จัดการรายชื่อเจ้าหน้าที่ Onsite Support',     def:{senior:true, manager:true}}
];
let perms={};
function can(cap){
  if(user&&user.isAdmin)return true;
  const r=(user&&user.role)||'senior';
  if(perms&&perms[r]&&perms[r][cap]!==undefined)return !!perms[r][cap];
  const c=CAPS.find(x=>x.key===cap);return c?!!c.def[r]:false;
}
async function loadPerms(notify){
  try{const {data}=await sb.from('app_settings').select('value').eq('key','permissions').maybeSingle();perms=(data&&data.value)||{};}catch(e){perms={};}
  applyRoleUI();
  if(!user.isAdmin&&view==='directory'&&!can('manage_directory'))view='dashboard';
  if($('app').classList.contains('ready'))render();
  if(notify)toast('สิทธิ์การใช้งานได้รับการอัปเดต');
}
function applyRoleUI(){
  const show=(id,ok)=>{const n=$(id);if(n)n.classList.toggle('hidden',!ok);};
  show('navSpeed',user.isAdmin);show('navUsers',user.isAdmin);show('navPerms',user.isAdmin);show('navAudit',user.isAdmin);show('navEmails',user.isAdmin);show('navAutoReport',user.isAdmin);
  show('navDirectory',user.isAdmin||can('manage_directory'));
  show('btnReportTop',can('view_reports'));show('btnReportNav',can('view_reports'));show('btnCsvNav',can('view_reports'));
  if($('userRole'))$('userRole').textContent=user.role||'-';
}
async function logAction(action,entity,detail){try{if(sb&&user)await sb.from('audit_log').insert({action,entity:entity||null,detail:detail?String(detail).slice(0,500):null});}catch(e){}}
async function loadMyProfile(){try{const {data}=await sb.from('profiles').select('display_name').eq('email',user.email).maybeSingle();if(data&&data.display_name){user.displayName=data.display_name;hydrateUser();}}catch(e){}}

// ---------- จัดการรหัสผ่าน ----------
function showResetPw(){sessionStorage.setItem('pw_recovery','1');hideAll();$('resetpw').classList.remove('hidden');}
async function submitNewPassword(e){
  e.preventDefault();const p=$('newPass').value,p2=$('newPass2').value;
  if(p.length<6)return toast('รหัสผ่านอย่างน้อย 6 ตัวอักษร',true);
  if(!/[A-Za-z]/.test(p)||!/[0-9]/.test(p))return toast('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข',true);
  if(p!==p2)return toast('รหัสผ่านยืนยันไม่ตรงกัน',true);
  $('newPassBtn').disabled=true;
  const {error}=await sb.auth.updateUser({password:p});
  $('newPassBtn').disabled=false;
  if(error)return toast('ตั้งรหัสไม่สำเร็จ: '+error.message,true);
  sessionStorage.removeItem('pw_recovery');toast('ตั้งรหัสผ่านใหม่เรียบร้อย');
  try{history.replaceState(null,'',location.pathname);}catch(_){}
  const {data:s}=await sb.auth.getSession();if(s&&s.session){enterApp(s.session.user);}else showLogin();
}
async function cancelReset(){
  sessionStorage.removeItem('pw_recovery');try{if(sb)await sb.auth.signOut();}catch(_){}
  try{history.replaceState(null,'',location.pathname);}catch(_){}
  if($('newPass'))$('newPass').value='';if($('newPass2'))$('newPass2').value='';showLogin();
}
async function forgotPassword(){
  if(!sb)return toast('ยังไม่ได้ตั้งค่า Supabase',true);
  const email=($('loginUser').value||'').trim()||prompt('กรอกอีเมลสำหรับรับลิงก์รีเซ็ตรหัสผ่าน');if(!email)return;
  const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
  if(error)return toast('ส่งไม่สำเร็จ: '+error.message,true);
  toast('ส่งลิงก์รีเซ็ตไปที่อีเมลแล้ว กรุณาตรวจกล่องจดหมาย');
}
async function changePassword(){
  const p=prompt('ตั้งรหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)');if(!p)return;if(p.length<6)return toast('รหัสผ่านอย่างน้อย 6 ตัวอักษร',true);
  const {error}=await sb.auth.updateUser({password:p});if(error)return toast('เปลี่ยนรหัสไม่สำเร็จ: '+error.message,true);
  logAction('password','auth','self');toast('เปลี่ยนรหัสผ่านเรียบร้อย');
}

/* ============================================================
   หน้าสาธารณะ (ฟอร์มรายงาน TDAC)
   ============================================================ */
function kioskRowsHtml(){
  return ZONES.map((zone,i)=>'<tr class="zone-row"><td colspan="3"><div class="zone-head"><strong>'+zone.title+' · '+zone.ids[0]+'–'+zone.ids[zone.ids.length-1]+'</strong>'+
    '<button type="button" class="btn-imm" data-zone="'+i+'" data-state="" onclick="cycleImm(this)" title="กดสลับสถานะเจ้าหน้าที่ ตม. สำหรับทุกเครื่องในโซน">'+IMM_LABEL['']+'</button></div></td></tr>'+
    zone.ids.map(id=>'<tr class="krow" data-row="'+id+'"><td class="kid">'+id+'</td>'+
    '<td><div class="checks">'+
      SUBSYS.map(s=>'<button type="button" class="subchk" data-kiosk="'+id+'" data-type="'+s.t+'" data-state="wait" onclick="cycleSub(this)" title="กดสลับ: ⏳ ยังไม่ได้ตรวจ → ✓ พร้อมใช้งาน → ✘ ใช้งานไม่ได้"><span class="subl">'+s.l+'</span></button>').join('')+
      '<button type="button" class="btn-all" data-kiosk="'+id+'" onclick="kioskCheckAll(this)">Check All</button>'+
      '<button type="button" class="btn-pax" data-kiosk="'+id+'" data-state="" onclick="togglePax(this)" title="ผู้โดยสารกำลังใช้เครื่องนี้ → ระบบติ๊ก System และ Network เป็น ✓ ให้อัตโนมัติ เหลือ RustDesk เป็น ⏳ (ตรวจไม่ได้)">🧍 ผู้โดยสารใช้งานอยู่</button>'+
      '<input type="hidden" class="imm-val" data-kiosk="'+id+'" value="">'+
      '<input type="hidden" class="recheck-val" data-kiosk="'+id+'" data-type="recheck">'+
    '</div><fieldset class="speed-fields"><legend>Network speed test: '+speedProfile(id)+'</legend>'+['download','upload'].map(t=>'<label>'+(t==='download'?'↓ Download':'↑ Upload')+' (Mbps)<input type="number" min="0" max="100000" step="0.01" inputmode="decimal" data-kiosk="'+id+'" data-speed="'+t+'" placeholder="ยังไม่ทดสอบ" oninput="scheduleDraftSave()"></label>').join('')+'<div class="speed-note" aria-live="polite"></div></fieldset></td>'+
    '<td><textarea class="remark-input" data-kiosk="'+id+'" data-type="remark" maxlength="200" placeholder="ใส่รายละเอียด (จำเป็นหากยังไม่พร้อม)" oninput="autoGrow(this);this.classList.remove(\'invalidf\')"></textarea><div class="photo-box" data-kiosk="'+id+'"></div></td></tr>').join('')).join('');
}
/* ============================================================
   รูปภาพประกอบหมายเหตุ/ข้อเสนอแนะ (ถ่าย/แนบ → บีบขนาด → อัปขึ้น Supabase Storage)
   photoState เก็บ path ในบัคเก็ตต่อ "scope": IMM001..IMM020 | 'web-pc' | 'web-mobile' | 'issue'
   ============================================================ */
const PHOTO_BUCKET='report-photos',PHOTO_MAX=3,PHOTO_MAXDIM=1280,PHOTO_QUALITY=0.72;
let photoState={},photoReadonly=false;
// ไบต์รูปที่เพิ่งอัปโหลดในเซสชันนี้ (path -> {bytes,w,h}) — ใช้ฝังลง DOCX ตรง ๆ
// ไม่ต้องดึงกลับจาก Storage (กันรูปหายจาก CORS / เน็ตสะดุด / ไฟล์ยังไม่พร้อมให้อ่าน)
const photoBytes={};
// รูปเซสชันนี้แสดงจากไฟล์ในเครื่องทันที (path -> blob URL) ไม่ต้องรอโหลดกลับจาก Storage
const photoPreview={};
// รูปที่กำลังอัปโหลดอยู่ (scope -> [blob URL]) แสดงเป็นภาพจาง ๆ พร้อมวงหมุนในช่องหมายเหตุ
let photoPending={};
function photoCount(scope){return (photoState[scope]||[]).length+(photoPending[scope]||[]).length;}
function dropPreview(p){const u=photoPreview[p];if(u){try{URL.revokeObjectURL(u);}catch(_){}delete photoPreview[p];}}
function resetPhotos(){
  Object.keys(photoPreview).forEach(dropPreview);
  Object.keys(photoPending).forEach(s=>photoPending[s].forEach(u=>{try{URL.revokeObjectURL(u);}catch(_){}}));
  photoState={};photoPending={};
}
function photoUrl(path){if(!path)return '';if(/^https?:\/\//.test(path))return path;try{return sb.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;}catch(e){return '';}}
// รูปที่เพิ่งถ่าย/แนบในเซสชันนี้ใช้ไฟล์ในเครื่อง (ขึ้นทันที) ที่เหลือค่อยดึงจาก Storage
function photoSrc(path){return photoPreview[path]||photoUrl(path);}
function photoBox(scope,bodyId){
  if(/^IMM/.test(scope)){const b=$(bodyId);return b?b.querySelector('.photo-box[data-kiosk="'+scope+'"]'):null;}
  return $((/rd/.test(bodyId)?'rd':'pub')+'Photo-'+scope);
}
function loadImageFile(file){return new Promise((res,rej)=>{const u=URL.createObjectURL(file);const im=new Image();im.onload=()=>res(im);im.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('โหลดรูปไม่ได้'));};im.src=u;});}
async function compressImage(file){
  const im=await loadImageFile(file);
  let w=im.naturalWidth||im.width,h=im.naturalHeight||im.height;
  const scale=Math.min(1,PHOTO_MAXDIM/Math.max(w,h||1));
  w=Math.max(1,Math.round(w*scale));h=Math.max(1,Math.round(h*scale));
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;
  cv.getContext('2d').drawImage(im,0,0,w,h);
  const blob=await new Promise(r=>cv.toBlob(r,'image/jpeg',PHOTO_QUALITY));
  return {blob:blob||await (await fetch(cv.toDataURL('image/jpeg',PHOTO_QUALITY))).blob(),w,h};
}
function renderPhotos(scope,bodyId){
  const box=photoBox(scope,bodyId);if(!box)return;
  const arr=photoState[scope]||[],pend=photoPending[scope]||[];
  let h=arr.map((p,i)=>'<span class="photo-thumb"><img src="'+esc(photoSrc(p))+'" alt="รูป" onclick="window.open(this.src,\'_blank\')">'+(photoReadonly?'':'<button type="button" title="ลบรูป" onclick="removePhoto(\''+scope+'\','+i+',\''+bodyId+'\')">×</button>')+'</span>').join('');
  // รูปที่ยังอัปโหลดไม่เสร็จ — เห็นภาพทันที ไม่ต้องเดาว่ากดติดหรือยัง
  h+=pend.map(u=>'<span class="photo-thumb up"><img src="'+esc(u)+'" alt="กำลังอัปโหลด"><span class="photo-prog"></span></span>').join('');
  if(!photoReadonly&&arr.length+pend.length<PHOTO_MAX)h+=
    '<button type="button" class="photo-add" onclick="openCamera(\''+scope+'\',\''+bodyId+'\')"><span>📷 ถ่ายรูป</span></button>'+
    '<label class="photo-add"><input type="file" accept="image/*" hidden multiple onchange="handlePhotoPick(this,\''+scope+'\',\''+bodyId+'\')"><span>🖼️ แนบรูป</span></label>';
  if(photoReadonly&&!arr.length)h='<span class="mini" style="color:var(--muted)">— ไม่มีรูปแนบ —</span>';
  box.innerHTML=h;
}
function renderAllPhotos(bodyId){KIOSKS.forEach(id=>renderPhotos(id,bodyId));['web-pc','web-mobile','issue'].forEach(s=>renderPhotos(s,bodyId));}
async function handlePhotoPick(input,scope,bodyId){
  const files=Array.from(input.files||[]);input.value='';
  await addPhotos(files,scope,bodyId);
}
// เส้นทางเดียวของการเพิ่มรูป (ทั้งจากกล้องและจากไฟล์):
// โชว์ตัวอย่างในช่องหมายเหตุทันที → บีบขนาด → อัปขึ้น Storage → เปลี่ยนเป็นรูปจริง
async function addPhotos(files,scope,bodyId){
  if(!sb)return toast('ยังไม่ได้ตั้งค่า Supabase',true);
  if(!files.length)return;
  const arr=photoState[scope]||(photoState[scope]=[]);
  const pend=photoPending[scope]||(photoPending[scope]=[]);
  const datev=($('pubDate')&&$('pubDate').value)||($('rdDate')&&$('rdDate').value)||'nodate';
  for(const f of files){
    if(photoCount(scope)>=PHOTO_MAX){toast('แนบได้สูงสุด '+PHOTO_MAX+' รูปต่อช่อง',true);break;}
    if(!/^image\//.test(f.type||'')){toast('ไฟล์ต้องเป็นรูปภาพ',true);continue;}
    const ticket=URL.createObjectURL(f);
    pend.push(ticket);renderPhotos(scope,bodyId);   // เห็นรูปทันทีตั้งแต่ยังไม่อัปเสร็จ
    try{
      const {blob,w,h}=await compressImage(f);
      const path=datev+'/'+scope+'/'+Date.now()+'-'+Math.random().toString(36).slice(2,8)+'.jpg';
      const {error}=await sb.storage.from(PHOTO_BUCKET).upload(path,blob,{contentType:'image/jpeg',cacheControl:'3600',upsert:false});
      if(error){toast('อัปโหลดรูปไม่สำเร็จ: '+error.message,true);continue;}
      // เก็บไบต์ไว้ในหน่วยความจำด้วย เพื่อให้ DOCX ฝังรูปได้แน่นอนแม้ดึงกลับจาก Storage ไม่ได้
      try{photoBytes[path]={bytes:new Uint8Array(await blob.arrayBuffer()),w,h};}catch(_){}
      photoPreview[path]=URL.createObjectURL(blob);   // แสดงจากไฟล์ในเครื่อง ไม่ต้องรอ Storage
      arr.push(path);
    }catch(e){toast('ประมวลผลรูปไม่สำเร็จ: '+((e&&e.message)||e),true);
    }finally{
      const k=pend.indexOf(ticket);if(k>=0)pend.splice(k,1);
      try{URL.revokeObjectURL(ticket);}catch(_){}
      renderPhotos(scope,bodyId);
    }
  }
  renderPhotos(scope,bodyId);
  if(!/rd/.test(bodyId)&&typeof scheduleDraftSave==='function')scheduleDraftSave();
}
function removePhoto(scope,i,bodyId){
  const arr=photoState[scope];if(!arr)return;
  dropPreview(arr[i]);arr.splice(i,1);renderPhotos(scope,bodyId);
  if(!/rd/.test(bodyId)&&typeof scheduleDraftSave==='function')scheduleDraftSave();
}

/* ---------- กล้อง: กด 📷 แล้วถ่ายได้ทันที ----------
   มือถือ = เรียกแอปกล้องของเครื่องตรง ๆ (input capture) เชื่อถือได้ทุกรุ่น
            รวมถึงเบราว์เซอร์ในแอป Line/Facebook ที่มัก block getUserMedia
   เดสก์ท็อป = เปิดกล้องในหน้าเว็บ เพราะ input capture ถูกเมินบนเดสก์ท็อป
   ถ้าเปิดกล้องในหน้าเว็บไม่ได้ ตกกลับไปใช้แอปกล้องเสมอ ไม่ปล่อยให้กดแล้วเงียบ */
let camStream=null,camScope='',camBody='';
function isMobileUA(){
  return /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent||'')
    ||(navigator.maxTouchPoints>1&&window.matchMedia('(pointer:coarse)').matches);
}
// เปิดแอปกล้องของเครื่อง (หรือหน้าต่างเลือกไฟล์บนเครื่องที่ไม่มีกล้อง)
function nativeCamera(scope,bodyId){
  const inp=$('camFallback');
  if(!inp)return toast('เปิดกล้องไม่ได้ — ใช้ปุ่ม 🖼️ แนบรูป แทน',true);
  camScope=scope;camBody=bodyId;
  inp.value='';inp.click();
}
async function openCamera(scope,bodyId){
  camScope=scope;camBody=bodyId;
  const ov=$('cameraModal');
  const canStream=!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)&&window.isSecureContext;
  // มือถือใช้แอปกล้องเลย ได้ภาพเต็มความละเอียด + โฟกัส/แฟลชของกล้องเครื่อง
  if(!ov||isMobileUA()||!canStream)return nativeCamera(scope,bodyId);
  ov.classList.add('open');
  const hint=$('camHint'),shot=$('camShot');
  if(hint)hint.textContent='กำลังเปิดกล้อง...';
  if(shot)shot.disabled=true;
  try{
    // กล้องหลังก่อน (ใช้ถ่ายเครื่อง Kiosk) ถ้าไม่มีค่อยใช้ตัวที่เครื่องมี
    try{camStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920}},audio:false});}
    catch(_){camStream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});}
    const v=$('camVideo');v.srcObject=camStream;
    try{await v.play();}catch(_){}   // บางเบราว์เซอร์ reject play() แต่ภาพยังมา
    if(hint)hint.textContent='จัดภาพให้ชัด แล้วกด “ถ่ายภาพ”';
    if(shot)shot.disabled=false;
  }catch(e){
    closeCamera();
    const n=(e&&e.name)||'';
    if(n==='NotAllowedError')
      toast('ไม่ได้รับอนุญาตให้ใช้กล้อง — กดอนุญาตที่แถบเบราว์เซอร์ แล้วลองใหม่',true);
    else{
      // เปิดในหน้าเว็บไม่ได้ ก็เรียกแอปกล้องแทน ผู้ใช้ยังถ่ายได้อยู่
      toast('เปิดกล้องในหน้าเว็บไม่ได้ — เรียกกล้องของเครื่องแทน',true);
      nativeCamera(scope,bodyId);
    }
  }
}
function closeCamera(){
  const ov=$('cameraModal');if(ov)ov.classList.remove('open');
  const v=$('camVideo');if(v){try{v.pause();}catch(_){}v.srcObject=null;}
  if(camStream){camStream.getTracks().forEach(t=>{try{t.stop();}catch(_){}});camStream=null;}
}
// ภาพที่ได้จากแอปกล้องของเครื่อง
async function handleCamFallback(input){
  const files=Array.from(input.files||[]);input.value='';
  if(!files.length)return;                 // ผู้ใช้กดยกเลิกในแอปกล้อง
  await addPhotos(files,camScope,camBody);
}
async function snapPhoto(){
  const v=$('camVideo');if(!v||!v.videoWidth)return;
  const cv=document.createElement('canvas');
  cv.width=v.videoWidth;cv.height=v.videoHeight;
  cv.getContext('2d').drawImage(v,0,0,cv.width,cv.height);
  const blob=await new Promise(r=>cv.toBlob(r,'image/jpeg',0.92));
  const scope=camScope,bodyId=camBody;
  closeCamera();
  if(!blob)return toast('ถ่ายภาพไม่สำเร็จ ลองใหม่อีกครั้ง',true);
  const f=new File([blob],'camera-'+Date.now()+'.jpg',{type:'image/jpeg'});
  await addPhotos([f],scope,bodyId);
}
/* ---------- เจ้าหน้าที่ ตม. ประจำจุด ----------
   เก็บเป็น "บรรทัดแรกของหมายเหตุ" ของเครื่องนั้น ๆ (IMM001–IMM020)
   จึงไปอยู่ในรายงาน/ฐานข้อมูลเดิมได้ทันที ไม่ต้องเพิ่มคอลัมน์ใหม่
   หมายเหตุที่เก็บ = "มีเจ้าหน้าที่ ตม. ประจำจุด\n<ข้อความที่ผู้ตรวจพิมพ์>" */
function immSplit(remark){
  // บรรทัดนำหน้า (สูงสุด 2 บรรทัด): สถานะ ตม. ประจำจุด และ/หรือ "ผู้โดยสารใช้งานอยู่" — ที่เหลือคือข้อความของผู้ตรวจ
  const lines=String(remark||'').split('\n');let imm='',pax=false,i=0;
  for(;i<2&&i<lines.length;i++){
    const h=lines[i].trim(),k=Object.keys(IMM_REMARK).find(x=>IMM_REMARK[x]===h);
    if(k&&!imm)imm=k;else if(h===PAX_REMARK&&!pax)pax=true;else break;
  }
  return {imm,pax,text:lines.slice(i).join('\n')};
}
function immJoin(imm,text,pax){
  const t=String(text||'').trim(),head=[];
  if(IMM_REMARK[imm])head.push(IMM_REMARK[imm]);
  if(pax)head.push(PAX_REMARK);
  return head.concat(t?[t]:[]).join('\n');
}
// เครื่องที่ผู้โดยสารใช้งานอยู่จริง = มีบรรทัดนี้ และยังมีหัวข้อ ⏳ ค้าง (ตรวจครบแล้วไม่นับ)
function paxKiosks(arr){return (arr||[]).filter(k=>immSplit(k.remark).pax&&kioskWaitItems(k).length);}
// โซนที่ยังไม่ได้ระบุ "มี/ไม่มี ตม. ประจำจุด" (ว่าง หรือข้อมูลเดิมในโซนไม่ตรงกัน) — ต้องระบุครบทั้ง 4 โซนก่อนส่งรายงาน
function missingImmZones(kiosks){
  return ZONES.map((z,i)=>({i,z,s:zoneImmSummary(kiosks,z)})).filter(x=>x.s===''||x.s==='mixed');
}
function zoneImmSummary(kiosks,zone){
  const byId=new Map((kiosks||[]).map(k=>[k.kiosk_id,immSplit(k.remark).imm]));
  const states=zone.ids.map(id=>byId.get(id)||'');
  return states.every(s=>s===states[0])?states[0]:'mixed';
}
function setImm(body,id,state){
  const b=body&&body.querySelector('.imm-val[data-kiosk="'+id+'"]');if(!b)return;
  b.value=IMM_REMARK[state]?state:'';
}
function syncZoneImm(body,i){
  const zone=ZONES[i],btn=body.querySelector('.btn-imm[data-zone="'+i+'"]');if(!btn)return;
  const states=zone.ids.map(id=>body.querySelector('.imm-val[data-kiosk="'+id+'"]').value);
  const state=states.every(s=>s===states[0])?states[0]:'mixed';
  btn.dataset.state=state;btn.textContent=IMM_LABEL[state];
}
// กดสลับสถานะทั้งโซน; ข้อมูลเก่าที่ต่างกันจะคงเดิมจนกดเลือกใหม่
function cycleImm(btn){
  btn.classList.remove('invalidf');
  const order=['','yes','no'],cur=btn.dataset.state==='mixed'?'':(btn.dataset.state||''),next=order[(order.indexOf(cur)+1)%3];
  const body=btn.closest('tbody'),i=Number(btn.dataset.zone);
  ZONES[i].ids.forEach(id=>setImm(body,id,next));syncZoneImm(body,i);
  if(body&&body.id==='pubKioskBody')scheduleDraftSave();
}
// เวลาเริ่มตรวจ default ตามรอบ (IMP/D=10:00, IMP/N=22:00) · เวลาปัจจุบัน HH:MM จากนาฬิกาเครื่อง
function shiftStartTime(shift){const s=String(shift||'');return s.indexOf('IMP/D')>=0?'10:00':(s.indexOf('IMP/N')>=0?'22:00':'');}
function nowHM(){const d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');}
// เวลาตรวจรายเครื่องเลิกใช้แล้ว (เจ้าหน้าที่มักกรอกครั้งเดียวทั้งรอบ) — เหลือช่อง hidden เพื่อเก็บค่าเดิมของรายงานเก่าไว้ ไม่ให้หายเมื่อกดบันทึกแก้ไข
function setRecheck(body,id,val){const inp=body.querySelector('.recheck-val[data-kiosk="'+id+'"]');if(inp)inp.value=val||'';}
// ปุ่ม "ใช้เวลาปัจจุบัน" ของช่อง ตรวจเสร็จเวลา (อยู่เหนือปุ่มส่งรายงาน)
function setEndNow(){const e=$('pubEnd');if(!e)return;e.value=nowHM();e.classList.remove('invalidf');scheduleDraftSave();}
// เวลาตรวจเสร็จที่ใช้บันทึก: ค่าที่กรอก ถ้าว่างใช้เวลาปัจจุบัน
function endTimeOrNow(v){return String(v||'').trim()||nowHM();}
function autoGrow(el){el.style.height='auto';el.style.height=el.scrollHeight+'px';}
function initPublicForm(){
  bindTime24($('pubForm'));
  const body=$('pubKioskBody');if(body&&!body.children.length)body.innerHTML=kioskRowsHtml();
  if(!$('pubDate').value)calSetDate(new Date());
  updatePubSummary();
  hookDraftInputs();
  photoReadonly=false;resetPhotos();renderAllPhotos('pubKioskBody');
  // การกู้ร่าง (auto-restore) ย้ายไปทำหลัง loadPublicOfficers() เสร็จ (ดู restoreDraftAfterLoad)
  // เพื่อให้ dropdown รายชื่อเจ้าหน้าที่โหลดก่อน ค่า officer/อีเมลจึงติดถูกต้อง
}
// กู้ข้อมูลที่กรอกค้างไว้อัตโนมัติเมื่อเปิด/รีเฟรชหน้า — กันข้อมูลหายตอนเผลอกดรีเฟรชระหว่างตรวจ
// เว้นช่อง "ตรวจเสร็จเวลา" (pubEnd) ให้กรอกใหม่ทุกครั้ง เพราะเป็นเวลาที่ตรวจจบจริง
function restoreDraftAfterLoad(){
  if(editCtx)return;
  const d=readDraft();if(!draftHasProgress(d))return;
  applyDraft(d);
  if($('pubEnd'))$('pubEnd').value='';
  showResumeBar(d);
}
/* ---------- ร่างในเครื่อง (localStorage) — ให้ผู้บันทึกกลับมากรอกต่อ/ตรวจซ้ำรายการเดิมได้ ----------
   ใช้ได้เพราะเป็นคนเดิม+เบราว์เซอร์เดิม: จำสถานะฟอร์มไว้ ปิด/เปิดใหม่แล้ว "ทำต่อ" ได้ */
const DRAFT_KEY='tdac_draft_v1';let draftT;
function scheduleDraftSave(){if(editCtx)return;hideResumeBar();clearTimeout(draftT);draftT=setTimeout(saveDraft,400);}
function saveDraft(){
  if(editCtx)return;
  try{
    if(!$('pubKioskBody')||!$('pubKioskBody').children.length)return;
    const d={v:APP_VERSION,savedAt:new Date().toISOString(),
      date:($('pubDate')&&$('pubDate').value)||'',shift:($('pubShift')&&$('pubShift').value)||'',officer:($('pubOfficer')&&$('pubOfficer').value)||'',
      email:($('pubEmail')&&$('pubEmail').value)||'',issue:($('pubIssue')&&$('pubIssue').value)||'',
      inspectStart:($('pubStart')&&$('pubStart').value)||'',inspectEnd:($('pubEnd')&&$('pubEnd').value)||'',
      webPc:!!($('pubWebPc')&&$('pubWebPc').checked),webPcRemark:($('pubWebPcRemark')&&$('pubWebPcRemark').value)||'',
      webMobile:!!($('pubWebMobile')&&$('pubWebMobile').checked),webMobileRemark:($('pubWebMobileRemark')&&$('pubWebMobileRemark').value)||'',
      issuePhotos:(photoState.issue||[]).slice(),webPcPhotos:(photoState['web-pc']||[]).slice(),webMobilePhotos:(photoState['web-mobile']||[]).slice(),
      kiosks:readKiosks('pubKioskBody')};
    localStorage.setItem(DRAFT_KEY,JSON.stringify(d));
  }catch(e){}
}
function readDraft(){try{const s=localStorage.getItem(DRAFT_KEY);return s?JSON.parse(s):null;}catch(e){return null;}}
function clearDraft(){try{localStorage.removeItem(DRAFT_KEY);}catch(e){}hideResumeBar();}
function draftHasProgress(d){
  if(!d)return false;
  if((d.officer||'').trim()||(d.issue||'').trim()||(d.webPcRemark||'').trim()||(d.webMobileRemark||'').trim()||d.webPc||d.webMobile)return true;
  return (d.kiosks||[]).some(kioskTouched);
}
function hookDraftInputs(){
  ['pubShift','pubOfficer','pubEmail','pubIssue','pubStart','pubEnd','pubWebPcRemark','pubWebMobileRemark'].forEach(id=>{const el=$(id);if(el&&!el._dh){el._dh=1;el.addEventListener('input',scheduleDraftSave);el.addEventListener('change',scheduleDraftSave);}});
  const kb=$('pubKioskBody');if(kb&&!kb._dh){kb._dh=1;kb.addEventListener('input',scheduleDraftSave);}
}
// เลือกรอบ → เติมเวลาเริ่มตรวจ default (10:00/22:00) ถ้ายังว่าง
function onPubShiftChange(){const st=$('pubStart');if(st&&!st.value)st.value=shiftStartTime($('pubShift').value);scheduleDraftSave();}
function applyDraft(d){
  if(!d)return;
  const dd=parseDate(d.date);if(dd)calSetDate(dd);
  if($('pubShift'))$('pubShift').value=d.shift||'';
  if($('pubOfficer'))$('pubOfficer').value=d.officer||'';
  if($('pubEmail'))$('pubEmail').value=d.email||'';
  if($('pubStart'))$('pubStart').value=d.inspectStart||'';
  if($('pubEnd'))$('pubEnd').value=d.inspectEnd||'';
  if($('pubIssue')){$('pubIssue').value=d.issue||'';if($('pubIssueCount'))$('pubIssueCount').textContent=String((d.issue||'').length);}
  if($('pubWebPc')){$('pubWebPc').checked=!!d.webPc;webLbl($('pubWebPc'));}
  if($('pubWebPcRemark')){$('pubWebPcRemark').value=d.webPcRemark||'';autoGrow($('pubWebPcRemark'));}
  if($('pubWebMobile')){$('pubWebMobile').checked=!!d.webMobile;webLbl($('pubWebMobile'));}
  if($('pubWebMobileRemark')){$('pubWebMobileRemark').value=d.webMobileRemark||'';autoGrow($('pubWebMobileRemark'));}
  photoState.issue=(d.issuePhotos||[]).slice();photoState['web-pc']=(d.webPcPhotos||[]).slice();photoState['web-mobile']=(d.webMobilePhotos||[]).slice();
  setKiosks('pubKioskBody',d.kiosks||[]);
  renderPhotos('issue','pubKioskBody');renderPhotos('web-pc','pubKioskBody');renderPhotos('web-mobile','pubKioskBody');
  updatePubSummary();
}
function showResumeBar(d){
  const bar=$('pubResumeBar');if(!bar)return;
  const cnt=(d.kiosks||[]).reduce((a,k)=>a+kioskWaitItems(k).length,0);
  bar.innerHTML='<span>↩️ กู้ข้อมูลที่กรอกค้างไว้ให้อัตโนมัติแล้ว'+(d.date?' — '+ddmmyyyy(d.date):'')+(d.shift?' · '+esc(d.shift):'')+(cnt?' · ⏳ ยังไม่ได้ตรวจ '+cnt+' รายการ':'')+' · ตรวจต่อได้เลย (ช่อง “ตรวจเสร็จเวลา” เว้นไว้ให้กรอกใหม่)</span>'+
    '<span class="resume-actions"><button type="button" class="btn" onclick="discardDraft()">เริ่มรายงานใหม่ (ล้างข้อมูล)</button></span>';
  bar.style.display='flex';
}
function hideResumeBar(){const b=$('pubResumeBar');if(b)b.style.display='none';}
function resumeDraft(){const d=readDraft();if(d){applyDraft(d);toast('โหลดรายการที่ค้างไว้แล้ว');}hideResumeBar();}
function discardDraft(){if(!confirm('เริ่มรายงานใหม่? ข้อมูลที่บันทึกค้างไว้จะถูกล้าง'))return;clearDraft();resetPublic();}
/* ---------- ปุ่ม "เคลียร์ข้อมูลก่อนหน้า" — ให้กะถัดไปเริ่มกรอกจากฟอร์มเปล่า ----------
   ล้างทั้งฟอร์ม + ร่างใน localStorage + รูปที่แนบไว้ แต่ไม่แตะรายงานที่ส่งเข้าระบบไปแล้ว */
function summarizeFormFilled(){
  const n=[],g=id=>($(id)&&$(id).value||'').trim();
  if(g('pubShift'))n.push('รอบการตรวจสอบ');
  if(g('pubOfficer'))n.push('ชื่อเจ้าหน้าที่');
  if(g('pubStart')||g('pubEnd'))n.push('เวลาตรวจ');
  if(g('pubIssue'))n.push('ปัญหา/ข้อเสนอแนะ');
  const ks=readKiosks('pubKioskBody')||[];
  const kn=ks.filter(kioskTouched).length;
  if(kn)n.push('Kiosk ที่กรอกแล้ว '+kn+' เครื่อง');
  if(($('pubWebPc')&&$('pubWebPc').checked)||($('pubWebMobile')&&$('pubWebMobile').checked)||g('pubWebPcRemark')||g('pubWebMobileRemark'))n.push('Website / Mobile');
  const pn=Object.keys(photoState||{}).reduce((a,s)=>a+((photoState[s]||[]).length),0);
  if(pn)n.push('รูปที่แนบ '+pn+' รูป');
  return n;
}
function clearPrevShift(){
  const n=summarizeFormFilled();
  if(!n.length){toast('ฟอร์มยังว่างอยู่ ไม่มีข้อมูลต้องเคลียร์');return;}
  if(!confirm('เคลียร์ข้อมูลของกะก่อนหน้าทั้งหมด เพื่อให้กะถัดไปเริ่มกรอกใหม่?\n\nข้อมูลที่จะถูกล้าง:\n· '+n.join('\n· ')+'\n\nหมายเหตุ: รายงานที่กด “ส่งรายงาน” เข้าระบบไปแล้วจะไม่ถูกลบ'))return;
  resetPublic();   // ล้างฟอร์ม + ร่าง + รูป และตั้งวันที่เป็นวันนี้
  toast('เคลียร์ข้อมูลก่อนหน้าแล้ว — เริ่มกรอกรอบใหม่ได้เลย');
}
// จากหน้าขอบคุณ: กลับไปแก้/ตรวจเพิ่มรอบเดิม (โหลดข้อมูลที่เพิ่งส่ง กลับมาแก้ แล้วส่งซ้ำ = อัปเดตรายการเดิม)
function editThisRound(){if(editCtx){$('pubThanks').classList.add('hidden');$('pubForm').style.display='flex';window.scrollTo(0,0);return;}const d=readDraft();$('pubThanks').classList.add('hidden');$('pubForm').style.display='flex';if(d)applyDraft(d);hideResumeBar();window.scrollTo(0,0);}
// ---------- ปฏิทินกำหนดเอง (แสดง DD/MM/YYYY ทุกเบราว์เซอร์) ----------
const CAL_DOW=['อา','จ','อ','พ','พฤ','ศ','ส'];
let calView=new Date(),calSel=null;
function pad2(n){return String(n).padStart(2,'0');}
function isoOf(d){return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());}
function ddmmyyyy(iso){const a=String(iso||'').split('-');return a.length===3?(a[2]+'/'+a[1]+'/'+a[0]):'';}
function calSetDate(d){
  calSel=new Date(d.getFullYear(),d.getMonth(),d.getDate());calView=new Date(calSel);
  $('pubDate').value=isoOf(calSel);
  const t=$('pubDateText');if(t){t.textContent=ddmmyyyy($('pubDate').value);t.classList.remove('ph');}
  if($('pubDateBtn'))$('pubDateBtn').classList.remove('invalidf');
  updatePubDateLabel();
}
function calToggle(e){if(e)e.stopPropagation();const p=$('calPop');if(!p)return;if(p.classList.toggle('show'))calRender();}
function calClose(){const p=$('calPop');if(p)p.classList.remove('show');}
function calShift(d){calView=new Date(calView.getFullYear(),calView.getMonth()+d,1);calRender();}
function calRender(){
  const y=calView.getFullYear(),m=calView.getMonth();
  $('calMY').textContent=THAI_MONTHS[m]+' '+(y+543);
  const first=new Date(y,m,1).getDay(),days=new Date(y,m+1,0).getDate(),todayIso=isoOf(new Date());
  let h=CAL_DOW.map(d=>'<div class="cal-dow">'+d+'</div>').join('');
  for(let i=0;i<first;i++)h+='<div></div>';
  for(let dd=1;dd<=days;dd++){const iso=y+'-'+pad2(m+1)+'-'+pad2(dd);
    h+='<div class="cal-day'+(iso===todayIso?' today':'')+(calSel&&iso===isoOf(calSel)?' sel':'')+'" onclick="calPick('+y+','+m+','+dd+')">'+dd+'</div>';}
  $('calGrid').innerHTML=h;
}
function calPick(y,m,d){calSetDate(new Date(y,m,d));calClose();if(typeof scheduleDraftSave==='function')scheduleDraftSave();}
document.addEventListener('click',function(e){const w=$('pubDateWrap');if(w&&!w.contains(e.target))calClose();});
// แสดงวันที่ที่เลือกเป็นรูปแบบ DD/MM/YYYY (เช่น 28/06/2026)
function updatePubDateLabel(){
  const el=$('pubDateFmt');if(!el)return;const v=($('pubDate').value||'');
  el.textContent=v?('📅 '+ddmmyyyy(v)):'';
}
// คู่มือการใช้งาน (โหลด guide.html ใน iframe เมื่อเปิดครั้งแรก)
function openGuide(){const f=$('guideFrame');if(f&&!f.getAttribute('src'))f.setAttribute('src','guide.html?v='+APP_VERSION);$('guideModal').classList.add('open');}
function closeGuide(){$('guideModal').classList.remove('open');}
// ปุ่ม Website 2 สถานะ: ✓ Ready (เขียว) / ✘ Not Ready (แดง) — Not Ready ต้องใส่ Remark เสมอ
function webLbl(cb){const l=cb.closest('.chk'),s=l&&l.querySelector('span');if(l){l.classList.toggle('on',!!cb.checked);l.classList.toggle('off',!cb.checked);}if(s)s.textContent=cb.checked?'✓ Ready':'✘ Not Ready';}
function togglePubWeb(cb,lblId){webLbl(cb);if(cb.checked){const r=$(lblId==='lblWebPc'?'pubWebPcRemark':'pubWebMobileRemark');if(r)r.classList.remove('invalidf');}updatePubSummary();scheduleDraftSave();}
// รายการย่อยของแถว (ปุ่ม tri-state) + สถานะปัจจุบัน
function subChips(body,id){return SUBSYS.map(s=>body.querySelector('.subchk[data-kiosk="'+id+'"][data-type="'+s.t+'"]'));}
function subStateEl(body,id,t){const b=body.querySelector('.subchk[data-kiosk="'+id+'"][data-type="'+t+'"]');return b?(b.dataset.state||'no'):'no';}
/* กดสลับสถานะรายการย่อย: ⏳ ยังไม่ได้ตรวจ → ✓ พร้อมใช้งาน → ✘ ใช้งานไม่ได้ → ⏳
   ⏳ คือค่าตั้งต้นของทุกหัวข้อ = "ยังไม่ได้ตรวจ" ไม่ถูกนับทั้งตัวตั้งและตัวหาร
   ✘ คือ "ตรวจแล้วใช้งานไม่ได้" เท่านั้น */
function cycleSub(btn){
  const order=['wait','ok','no'],cur=btn.dataset.state||'wait',next=order[(order.indexOf(cur)+1)%3];
  btn.dataset.state=next;
  const body=btn.closest('tbody'),id=btn.dataset.kiosk;
  // ทุกครั้งที่กดสลับ → อัปเดตเวลาตรวจล่าสุดของเครื่องนี้เป็นเวลาปัจจุบัน (เดิมลงครั้งแรกครั้งเดียวแล้วค้าง)
  syncRowBtn(body,id);
  if(!subChips(body,id).some(b=>b&&b.dataset.state==='no')){const r=body.querySelector('textarea[data-kiosk="'+id+'"][data-type="remark"]');if(r)r.classList.remove('invalidf');}
  if(body.id==='pubKioskBody'){updatePubSummary();scheduleDraftSave();}
}
/* ปุ่ม "ผู้โดยสารใช้งานอยู่" = เครื่องใช้งานได้ปกติ (ผู้โดยสารกำลังใช้ได้) แต่ตรวจ RustDesk ไม่ได้
   กดเปิด → ติ๊ก System และ Network เป็น ✓ ให้อัตโนมัติ (เฉพาะที่ยัง ⏳ — ไม่ทับที่ผู้ตรวจกด ✘ ไว้) เหลือ RustDesk เป็น ⏳
   กดปิด → คืน System/Network ที่ระบบติ๊กให้กลับเป็น ⏳ (เฉพาะที่ยังเป็น ✓ อยู่) */
function paxChip(body,id,t){return body.querySelector('.subchk[data-kiosk="'+id+'"][data-type="'+t+'"]');}
function togglePax(btn){
  const body=btn.closest('tbody'),id=btn.dataset.kiosk;
  if(btn.dataset.state==='on'){
    (btn.dataset.auto||'').split(',').filter(Boolean).forEach(t=>{const c=paxChip(body,id,t);if(c&&c.dataset.state==='ok')c.dataset.state='wait';});
    btn.dataset.auto='';btn.dataset.state='';
  }else{
    const rd=paxChip(body,id,'rustdesk');
    if(!rd||rd.dataset.state!=='wait')return toast('RustDesk ของเครื่องนี้ตรวจแล้ว — ปุ่มนี้ใช้เมื่อผู้โดยสารใช้เครื่องอยู่จึงยังตรวจ RustDesk ไม่ได้ (ให้ปล่อย RustDesk เป็น ⏳)',true);
    const auto=[];
    ['system','network'].forEach(t=>{const c=paxChip(body,id,t);if(c&&c.dataset.state==='wait'){c.dataset.state='ok';auto.push(t);}});
    btn.dataset.auto=auto.join(',');btn.dataset.state='on';
  }
  syncRowBtn(body,id);
  if(body.id==='pubKioskBody'){updatePubSummary();scheduleDraftSave();}
}
function setPax(body,id,on){const b=body.querySelector('.btn-pax[data-kiosk="'+id+'"]');if(b)b.dataset.state=on?'on':'';}
function syncSpeedAvailability(body,id,inUse){
  const box=body.querySelector('tr[data-row="'+id+'"] .speed-fields');if(!box)return;
  box.classList.toggle('speed-disabled',inUse);
  box.querySelectorAll('[data-speed]').forEach(e=>{e.disabled=inUse;if(inUse)e.value='';});
  const note=box.querySelector('.speed-note');if(note)note.textContent=inUse?'ผู้โดยสารใช้งานอยู่ — ไม่ต้องทดสอบความเร็ว':'';
}
function syncRowBtn(body,id){
  const chips=subChips(body,id),btn=body.querySelector('.btn-all[data-kiosk="'+id+'"]');
  const allOk=chips.every(b=>b&&b.dataset.state==='ok'),anyWait=chips.some(b=>b&&b.dataset.state==='wait'),anyNo=chips.some(b=>b&&b.dataset.state==='no');
  // ตรวจครบทุกหัวข้อแล้ว → ล้างสถานะ "ผู้โดยสารใช้งานอยู่" อัตโนมัติ
  const pb=body.querySelector('.btn-pax[data-kiosk="'+id+'"]');if(pb&&!anyWait)pb.dataset.state='';
  syncSpeedAvailability(body,id,!!pb&&pb.dataset.state==='on');
  if(btn){btn.classList.toggle('all-checked',allOk);btn.textContent=allOk?'✔ All Ready':'Check All';}
  const tr=body.querySelector('tr[data-row="'+id+'"]');
  if(tr){tr.classList.toggle('ready',allOk);tr.classList.toggle('wait',!allOk&&anyWait&&!anyNo);tr.classList.toggle('pax',!!pb&&pb.dataset.state==='on');}
}
// กด Check All = ✓ ทั้งแถว · กดซ้ำ = กลับไป ⏳ ทั้งแถว (ยังไม่ได้ตรวจ)
function kioskCheckAll(btn){
  const body=btn.closest('tbody'),id=btn.dataset.kiosk,chips=subChips(body,id);
  const allOk=chips.every(b=>b&&b.dataset.state==='ok');
  chips.forEach(b=>{if(b)b.dataset.state=allOk?'wait':'ok';});
  syncRowBtn(body,id);if(body.id==='pubKioskBody'){updatePubSummary();scheduleDraftSave();}
}
// ponytail: speed results stored in the existing remark, avoiding a database migration; use dedicated columns if analytics need them.
function speedJoin(text,id,download,upload,profile){
  const valid=v=>v===''||(/^\d+(\.\d{1,2})?$/.test(v)&&Number(v)<=100000);
  if(!valid(download)||!valid(upload))throw new Error('ความเร็วต้องเป็นตัวเลข 0–100000 Mbps ทศนิยมไม่เกิน 2 ตำแหน่ง');
  return text+((download||upload)?'\n- [Network speed test | '+(profile||speedProfile(id))+' | Download '+(download||'—')+' Mbps | Upload '+(upload||'—')+' Mbps]':'');
}
function speedSplit(text){
  const s=String(text||''),m=/(?:^|\n)(?:- )?\[(?:Network speed test \| ([^\]|]+) \||Wi-Fi AOT TDAC \|) Download ([\d.]+|—) Mbps \| Upload ([\d.]+|—) Mbps\]$/.exec(s);
  return m?{text:s.slice(0,m.index),profile:m[1]||'Wi-Fi AOT TDAC',download:m[2]==='—'?'':m[2],upload:m[3]==='—'?'':m[3]}:{text:s,profile:'',download:'',upload:''};
}
function speedInput(body,id,t){return body.querySelector('input[data-kiosk="'+id+'"][data-speed="'+t+'"]');}
function validateSpeedFields(body){
  const bad=Array.from(body.querySelectorAll('[data-speed]')).find(e=>!e.checkValidity());
  if(!bad)return true;bad.reportValidity();bad.focus();toast('กรุณากรอกความเร็วเป็นตัวเลขที่ถูกต้อง (Mbps)',true);return false;
}
function readKiosks(bodyId){
  const body=$(bodyId);return KIOSKS.map(id=>{
    const rc=body.querySelector('.recheck-val[data-kiosk="'+id+'"]');
    const st=t=>subStateEl(body,id,t);
    const wait=SUBSYS.filter(s=>st(s.t)==='wait').map(s=>s.t);
    const rem=(body.querySelector('textarea[data-kiosk="'+id+'"][data-type="remark"]')||{}).value||'';
    // สถานะเจ้าหน้าที่ ตม. ประจำจุด → เก็บเป็นบรรทัดแรกของหมายเหตุเครื่องนั้น
    const imm=(body.querySelector('.imm-val[data-kiosk="'+id+'"]')||{}).value||'';
    const pax=((body.querySelector('.btn-pax[data-kiosk="'+id+'"]')||{}).dataset||{}).state==='on'&&wait.length>0;
    return {kiosk_id:id,
      system_ready:st('system')==='ok',rustdesk_ready:st('rustdesk')==='ok',network_ready:st('network')==='ok',
      occupied:wait.length===SUBSYS.length,   // คงคอลัมน์เดิมไว้: ⏳ ครบทุกหัวข้อ = ยังไม่ได้ตรวจเครื่องนี้เลย
      recheck_at:(rc&&rc.value.trim())||null,recheck_items:wait,
      remark:immJoin(imm,speedJoin(rem,id,(speedInput(body,id,'download')||{}).value||'',(speedInput(body,id,'upload')||{}).value||'',((speedInput(body,id,'download')||{}).dataset||{}).profile||''),pax)||null,remark_photos:(photoState[id]||[]).slice()};
  });
}
function setKiosks(bodyId,arr){
  const body=$(bodyId),map={};(arr||[]).forEach(k=>map[k.kiosk_id]=k);
  KIOSKS.forEach(id=>{const k=map[id]||{};
    SUBSYS.forEach(s=>{const b=body.querySelector('.subchk[data-kiosk="'+id+'"][data-type="'+s.t+'"]');if(b)b.dataset.state=subStateOf(k,s.t);});
    // แยก "มี/ไม่มี ตม. ประจำจุด" ออกจากบรรทัดแรกของหมายเหตุ กลับไปเป็นปุ่ม + ข้อความ
    const sp=immSplit(k.remark);
    setImm(body,id,sp.imm);setPax(body,id,sp.pax);
    const speed=speedSplit(sp.text);
    const r=body.querySelector('textarea[data-kiosk="'+id+'"][data-type="remark"]');if(r)r.value=speed.text||'';
    ['download','upload'].forEach(t=>{const e=speedInput(body,id,t);if(e){e.value=speed[t];e.dataset.profile=speed.profile||'';}});
    setRecheck(body,id,k.recheck_at||'');
    photoState[id]=(k.remark_photos||[]).slice();renderPhotos(id,bodyId);
    syncRowBtn(body,id);
  });
  ZONES.forEach((_,i)=>syncZoneImm(body,i));
}
/* ---- สถานะรายหัวข้อจากออบเจ็กต์ kiosk (บูลีน + recheck_items) ----
   ⏳ wait = ยังไม่ได้ตรวจ (เช่น RustDesk ตอนผู้โดยสารใช้เครื่องอยู่) — ไม่นับทั้งตัวตั้งและตัวหาร
   ✓ ok   = ตรวจแล้วพร้อมใช้งาน
   ✘ no   = ตรวจแล้วใช้งานไม่ได้ */
// แถวเก่าที่บันทึกตอนยังมีปุ่ม "ไม่ว่าง" (บูลีน false ทั้ง 3 + recheck_items ว่าง) = ยังไม่ได้ตรวจ ไม่ใช่เสีย
function isLegacyOccupied(k){
  return !!k.occupied&&!((k.recheck_items||[]).length)&&!k.system_ready&&!k.rustdesk_ready&&!k.network_ready;
}
function subStateOf(k,type){
  if(isLegacyOccupied(k))return 'wait';
  if((k.recheck_items||[]).indexOf(type)>=0)return 'wait';
  return k[type+'_ready']?'ok':'no';
}
function subStatesOf(k){return SUBSYS.map(s=>subStateOf(k,s.t));}
function kioskWaitItems(k){return SUBSYS.filter(s=>subStateOf(k,s.t)==='wait').map(s=>s.t);}
function waitLabels(k){const set=new Set(kioskWaitItems(k));return SUBSYS.filter(s=>set.has(s.t)).map(s=>s.l);}
// จัดประเภทเครื่อง: 'occupied'(ยังไม่ได้ตรวจเลยสักรายการ) | 'notready'(มีรายการเสีย) | 'usable_wait'(ใช้งานได้ รอตรวจบางรายการ) | 'ready'(ตรวจครบ)
/* นิยาม "เครื่องไม่พร้อมใช้งาน (Not Ready)" = System หรือ Network เป็น ✘ เท่านั้น
   RustDesk ✘ (remote เข้าไม่ได้) ไม่ถือว่าเครื่องใช้งานไม่ได้ — ผู้โดยสารยังใช้เครื่องได้ → นับ % ของ RustDesk แยกต่างหาก */
const CORE_SUBS=['system','network'];
function isNotReadyStates(st){return SUBSYS.some((s,i)=>CORE_SUBS.indexOf(s.t)>=0&&st[i]==='no');}
function rustdeskDown(k){return subStateOf(k,'rustdesk')==='no';}
function kioskClass(k){
  const st=subStatesOf(k);
  if(isNotReadyStates(st))return 'notready';
  if(st.every(s=>s==='wait'))return 'occupied';
  if(st.some(s=>s==='wait'))return 'usable_wait';
  return 'ready';
}
// เครื่องนี้ "ถูกแตะ" แล้วหรือยัง — ใช้ตัดสินว่ามีข้อมูลค้างในร่าง (⏳ ล้วน + ไม่มีหมายเหตุ = ยังไม่ได้กรอก)
function kioskTouched(k){return !!k&&(subStatesOf(k).some(s=>s!=='wait')||!!(k.remark||'').trim()||!!(k.remark_photos||[]).length);}
// เครื่อง "พร้อมใช้งาน" = ไม่มีรายการเสีย และตรวจได้อย่างน้อย 1 รายการ (รวมเครื่องที่ยังรอตรวจบางรายการ — ตามนโยบายนับเป็นใช้งานได้)
function kioskReadyCount(arr){return (arr||[]).filter(k=>{const c=kioskClass(k);return c==='ready'||c==='usable_wait';}).length;}
function kioskPendingCount(arr){return (arr||[]).filter(k=>kioskClass(k)==='occupied').length;}
/* สรุปตัวเลขความพร้อม
   per[]        % รายหัวข้อ          = เครื่องที่หัวข้อนั้นผ่าน / เครื่องที่ "ตรวจหัวข้อนั้นได้"  ← ตัวหารแยกรายหัวข้อ
   pct          ความพร้อมใช้งาน      = เครื่องที่ไม่มีหัวข้อเสีย / เครื่องทั้งหมด
   coveragePct  ความครบถ้วนการตรวจ   = หัวข้อที่ตรวจได้ / หัวข้อทั้งหมด (20 เครื่อง × 3 ระบบ)
   checkedPct   ผ่านเฉพาะที่ตรวจได้   = หัวข้อที่ผ่าน / หัวข้อที่ตรวจได้
   ทุกตัวตัด ⏳ ออกจากตัวหาร — เครื่องที่ยังตรวจหัวข้อนั้นไม่ได้ ไม่ถ่วง % ของหัวข้อนั้น */
function readinessStats(arr,total){
  const t=total||KIOSK_COUNT;let full=0,wait=0,fail=0,occ=0,rdDown=0,itemsOk=0,itemsWait=0,itemsNo=0;
  const per=SUBSYS.map(s=>({t:s.t,l:s.l,ok:0,no:0,wait:0}));
  (arr||[]).forEach(k=>{
    if(rustdeskDown(k))rdDown++;
    const c=kioskClass(k);if(c==='ready')full++;else if(c==='usable_wait')wait++;else if(c==='notready')fail++;else occ++;
    subStatesOf(k).forEach((s,i)=>{
      if(s==='ok'){itemsOk++;per[i].ok++;}else if(s==='wait'){itemsWait++;per[i].wait++;}else{itemsNo++;per[i].no++;}
    });
  });
  // หัวข้อที่ยังไม่ได้กรอกเลย (แถวหายไปจาก arr) นับเป็น ⏳ เพื่อให้ตัวหารรวมเท่ากับ 20 เครื่องเสมอ
  const missing=Math.max(0,t-(arr||[]).length);
  if(missing){occ+=missing;itemsWait+=missing*SUBSYS.length;per.forEach(p=>p.wait+=missing);}
  per.forEach(p=>{p.checked=p.ok+p.no;p.total=t;p.pct=p.checked>0?Math.round(p.ok/p.checked*100):null;});
  const usable=full+wait,checked=t-occ;
  const itemsTotal=t*SUBSYS.length,itemsChecked=Math.max(0,itemsTotal-itemsWait);
  return {full,wait,usable,ready:usable,notReady:fail,occupied:occ,pending:occ,
    needRecheck:occ+wait,checked,per,pax:paxKiosks(arr).length,rdDown,
    itemsTotal,itemsChecked,itemsOk,itemsWait,itemsNo,
    pct:t?Math.round(usable/t*100):0,
    coveragePct:itemsTotal?Math.round(itemsChecked/itemsTotal*100):null,
    checkedPct:itemsChecked>0?Math.round(itemsOk/itemsChecked*100):null};
}
// การ์ด "ยังไม่ได้ตรวจ" — แจกแจงจำนวนแยกรายหัวข้อให้อ่านง่ายทันที แทนที่จะรวมเป็นตัวเลขเดียว
function waitBreakdownText(per,pax){
  const items=(per||[]).filter(p=>p.wait);
  const base=items.length?items.map(p=>p.l+' '+p.wait).join(' · '):'ตรวจครบทุกรายการ';
  return pax?base+'\n🧍 ผู้โดยสารใช้งานอยู่ '+pax+' เครื่อง':base;
}
function updatePubSummary(){
  const ks=readKiosks('pubKioskBody'),s=readinessStats(ks,KIOSK_COUNT);
  const setChip=(id,txt,tip)=>{const e=$(id);if(!e)return;e.textContent=txt;const c=e.closest('.sumchip');if(c)c.title=tip||'';};
  const setSub=(id,txt)=>{const e=$(id);if(e)e.textContent=txt;};
  // การ์ดรายหัวข้อ — ตัวหาร = เครื่องที่ตรวจหัวข้อนั้นได้ (ตัด ⏳ ออก) เช่น RustDesk 19/19 เมื่อมี 1 เครื่องยังไม่ได้ตรวจ
  s.per.forEach(p=>{
    const key=p.t.charAt(0).toUpperCase()+p.t.slice(1);
    setChip('pubChipPct'+key,(p.pct==null?'—':p.pct+'%'),
      p.l+': ผ่าน '+p.ok+' · ใช้งานไม่ได้ '+p.no+' · ยังไม่ได้ตรวจ '+p.wait+' (จาก '+p.total+' เครื่อง)');
    setSub('pubChipSub'+key,p.ok+'/'+p.checked+' ตรวจได้'+(p.wait?(' · ⏳'+p.wait):''));
  });
  setChip('pubChipRecheck',s.itemsWait,'รายการที่ยังไม่ได้ตรวจ '+s.itemsWait+' รายการ (ใน '+s.needRecheck+' เครื่อง)');
  setSub('pubChipRecheckSub',waitBreakdownText(s.per,s.pax));
  setChip('pubChipPctCoverage',(s.coveragePct==null?'—':s.coveragePct+'%'),s.itemsChecked+' / '+s.itemsTotal+' รายการ');
  setSub('pubChipCoverageSub',s.itemsChecked+'/'+s.itemsTotal+' รายการ');
  setChip('pubChipReady',s.usable,'พร้อมใช้งาน '+s.usable+' · Not Ready '+s.notReady+' (จาก '+KIOSK_COUNT+' เครื่อง)');
  setSub('pubChipReadySub','Not Ready '+s.notReady+' เครื่อง'+(s.rdDown?(' · RustDesk ✘ '+s.rdDown):''));
  const setWeb=(id,ok)=>{const e=$(id);if(e){e.textContent=ok?'Ready':'Not Ready';e.style.color=ok?'var(--green)':'var(--rose)';}};
  setWeb('pubChipWebPc',!!($('pubWebPc')&&$('pubWebPc').checked));setWeb('pubChipWebMobile',!!($('pubWebMobile')&&$('pubWebMobile').checked));
}
/* ---------- ไทม์ไลน์เวลาตรวจจริง ----------
   เวลาตรวจเสร็จ = inspect_end (เวลาเริ่ม/เสร็จของทั้งรอบ ไม่มีเวลารายเครื่องแล้ว)
   รองรับรอบกลางคืนข้ามเที่ยงคืน: เวลาที่ < เวลาเริ่ม ถือเป็นวันถัดไป (+24 ชม.) */
function hmToMin(s){const m=/^(\d{1,2}):(\d{2})$/.exec(String(s||'').trim());if(!m)return null;const h=+m[1],mi=+m[2];return(h>23||mi>59)?null:h*60+mi;}
function minToHm(min){min=((Math.round(min)%1440)+1440)%1440;return pad2(Math.floor(min/60))+':'+pad2(min%60);}
function fmtDur(min){if(min==null||min<0)return '—';const h=Math.floor(min/60),m=min%60;return(h?h+' ชม. ':'')+m+' นาที';}
function inspectionTimeline(r){
  const startM=hmToMin(r.inspectStart);
  const rel=t=>{const m=hmToMin(t);if(m==null)return null;if(startM==null)return m;return m<startM?m+1440:m;};
  const rechecks=[];   // เลิกใช้เวลารายเครื่อง (recheck_at) — ระยะเวลาคิดจากเวลาเริ่ม/ตรวจเสร็จของทั้งรอบเท่านั้น
  const endRel=rel(r.inspectEnd),lastRc=rechecks.length?rechecks[rechecks.length-1].rel:null;
  const cand=[endRel,lastRc].filter(v=>v!=null),completeRel=cand.length?Math.max.apply(null,cand):null;
  const totalMin=(startM!=null&&completeRel!=null)?completeRel-startM:null;
  const firstPassMin=(startM!=null&&endRel!=null)?endRel-startM:null;
  const waitMin=(totalMin!=null&&firstPassMin!=null)?Math.max(0,totalMin-firstPassMin):(rechecks.length?null:0);
  rechecks.forEach(x=>{x.waitMin=(endRel!=null)?Math.max(0,x.rel-endRel):null;});
  return {start:r.inspectStart||'',firstPassEnd:r.inspectEnd||'',rechecks,
    pendingNow:(r.kiosks||[]).filter(k=>kioskWaitItems(k).length).length,            // เครื่องที่ยังมีหัวข้อ ⏳ ค้างอยู่
    itemsWaitNow:(r.kiosks||[]).reduce((a,k)=>a+kioskWaitItems(k).length,0),         // จำนวนหัวข้อ ⏳ รวมทุกเครื่อง
    completeAt:completeRel==null?'':minToHm(completeRel),crossedMidnight:completeRel!=null&&completeRel>=1440,
    totalMin,firstPassMin,waitMin};
}
// บล็อกไทม์ไลน์สำหรับ Modal (HTML)
function timelineHtml(r){
  const t=inspectionTimeline(r);
  if(!t.start&&!t.firstPassEnd&&!t.rechecks.length)return '';
  const line=(time,color,text)=>'<div style="display:flex;gap:9px;align-items:baseline"><span style="width:50px;flex:0 0 auto;font-weight:800;color:'+color+'">'+esc(time||'—')+'</span><span>'+text+'</span></div>';
  let rows=line(t.start,'var(--navy)','เริ่มตรวจ');
  if(t.firstPassEnd)rows+=line(t.firstPassEnd,'var(--navy)','ตรวจเสร็จ'+(t.itemsWaitNow?' · ยังไม่ได้ตรวจ '+t.itemsWaitNow+' รายการ':''));
  let foot='';
  if(t.pendingNow>0)foot+='<div style="margin-top:5px;color:#b45309;font-weight:700">⏳ ยังมี '+t.itemsWaitNow+' รายการที่ยังไม่ได้ตรวจ (ใน '+t.pendingNow+' เครื่อง) — การตรวจยังไม่ครบ</div>';
  else if(t.completeAt)foot+='<div style="margin-top:5px;color:var(--green);font-weight:800">✅ ตรวจครบทุกรายการ: '+t.completeAt+' น.'+(t.crossedMidnight?' (วันถัดไป)':'')+'</div>';
  if(t.totalMin!=null)foot+='<div style="font-weight:800;color:var(--navy)">⏱ ระยะเวลาในการตรวจ: '+fmtDur(t.totalMin)+'</div>';
  return '<div class="notice" style="flex-direction:column;align-items:stretch;gap:5px;background:#f6f9ff;border-color:#c7e0fb;margin:6px 0 14px"><b style="color:var(--navy)">⏱ ไทม์ไลน์การตรวจสอบ</b>'+rows+foot+'</div>';
}
let officerEmailMap={};
async function loadPublicOfficers(){
  if(!sb)return;
  try{const {data:o}=await sb.from('officers').select('name,email').eq('active',true).order('name');
    const list=o||[];officerEmailMap={};list.forEach(x=>{officerEmailMap[x.name]=x.email||'';});
    if($('pubOfficer'))$('pubOfficer').innerHTML='<option value="">— เลือกชื่อเจ้าหน้าที่ —</option>'+list.map(x=>'<option value="'+esc(x.name)+'">'+esc(x.name)+'</option>').join('');
  }catch(e){}
}
// เลือกชื่อผู้ตรวจ -> เติมอีเมลจากทะเบียนให้อัตโนมัติ (ผู้ใช้ยังแก้/พิมพ์เองได้)
function fillOfficerEmail(){
  const inp=$('pubEmail');if(!inp)return;
  inp.value=officerEmailMap[$('pubOfficer').value]||'';inp.classList.remove('invalidf');
}
async function submitPublic(){
  if(!validateSpeedFields($('pubKioskBody')))return;
  if(!sb)return toast('ยังไม่ได้ตั้งค่า Supabase',true);
  const date=$('pubDate').value,shift=$('pubShift').value,officer=$('pubOfficer').value.trim();
  [['pubDateBtn',date],['pubShift',shift],['pubOfficer',officer]].forEach(([id,v])=>{const el=$(id);if(el)el.classList.toggle('invalidf',!v);});
  if(!date)return toast('กรุณาเลือกวันที่ตรวจสอบ',true);
  if(!shift)return toast('กรุณาเลือกรอบการตรวจสอบ',true);
  if(!officer)return toast('กรุณาเลือกชื่อเจ้าหน้าที่ผู้ตรวจสอบ',true);
  const kiosks=readKiosks('pubKioskBody'),st=readinessStats(kiosks,KIOSK_COUNT),ready=st.ready,pct=st.pct;
  const email=($('pubEmail').value||'').trim();
  // ── บังคับระบุ "มี/ไม่มี ตม. ประจำจุด" ให้ครบทั้ง 4 โซน — ไม่ระบุจะส่งรายงานไม่ได้ ──
  document.querySelectorAll('#pubForm .btn-imm.invalidf').forEach(el=>el.classList.remove('invalidf'));
  const noImm=missingImmZones(kiosks);
  if(noImm.length){
    noImm.forEach(x=>{const b=document.querySelector('#pubKioskBody .btn-imm[data-zone="'+x.i+'"]');if(b)b.classList.add('invalidf');});
    const first=document.querySelector('#pubKioskBody .btn-imm[data-zone="'+noImm[0].i+'"]');
    alert('ยังไม่สามารถส่งรายงานได้\n\nกรุณาระบุว่า "มี" หรือ "ไม่มี" เจ้าหน้าที่ ตม. ประจำจุด ให้ครบทุกโซน\n\nโซนที่ยังไม่ได้ระบุ:\n· '+noImm.map(x=>x.z.title).join('\n· ')+'\n\n(กดปุ่ม 👮 ที่หัวโซนเพื่อเลือก มี / ไม่มี)');
    if(first){first.scrollIntoView({behavior:'smooth',block:'center'});try{first.focus();}catch(_){}}
    return;
  }
  // ── บังคับใส่ Remark สำหรับเครื่อง/แพลตฟอร์มที่มีหัวข้อ ✘ (Not Ready) — หัวข้อ ⏳ ยังไม่ได้ตรวจ ไม่ต้องใส่ ──
  document.querySelectorAll('#pubForm .remark-input.invalidf').forEach(el=>el.classList.remove('invalidf'));
  let firstBad=null;const markBad=el=>{if(el){el.classList.add('invalidf');if(!firstBad)firstBad=el;}};
  // บังคับ Remark เฉพาะเครื่องที่มีหัวข้อ ✘ "ใช้งานไม่ได้" — หัวข้อ ⏳ "ยังไม่ได้ตรวจ" ไม่ต้องใส่
  kiosks.forEach(k=>{
    // นับเฉพาะข้อความที่ผู้ตรวจพิมพ์เอง — บรรทัด "ตม. ประจำจุด" ไม่ถือเป็นเหตุผลของ Not Ready
    if(subStatesOf(k).some(x=>x==='no')&&!speedSplit(immSplit(k.remark).text).text.trim())markBad($('pubKioskBody').querySelector('textarea[data-kiosk="'+k.kiosk_id+'"][data-type="remark"]'));});
  if(!$('pubWebPc').checked&&!($('pubWebPcRemark').value||'').trim())markBad($('pubWebPcRemark'));
  if(!$('pubWebMobile').checked&&!($('pubWebMobileRemark').value||'').trim())markBad($('pubWebMobileRemark'));
  if(firstBad){toast('รายการที่ "ไม่พร้อม" (Not Ready) ต้องระบุ Remark เหตุผลให้ครบทุกรายการ',true);firstBad.scrollIntoView({behavior:'smooth',block:'center'});try{firstBad.focus();}catch(_){}return;}
  let inspectStart,inspectEndRaw;try{inspectStart=timeInputValue('pubStart')||shiftStartTime(shift);inspectEndRaw=timeInputValue('pubEnd');}catch(e){return;}
  const inspectEnd=endTimeOrNow(inspectEndRaw);
  // ── ตรวจครบก่อนส่ง: ถ้ายังมีหัวข้อที่เป็น ⏳ (ยังไม่ได้ตรวจ) ให้เตือน ──
  if(st.itemsWait>0&&!confirm('ยังมี ⏳ "ยังไม่ได้ตรวจ" อีก '+st.itemsWait+' รายการ ('+st.per.filter(p=>p.wait).map(p=>p.l+' '+p.wait).join(' · ')+')\n\nรายการ ⏳ จะไม่ถูกนับทั้งตัวตั้งและตัวหารของ % รายหัวข้อ\n\nกด "ตกลง" เพื่อส่งรายงานตอนนี้ (กลับมาอัปเดตรายงานเดิมได้ภายหลัง)\nกด "ยกเลิก" เพื่อกลับไปตรวจให้ครบก่อน'))return;
  const report={
    report_date:date,shift,officer,inspect_start:inspectStart,inspect_end:inspectEnd,
    web_pc_ready:!!$('pubWebPc').checked,web_pc_remark:($('pubWebPcRemark').value||'').trim()||null,
    web_mobile_ready:!!$('pubWebMobile').checked,web_mobile_remark:($('pubWebMobileRemark').value||'').trim()||null,
    issue_log:($('pubIssue').value||'').trim()||null,
    issue_photos:(photoState.issue||[]).slice(),web_pc_photos:(photoState['web-pc']||[]).slice(),web_mobile_photos:(photoState['web-mobile']||[]).slice(),
    kiosks_total:KIOSK_COUNT,kiosks_ready:ready,kiosks_pending:st.pending,readiness_pct:pct,kiosks
  };
  const btn=$('pubSubmit');btn.disabled=true;
  // ส่งทั้ง report + report_kiosks แบบ atomic ผ่านฟังก์ชัน SECURITY DEFINER (anon)
  let rpcRes=null,error=null;
  if(editCtx){
    ({data:rpcRes,error}=await sb.rpc('update_tdac_report_by_token',{p_id:editCtx.id,p_token:editCtx.token,payload:report}));
  }else{
    ({data:rpcRes,error}=await sb.rpc('submit_tdac_report_v2',{payload:report}));
    if(error&&isMissingRpc(error)){({error}=await sb.rpc('submit_tdac_report',{payload:report}));rpcRes=null;}   // ยังไม่ได้รัน migration-edit-link.sql → ส่งแบบเดิม ไม่มีลิงก์แก้ไข
  }
  if(error){btn.disabled=false;return toast('ส่งไม่สำเร็จ: '+error.message,true);}
  if(editCtx){lastEditLink=buildEditLink(editCtx.id,editCtx.token);lastEditExpires=(rpcRes&&rpcRes.expires)||lastEditExpires;}
  else if(rpcRes&&rpcRes.token){lastEditLink=buildEditLink(rpcRes.id,rpcRes.token);lastEditExpires=rpcRes.expires||'';}
  else{lastEditLink='';lastEditExpires='';}
  // สร้าง PDF (A4) แล้วส่งอีเมลให้เจ้าหน้าที่ OSO อัตโนมัติ — ถ้าล้มเหลวรายงานก็ถูกบันทึกแล้ว
  if(email){
    const disp={date,shift,officer,kiosks,webPc:report.web_pc_ready,webPcRemark:report.web_pc_remark,
      webMobile:report.web_mobile_ready,webMobileRemark:report.web_mobile_remark,issue:report.issue_log,ready,total:KIOSK_COUNT,pct,
      pending:st.pending,checkedPct:st.checkedPct,coveragePct:st.coveragePct,per:st.per,inspectStart,inspectEnd,
      issue_photos:report.issue_photos,web_pc_photos:report.web_pc_photos,web_mobile_photos:report.web_mobile_photos};
    btn.innerHTML='<span class="btn-spin"></span>กำลังสร้างไฟล์และส่งอีเมล...';
    try{
      const blob=await buildSingleReportDocxBlob(disp);
      const b64=blob?await blobToB64(blob):null;
      if(b64){
        const msg='เรียน '+officer+'\n\nแนบไฟล์รายงานการตรวจสอบระบบ TDAC ประจำ '+dispDate(date)+' รอบ '+shift+
          '\nความพร้อม (Readiness): '+pct+'%  ('+ready+'/'+KIOSK_COUNT+' เครื่องพร้อมใช้งาน)'+
          editLinkText()+'\n\nระบบ OSO-TDAC Operational Report';
        // ชื่อไฟล์: DDMMYYYY + _1 (รอบกลางวัน IMP/D) หรือ _2 (รอบกลางคืน IMP/N)
        const da=date.split('-');const fn=da[2]+da[1]+da[0]+(shift.indexOf('IMP/D')>=0?'_1':'_2')+'-OSO-TDAC-Report.docx';
        // ส่งไบต์ DOCX ผ่านพารามิเตอร์ pdfBase64 เดิม — edge function แนบไฟล์ตามชื่อ .docx ให้เอง (ไม่ต้อง redeploy)
        const r=await callFn('send-public-report',{to:email,subject:'รายงานการตรวจสอบระบบ TDAC '+dispDate(date)+' ('+shift+')',filename:fn,pdfBase64:b64,message:msg});
        if(r.error)toast('บันทึกรายงานแล้ว แต่ส่งอีเมลไม่สำเร็จ: '+r.error,true);
        else toast('ระบบอีเมลรับคำขอส่งรายงานไปที่ '+email+' แล้ว กรุณาตรวจสอบกล่องจดหมาย');
      }
    }catch(e){toast('บันทึกรายงานแล้ว แต่สร้าง/ส่งไฟล์ไม่สำเร็จ: '+((e&&e.message)||e),true);}
  }
  btn.disabled=false;btn.innerHTML='✓ ส่งรายงานการตรวจสอบ';
  renderEditLinkBox();
  saveDraft();   // เก็บสถานะที่เพิ่งส่งไว้ในเครื่อง — ผู้บันทึกกด"แก้รอบนี้"กลับมาตรวจซ้ำแล้วส่งทับได้
  $('pubForm').style.display='none';$('pubThanks').classList.remove('hidden');window.scrollTo(0,0);
}
/* ============================================================
   ลิงก์แก้ไขรายงาน (อยู่ในอีเมล): #edit=<id>.<โทเค็น 64 ตัวอักษร hex>
   เปิดรายงานเดิมกลับมาแก้ได้จากทุกเครื่อง · โทเค็นอยู่หลัง # (ไม่ถูกส่งไปเซิร์ฟเวอร์/ไม่ติด Referer)
   ฝั่งฐานข้อมูลเก็บเฉพาะแฮช อายุ 7 วัน และแก้ วันที่/รอบ/ผู้ตรวจ ไม่ได้ — ดู migration-edit-link.sql
   ============================================================ */
function parseEditHash(h){const m=/^#edit=(\d{1,15})\.([0-9a-f]{64})$/.exec(String(h||''));return m?{id:Number(m[1]),token:m[2]}:null;}
function buildEditLink(id,token){return String(location.href).split('#')[0]+'#edit='+id+'.'+token;}
// ฐานข้อมูลยังไม่ได้รัน migration-edit-link.sql → ฟังก์ชันใหม่ไม่มี → ให้ทำงานแบบเดิม
function isMissingRpc(e){return !!e&&(e.code==='PGRST202'||e.code==='42883'||/could not find the function/i.test(e.message||''));}
// แปลงผลจากฐานข้อมูลให้เป็นรูปเดียวกับ "ร่างในเครื่อง" เพื่อใช้ applyDraft/setKiosks ตัวเดิม
function editDraftFrom(res){
  const r=(res&&res.report)||{};
  return {date:r.report_date||'',shift:r.shift||'',officer:r.officer||'',email:'',issue:r.issue_log||'',
    inspectStart:r.inspect_start||'',inspectEnd:r.inspect_end||'',
    webPc:!!r.web_pc_ready,webPcRemark:r.web_pc_remark||'',webMobile:!!r.web_mobile_ready,webMobileRemark:r.web_mobile_remark||'',
    issuePhotos:r.issue_photos||[],webPcPhotos:r.web_pc_photos||[],webMobilePhotos:r.web_mobile_photos||[],kiosks:(res&&res.kiosks)||[]};
}
function editLinkText(){
  return lastEditLink?'\n\n✏️ ต้องการแก้ไข/เพิ่มข้อมูลรายงานนี้ ให้เปิดลิงก์ด้านล่าง (เปิดได้จากทุกเครื่อง ใช้ได้ถึง '+fmtDateTime24(lastEditExpires)+' — ห้ามส่งต่อลิงก์ให้ผู้อื่น)\n'+lastEditLink:'';
}
function lockEditFields(on){
  ['pubShift','pubOfficer'].forEach(id=>{const e=$(id);if(e)e.disabled=on;});
  const b=$('pubDateBtn');if(b){b.disabled=on;b.style.opacity=on?'.6':'';}
  const c=$('pubClearBtn');if(c)c.style.display=on?'none':'';
}
function showEditBar(d){
  const bar=$('pubEditBar');if(!bar)return;
  bar.innerHTML='<span>✏️ กำลังแก้ไขรายงานเดิม — '+esc(dispDate(d.date))+' · '+esc(d.shift)+' · '+esc(d.officer)+' · ลิงก์ใช้ได้ถึง '+esc(fmtDateTime24(lastEditExpires))+' (วันที่/รอบ/ผู้ตรวจแก้ไม่ได้)</span>'+
    '<span class="resume-actions"><button type="button" class="btn" onclick="leaveEditMode()">เริ่มรายงานใหม่</button></span>';
  bar.style.display='flex';
}
function showEditInvalid(msg){
  $('pubForm').style.display='none';$('pubThanks').classList.add('hidden');
  if(msg&&$('pubEditInvalidMsg'))$('pubEditInvalidMsg').textContent=msg;
  $('pubEditInvalid').classList.remove('hidden');
}
async function startEditMode(ec){
  editCtx=ec;   // ตั้งก่อนทุกอย่าง เพื่อปิดการบันทึก/กู้ "ร่างในเครื่อง" ระหว่างแก้รายงานเดิม
  hideAll();$('public').classList.remove('hidden');$('pubThanks').classList.add('hidden');$('pubForm').style.display='flex';initPublicForm();
  const {data,error}=await sb.rpc('get_tdac_report_for_edit',{p_id:ec.id,p_token:ec.token});
  if(error||!data||!data.report){
    editCtx=null;
    return showEditInvalid(isMissingRpc(error)?'ระบบยังไม่เปิดใช้ลิงก์แก้ไข กรุณาแจ้งผู้ดูแลระบบ':'');
  }
  await loadPublicOfficers();
  const d=editDraftFrom(data),sel=$('pubOfficer');
  if(sel&&d.officer&&!Array.from(sel.options).some(o=>o.value===d.officer))sel.insertAdjacentHTML('beforeend','<option value="'+esc(d.officer)+'">'+esc(d.officer)+'</option>');
  applyDraft(d);
  if($('pubEmail'))$('pubEmail').value=officerEmailMap[d.officer]||'';   // ส่ง DOCX ใหม่ไปที่อีเมลที่ลงทะเบียนของผู้ตรวจเท่านั้น
  lastEditExpires=data.expires||'';
  lockEditFields(true);showEditBar(d);
  const s=$('pubSubmit');if(s)s.innerHTML='✓ บันทึกการแก้ไขรายงาน';
}
function exitEditMode(){
  editCtx=null;lastEditLink='';lastEditExpires='';lockEditFields(false);
  const b=$('pubEditBar');if(b)b.style.display='none';
  const s=$('pubSubmit');if(s)s.innerHTML='✓ ส่งรายงานการตรวจสอบ';
  try{history.replaceState(null,'',location.pathname+location.search);}catch(_){}
  loadPublicOfficers();
}
function leaveEditMode(){
  if(!confirm('ออกจากการแก้ไข แล้วเริ่มรายงานใหม่?\n(รายงานเดิมที่บันทึกไว้แล้วไม่ถูกลบ)'))return;
  resetPublic();
}
function leaveInvalidEdit(){
  try{history.replaceState(null,'',location.pathname+location.search);}catch(_){}
  $('pubEditInvalid').classList.add('hidden');resetPublic();
}
function renderEditLinkBox(){
  const b=$('pubEditLinkBox');if(!b)return;
  if(!lastEditLink){b.style.display='none';return;}
  $('pubEditLinkInput').value=lastEditLink;$('pubEditLinkExp').textContent=fmtDateTime24(lastEditExpires);b.style.display='block';
}
async function copyEditLink(){
  const v=lastEditLink;if(!v)return;
  try{await navigator.clipboard.writeText(v);}catch(e){const i=$('pubEditLinkInput');i.select();try{document.execCommand('copy');}catch(_){}}
  toast('คัดลอกลิงก์แก้ไขแล้ว');
}
function resetPublic(){
  if(editCtx)exitEditMode();else clearDraft();   // เริ่มรอบใหม่ = ล้างร่างเดิม (ออกจากโหมดแก้ไขไม่ลบร่างอื่นในเครื่อง)
  $('pubShift').value='';$('pubOfficer').value='';$('pubEmail').value='';$('pubIssue').value='';$('pubIssueCount').textContent='0';
  if($('pubStart'))$('pubStart').value='';if($('pubEnd'))$('pubEnd').value='';
  $('pubWebPc').checked=false;$('pubWebMobile').checked=false;webLbl($('pubWebPc'));webLbl($('pubWebMobile'));
  $('pubWebPcRemark').value='';$('pubWebMobileRemark').value='';
  $('pubKioskBody').innerHTML=kioskRowsHtml();
  photoReadonly=false;resetPhotos();renderAllPhotos('pubKioskBody');
  calSetDate(new Date());
  updatePubSummary();
  $('pubThanks').classList.add('hidden');$('pubForm').style.display='flex';window.scrollTo(0,0);
}

/* ============================================================
   ล็อกอิน / ลงทะเบียน
   ============================================================ */
function showLoginError(msg){const b=$('loginError');if(b){b.textContent=msg;b.classList.remove('hidden');}const i=$('loginInfo');if(i)i.classList.add('hidden');toast(msg,true);}
function showLoginInfo(msg,silent){const i=$('loginInfo');if(i){i.textContent=msg;i.classList.remove('hidden');}const e=$('loginError');if(e)e.classList.add('hidden');if(!silent)toast(msg);}
function showRegError(msg){const b=$('regError');if(b){b.textContent=msg;b.classList.remove('hidden');}toast(msg,true);}
async function doRegister(e){
  e.preventDefault();const eb=$('regError');if(eb)eb.classList.add('hidden');
  if(!sb)return showRegError('ยังไม่ได้ตั้งค่า Supabase ใน config.js');
  const name=($('regName').value||'').trim();
  const email=($('regEmail').value||'').normalize('NFKC').replace(/[^\x21-\x7E]/g,'').toLowerCase();
  const pass=$('regPass').value||'';const reason=($('regReason').value||'').trim();
  if(!name)return showRegError('กรุณากรอกชื่อ-นามสกุล');
  if(!/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/.test(email))return showRegError('รูปแบบอีเมลไม่ถูกต้อง: '+(email||'(ว่าง)'));
  if(pass.length<6)return showRegError('รหัสผ่านอย่างน้อย 6 ตัวอักษร');
  if(!/[A-Za-z]/.test(pass)||!/[0-9]/.test(pass))return showRegError('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข เพื่อความปลอดภัย');
  const b=$('regBtn');b.disabled=true;b.textContent='กำลังส่งคำขอ...';
  try{
    const {data,error}=await sb.functions.invoke('register',{body:{email,password:pass,full_name:name,reason}});
    let emsg=null;
    if(error){emsg=error.message||'error';try{if(error.context&&typeof error.context.json==='function'){const j=await error.context.json();if(j&&j.error)emsg=j.error;}}catch(_){}}
    else if(data&&data.error)emsg=data.error;
    b.disabled=false;b.textContent='ส่งคำขอลงทะเบียน';
    if(emsg){if(/failed to send a request|not found|404|failed to fetch/i.test(emsg))emsg='ยังไม่ได้ติดตั้งฟังก์ชันลงทะเบียนบนเซิร์ฟเวอร์ — ผู้ดูแลระบบต้อง deploy ฟังก์ชัน "register" ก่อน (ดู USER-MANAGEMENT.md)';return showRegError(emsg);}
    $('regName').value=$('regEmail').value=$('regPass').value=$('regReason').value='';
    const pm=$('regPassMeter');if(pm)pm.style.display='none';resetRegPassEye();
    showLogin();showLoginInfo('ส่งคำขอลงทะเบียนแล้ว ✓ โปรดรอผู้ดูแลระบบอนุมัติ จากนั้นเข้าสู่ระบบด้วยอีเมล/รหัสผ่านที่ลงทะเบียนไว้');
  }catch(ex){b.disabled=false;b.textContent='ส่งคำขอลงทะเบียน';showRegError(String((ex&&ex.message)||ex));}
}
function loginErrorText(error){const m=String(error&&error.message||'').toLowerCase();
  if(m.indexOf('invalid login')>=0||m.indexOf('invalid credentials')>=0)return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  if(m.indexOf('email not confirmed')>=0)return 'อีเมลนี้ยังไม่ได้ยืนยัน — ให้ผู้ดูแลปิด "Confirm email" หรือยืนยันบัญชีใน Supabase';
  if(m.indexOf('rate limit')>=0||m.indexOf('too many')>=0)return 'พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่';
  if(m.indexOf('failed to fetch')>=0||m.indexOf('networkerror')>=0||m.indexOf('load failed')>=0)return 'เชื่อมต่อเซิร์ฟเวอร์ Supabase ไม่ได้ — ตรวจอินเทอร์เน็ต/VPN หรือค่าใน config.js';
  return 'เข้าสู่ระบบไม่สำเร็จ: '+(error&&error.message||'ไม่ทราบสาเหตุ');
}
function setLoginBtn(state){const b=$('loginBtn');if(!b)return;
  if(state==='loading'){b.disabled=true;b.classList.remove('ok');b.innerHTML='<span class="btn-spin"></span>กำลังเข้าสู่ระบบ...';}
  else if(state==='ok'){b.disabled=true;b.classList.add('ok');b.innerHTML='&#10003; เข้าสู่ระบบสำเร็จ';}
  else{b.disabled=false;b.classList.remove('ok');b.textContent='เข้าสู่ระบบ';}}
function shakeLogin(){const c=document.querySelector('#login .login-card');if(c){c.classList.remove('shake');void c.offsetWidth;c.classList.add('shake');}}
async function doLogin(e){
  e.preventDefault();const eb=$('loginError');if(eb){eb.classList.add('hidden');eb.textContent='';}
  if(!sb){showLoginError('ยังไม่ได้ตั้งค่า Supabase ใน config.js');shakeLogin();return;}
  const email=($('loginUser').value||'').trim(),pass=$('loginPass').value||'';
  if(!email||!pass){showLoginError('กรุณากรอกอีเมลและรหัสผ่านให้ครบ');shakeLogin();return;}
  setLoginBtn('loading');
  try{
    const {data:d,error}=await sb.auth.signInWithPassword({email,password:pass});
    if(error){setLoginBtn('idle');showLoginError(loginErrorText(error));shakeLogin();return;}
    if(!isApproved(d.user)){await sb.auth.signOut();setLoginBtn('idle');showLoginError('บัญชีของคุณกำลังรอผู้ดูแลระบบอนุมัติ');shakeLogin();return;}
    setUser(d.user);setLoginBtn('ok');toast('เข้าสู่ระบบสำเร็จ');setTimeout(()=>{boot();setLoginBtn('idle');},650);
  }catch(ex){setLoginBtn('idle');showLoginError(loginErrorText(ex));shakeLogin();}
}
async function doLogout(){if(sb)await sb.auth.signOut();showPublic();}

/* ============================================================
   ชั้นข้อมูล (reports + report_kiosks + officers)
   ============================================================ */
function buildReport(r,kmap){
  const ks=(kmap[r.id]||[]).slice().sort((a,b)=>a.kiosk_id.localeCompare(b.kiosk_id));
  const total=ks.length||num(r.kiosks_total)||KIOSK_COUNT;
  // คำนวณสถิติใหม่จากแถว kiosk ทุกครั้ง → รายงานเก่าได้ตัวเลขตามนิยามปัจจุบันอัตโนมัติ
  const st=ks.length?readinessStats(ks,total):null;
  const ready=st?st.usable:num(r.kiosks_ready);
  const pending=st?st.pending:num(r.kiosks_pending);
  const pct=st?st.pct:(total?Math.round(ready/total*100):num(r.readiness_pct));
  const checkedPct=st?st.checkedPct:null,coveragePct=st?st.coveragePct:null;
  return {id:r.id,createdRaw:r.created_at,created:fmtDateTime(r.created_at),date:r.report_date,shift:r.shift||'',officer:r.officer||'',
    inspectStart:r.inspect_start||'',inspectEnd:r.inspect_end||'',
    webPc:!!r.web_pc_ready,webPcRemark:r.web_pc_remark||'',webMobile:!!r.web_mobile_ready,webMobileRemark:r.web_mobile_remark||'',
    issue:r.issue_log||'',issuePhotos:r.issue_photos||[],webPcPhotos:r.web_pc_photos||[],webMobilePhotos:r.web_mobile_photos||[],
    kiosks:ks,pax:st?st.pax:0,rdDown:st?st.rdDown:0,total,ready,pending,notReady:st?st.notReady:Math.max(0,total-ready-pending),pct,checkedPct,coveragePct,per:st?st.per:null,
    itemsWait:st?st.itemsWait:0,itemsChecked:st?st.itemsChecked:null,itemsTotal:st?st.itemsTotal:total*SUBSYS.length,itemsOk:st?st.itemsOk:null,
    submittedBy:r.submitted_by||''};
}
// Supabase limits each response to 1000 rows; 50 reports already contain 1000 kiosks.
async function loadAllKiosks(){
  const rows=[];
  for(let start=0;;start+=1000){
    const r=await sb.from('report_kiosks').select('*').order('id').range(start,start+999);
    if(r.error)throw r.error;
    rows.push(...(r.data||[]));
    if((r.data||[]).length<1000)return rows;
  }
}
async function loadData(){
  const [rp,kk,of]=await Promise.all([
    sb.from('reports').select('*').order('report_date',{ascending:false}).order('created_at',{ascending:false}),
    loadAllKiosks().then(data=>({data})),
    sb.from('officers').select('*').order('name')
  ]);
  if(rp.error)throw rp.error;
  const kmap={};(kk.data||[]).forEach(k=>{(kmap[k.report_id]=kmap[k.report_id]||[]).push(k);});
  const reports=(rp.data||[]).map(r=>buildReport(r,kmap));
  const officers=(of.data||[]).map(x=>x.name);
  const summary=summarize(reports);
  return {reports,officers,summary};
}
function summarize(reports){
  const total=reports.length;
  const avgReadiness=total?Math.round(reports.reduce((a,r)=>a+r.pct,0)/total):0;
  const latest=reports[0]||null;
  // kiosk health: ต่อเครื่อง — จำนวนครั้งที่ตรวจ, จำนวนครั้งที่ Not Ready, ระบบที่ล้มบ่อย
  const health=KIOSKS.map(id=>({id,checks:0,notReady:0,waitTotal:0,fail:{system:0,rustdesk:0,network:0},wait:{system:0,rustdesk:0,network:0}}));
  const hmap={};health.forEach(h=>hmap[h.id]=h);
  reports.forEach(r=>r.kiosks.forEach(k=>{const h=hmap[k.kiosk_id];if(!h)return;
    const st=subStatesOf(k);
    if(st.every(x=>x==='wait'))return;   // ยังไม่ได้ตรวจเลยสักรายการ ไม่นับเป็นการตรวจ/Not Ready
    h.checks++;
    if(isNotReadyStates(st))h.notReady++;
    // รายการ ⏳ = ยังไม่ได้ตรวจ (เช่น RustDesk ตอนผู้โดยสารใช้งาน) ไม่นับเป็น "ระบบล้ม"
    SUBSYS.forEach((s,i)=>{if(st[i]==='no')h.fail[s.t]++;else if(st[i]==='wait'){h.wait[s.t]++;h.waitTotal++;}});}));
  health.forEach(h=>{h.pct=h.checks?Math.round((h.checks-h.notReady)/h.checks*100):null;});
  // เครื่องที่ต้องติดตาม = เคย Not Ready (System/Network ✘) หรือ RustDesk ใช้งานไม่ได้ (นับแยก ไม่ปน Not Ready)
  const problem=health.filter(h=>h.notReady>0||h.fail.rustdesk>0).sort((a,b)=>(b.notReady-a.notReady)||(b.fail.rustdesk-a.fail.rustdesk));
  // หัวข้อที่ยัง ⏳ "ยังไม่ได้ตรวจ" ในรายงานล่าสุด — ตัวเตือนให้กลับไปตรวจ
  const recheck=latest?(latest.kiosks||[]).filter(k=>kioskWaitItems(k).length).map(k=>({reportId:latest.id,date:latest.date,shift:latest.shift,officer:latest.officer,kioskId:k.kiosk_id,remark:('⏳ ยังไม่ได้ตรวจ: '+waitLabels(k).join(', '))+(immSplit(k.remark).pax?' · 🧍 ผู้โดยสารใช้งานอยู่':'')+(immSplit(k.remark).text.trim()?(' — '+immSplit(k.remark).text.trim()):'')})):[];
  const shiftCounts={},officerCounts={};
  reports.forEach(r=>{shiftCounts[r.shift]=(shiftCounts[r.shift]||0)+1;officerCounts[r.officer]=(officerCounts[r.officer]||0)+1;});
  const webPcOk=reports.filter(r=>r.webPc).length,webMobileOk=reports.filter(r=>r.webMobile).length;
  const issues=reports.filter(r=>r.issue);
  return {total,avgReadiness,latest,health,problem,recheck,shiftCounts,officerCounts,
    webPcPct:total?Math.round(webPcOk/total*100):0,webMobilePct:total?Math.round(webMobileOk/total*100):0,issues};
}
async function refresh(){
  $('content').innerHTML=LOADING;
  try{data=await loadData();hydrateUser();render();}
  catch(e){toast((e&&e.message)||'โหลดข้อมูลไม่สำเร็จ',true);$('content').innerHTML='<div class="empty">โหลดข้อมูลไม่สำเร็จ<br><span class="mini">'+esc((e&&e.message)||'')+'</span></div>';}
}
async function ensureFresh(){try{data=await loadData();}catch(e){}}

// Realtime
let realtimeOn=false,liveT;
function startRealtime(){
  if(!sb||realtimeOn)return;realtimeOn=true;
  try{sb.channel('tdac-live')
    .on('postgres_changes',{event:'*',schema:'public',table:'reports'},liveRefresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'report_kiosks'},liveRefresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'officers'},liveRefresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'app_settings'},(p)=>{const k=(p&&p.new&&p.new.key)||(p&&p.old&&p.old.key);if(k==='permissions')loadPerms(true);})
    .subscribe();}catch(e){}
}
function liveRefresh(){clearTimeout(liveT);liveT=setTimeout(async()=>{try{data=await loadData();if(['dashboard','reports','kiosks','insights'].indexOf(view)>=0)render();toast('อัปเดตข้อมูลล่าสุดแล้ว');}catch(e){}},800);}
function hydrateUser(){$('userName').textContent=user.displayName||user.email;$('userRole').textContent=user.role;$('avatar').textContent=(user.displayName||'U').slice(0,1).toUpperCase();if($('appVer'))$('appVer').textContent='เวอร์ชัน '+APP_RELEASE;}

function showView(v,btn){
  if((v==='users'||v==='perms'||v==='audit'||v==='autoreport')&&!user.isAdmin){toast('เฉพาะผู้ดูแลระบบ (admin) เท่านั้น',true);return;}
  if(v==='directory'&&!(user.isAdmin||can('manage_directory'))){toast('คุณไม่มีสิทธิ์จัดการรายชื่อ',true);return;}
  view=v;document.querySelectorAll('.nav button[data-view]').forEach(b=>b.classList.toggle('active',b===btn));closeSide();render();
}
function toggleSide(){const open=$('side').classList.toggle('open');const b=$('sideBackdrop');if(b)b.classList.toggle('open',open);}
function closeSide(){$('side').classList.remove('open');const b=$('sideBackdrop');if(b)b.classList.remove('open');}
function render(){
  const t={dashboard:'แดชบอร์ด',reports:'รายการรายงาน',kiosks:'สรุปรายเครื่อง Kiosk',insights:'วิเคราะห์ภาพรวม',directory:'จัดการรายชื่อเจ้าหน้าที่',users:'จัดการผู้ใช้ระบบ',perms:'จัดการสิทธิ์',audit:'บันทึกการใช้งานระบบ',emails:'อีเมลที่ส่งออก',autoreport:'ตั้งค่าส่งอีเมลอัตโนมัติ',help:'คู่มือการใช้งาน'};
  $('pageTitle').textContent=t[view]||'แดชบอร์ด';
  ({speed:renderSpeedDashboard,dashboard:renderDashboard,reports:renderReports,kiosks:renderKiosks,insights:renderInsights,directory:renderDirectory,users:renderUsers,perms:renderPerms,audit:renderAudit,emails:renderEmails,autoreport:renderAutoReport,help:renderHelp}[view]||renderDashboard)();
}
function stat(label,val,sub,color){return '<div class="stat"><div class="stat-label">'+label+'</div><div class="stat-num" style="color:'+(color||'var(--navy)')+'">'+val+'</div><div class="mini">'+(sub||'')+'</div></div>';}

/* ---------- แดชบอร์ด ---------- */
function renderDashboard(){
  const s=data.summary||{},L=s.latest,rc=s.recheck||[];
  const probTop=(s.problem||[]).slice(0,6);
  const shiftRows=Object.entries(s.shiftCounts||{}).sort((a,b)=>b[1]-a[1]);
  const offRows=Object.entries(s.officerCounts||{}).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const recent=(data.reports||[]).slice(0,8);
  $('content').innerHTML=
    '<div class="stats grid">'+
      stat('จำนวนรายงาน',s.total||0,'รายการตรวจสอบ','var(--cyan)')+
      stat('Readiness เฉลี่ย',(s.avgReadiness||0)+'%','เฉลี่ยทุกรอบ','var(--mint)')+
      stat('รอบล่าสุด',L?(L.pct+'%'):'-',L?(dispDate(L.date)+' · '+esc(L.shift)):'ยังไม่มีรายงาน','var(--amber)')+
      stat('เครื่องที่ต้องติดตาม',(s.problem||[]).length,'เคยพบ Not Ready / RustDesk ✘','var(--rose)')+
    '</div>'+
    '<div class="exec"><div class="panel"><div class="panel-head"><div><div class="panel-title">สถานะรอบล่าสุด</div><div class="mini">'+(L?(dispDate(L.date)+' · '+esc(L.shift)+' · '+esc(L.officer)):'ยังไม่มีรายงาน')+'</div></div>'+(L?'<button class="btn" onclick="openReportDetail('+L.id+')">ดูรายละเอียด</button>':'')+'</div>'+
      '<div class="exec-grid"><div class="exec-item"><b>Kiosk พร้อมใช้งาน</b><span class="tag '+(L?pctTone(L.pct):'neutral')+'">'+(L?(L.ready+' / '+L.total):'-')+'</span><div class="bar" style="margin-top:10px"><div class="fill" style="width:'+(L?L.pct:0)+'%"></div></div><div class="mini" style="margin-top:6px">Readiness '+(L?L.pct:0)+'%'+(L&&L.itemsWait?' · เฉพาะที่ตรวจได้ '+(L.checkedPct==null?'—':L.checkedPct+'%')+' · ⏳ ยังไม่ได้ตรวจ '+L.itemsWait+' รายการ':'')+'</div>'+
        (L&&L.per?'<div class="mini" style="margin-top:6px">'+L.per.map(p=>esc(p.l)+' '+(p.pct==null?'—':p.pct+'%')+' <span style="color:#94a3b8">('+p.ok+'/'+p.checked+')</span>').join(' · ')+'</div>':'')+'</div>'+
        '<div class="exec-item"><b>Website (PC)</b><span class="tag '+(L?(L.webPc?'excellent':'critical'):'neutral')+'">'+(L?(L.webPc?'System Ready':'Not Ready'):'-')+'</span><div class="mini" style="margin-top:8px">ภาพรวมพร้อม '+(s.webPcPct||0)+'% ของรอบ</div></div>'+
        '<div class="exec-item"><b>Website (Mobile)</b><span class="tag '+(L?(L.webMobile?'excellent':'critical'):'neutral')+'">'+(L?(L.webMobile?'System Ready':'Not Ready'):'-')+'</span><div class="mini" style="margin-top:8px">ภาพรวมพร้อม '+(s.webMobilePct||0)+'% ของรอบ</div></div></div></div>'+
      '<div class="panel"><div class="panel-head"><div><div class="panel-title">ข้อเสนอแนะถัดไป</div><div class="mini">แนวทางการติดตาม</div></div></div><div class="next-steps">'+dashSteps(s)+'</div></div></div>'+
    '<div class="panel" style="margin-bottom:16px'+(rc.length?';border:1px solid #fcd34d;background:#fffbeb':'')+'"><div class="panel-head"><div><div class="panel-title">⏳ หัวข้อที่ยังไม่ได้ตรวจ</div><div class="mini">รายการที่ยังไม่ได้ตรวจในรอบล่าสุด — เปิดรายงานเพื่ออัปเดตผลตรวจ</div></div>'+(rc.length?'<span class="tag" style="background:#fef3c7;color:#b45309">'+rc.length+' เครื่อง</span>':'')+'</div>'+
      (rc.length?('<div class="table-wrap"><table style="min-width:auto"><thead><tr><th>Kiosk</th><th>รอบ</th><th>ผู้ตรวจ</th><th>หมายเหตุ</th><th></th></tr></thead><tbody>'+
        rc.map(x=>'<tr><td class="kid">'+esc(x.kioskId)+'</td><td class="nowrap">'+esc(dispDate(x.date))+' · '+esc(x.shift)+'</td><td>'+esc(x.officer)+'</td><td class="comment">'+(x.remark?esc(x.remark):'<span class="mini">—</span>')+'</td><td class="nowrap"><button class="btn primary" onclick="openReportDetail('+x.reportId+')">เปิดรายงาน</button></td></tr>').join('')+
        '</tbody></table></div>')
       :'<div class="empty">ไม่มีเครื่องค้างตรวจ ✓</div>')+
    '</div>'+
    '<div class="panel" style="margin-bottom:16px"><div class="panel-head"><div><div class="panel-title">แนวโน้ม Readiness (รอบล่าสุด)</div><div class="mini">% ความพร้อมของแต่ละรอบ · เขียว=สูง · แดง=ต่ำ</div></div></div>'+trendChartSvg(data.reports)+'</div>'+
    '<div class="dash grid">'+
      '<div class="panel"><div class="panel-head"><div><div class="panel-title">รายงานล่าสุด</div><div class="mini">8 รายการล่าสุด</div></div><button class="btn" onclick="view=\'reports\';render()">ดูทั้งหมด</button></div>'+
        '<div class="table-wrap"><table style="min-width:auto"><thead><tr><th>วันที่</th><th>รอบ</th><th>ผู้ตรวจ</th><th>Readiness</th></tr></thead><tbody>'+
        (recent.map(r=>'<tr style="cursor:pointer" onclick="openReportDetail('+r.id+')"><td class="nowrap">'+esc(dispDate(r.date))+'</td><td>'+esc(r.shift)+'</td><td>'+esc(r.officer)+'</td><td><span class="tag '+pctTone(r.pct)+'">'+r.pct+'%</span></td></tr>').join('')||'<tr><td colspan="4" class="empty">ยังไม่มีรายงาน</td></tr>')+
        '</tbody></table></div></div>'+
      '<div class="panel"><div class="panel-head"><div><div class="panel-title">เครื่องที่ต้องติดตาม</div><div class="mini">Kiosk ที่พบ Not Ready บ่อย</div></div></div><div class="rank">'+
        (probTop.map(h=>'<div class="rank-row"><div><div class="rank-name">'+esc(h.id)+'</div><div class="rank-meta">Not Ready '+h.notReady+'/'+h.checks+' ครั้ง · ล้มบ่อย: '+topFail(h.fail)+'</div><div class="bar" style="margin-top:8px"><div class="fill" style="width:'+Math.round(h.notReady/Math.max(1,h.checks)*100)+'%;background:linear-gradient(90deg,var(--rose),var(--amber))"></div></div></div><div class="score">'+(h.pct==null?'-':h.pct+'%')+'</div></div>').join('')||'<div class="empty">ไม่มีเครื่องที่พบปัญหา 🎉</div>')+
        '</div></div>'+
      '<div class="panel"><div class="panel-head"><div><div class="panel-title">จำนวนรายงานตามรอบ</div><div class="mini">IMP/D · IMP/N</div></div></div>'+barList(shiftRows,'var(--violet)','var(--cyan)')+'</div>'+
      '<div class="panel"><div class="panel-head"><div><div class="panel-title">จำนวนรายงานตามผู้ตรวจ</div><div class="mini">เจ้าหน้าที่ Onsite Support</div></div></div>'+barList(offRows,'var(--primary)','var(--mint)')+'</div>'+
    '</div>';
}
function topFail(f){const a=[['System',f.system],['RustDesk',f.rustdesk],['Network',f.network]].filter(x=>x[1]>0).sort((x,y)=>y[1]-x[1]);return a.length?a.map(x=>x[0]+'('+x[1]+')').slice(0,2).join(', '):'-';}
// กราฟแท่งแนวโน้ม Readiness (รอบล่าสุดสูงสุด 14 รอบ) — SVG ปรับขนาดตามจอ
function trendChartSvg(reports){
  const arr=(reports||[]).slice(0,14).reverse();
  if(!arr.length)return '<div class="empty">ยังไม่มีข้อมูล</div>';
  const W=760,H=250,padL=32,padR=12,padT=16,padB=50,cw=W-padL-padR,ch=H-padT-padB;
  const n=arr.length,slot=cw/n,bw=Math.min(42,slot*0.62);
  const col=p=>p>=95?'#16a34a':p>=85?'#0ea5e9':p>=70?'#f59e0b':p>=50?'#fb7185':'#ef4444';
  let g='';
  for(let i=0;i<=5;i++){const y=padT+ch-ch*i/5;g+='<line x1="'+padL+'" y1="'+y+'" x2="'+(W-padR)+'" y2="'+y+'" stroke="#e7edf7" stroke-width="1"/><text x="'+(padL-6)+'" y="'+(y+3.5)+'" text-anchor="end" font-size="10" fill="#94a3b8">'+(i*20)+'</text>';}
  arr.forEach((r,i)=>{const x=padL+slot*i+slot/2,bh=Math.max(2,ch*r.pct/100),y=padT+ch-bh;
    const d=parseDate(r.date),lbl=d?(String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')):'';
    g+='<rect x="'+(x-bw/2)+'" y="'+y+'" width="'+bw+'" height="'+bh+'" rx="3" fill="'+col(r.pct)+'"><title>'+esc(dispDate(r.date))+' · '+esc(r.shift)+' = '+r.pct+'%</title></rect>'+
      '<text x="'+x+'" y="'+(y-4)+'" text-anchor="middle" font-size="10" font-weight="700" fill="#0b2f6b">'+r.pct+'</text>'+
      '<text x="'+x+'" y="'+(padT+ch+15)+'" text-anchor="middle" font-size="9.5" fill="#6a7d9b">'+lbl+'</text>'+
      '<text x="'+x+'" y="'+(padT+ch+27)+'" text-anchor="middle" font-size="8.5" fill="#9aa7bd">'+(String(r.shift).indexOf('IMP/D')>=0?'กลางวัน':'กลางคืน')+'</text>';});
  return '<svg viewBox="0 0 '+W+' '+H+'" width="100%" style="max-height:270px;display:block">'+g+'</svg>';
}
function barList(rows,c1,c2){const max=Math.max(1,...rows.map(x=>x[1]));return rows.map(([k,v])=>'<div class="kpi-line"><span>'+esc(k||'-')+'</span><b>'+v+'</b></div><div class="bar" style="margin-bottom:8px"><div class="fill" style="width:'+Math.round(v/max*100)+'%;background:linear-gradient(90deg,'+c1+','+c2+')"></div></div>').join('')||'<div class="empty">ไม่มีข้อมูล</div>';}
function dashSteps(s){const steps=[];
  steps.push('ตรวจสอบระบบ TDAC ให้ครบทุกกะ (IMP/D และ IMP/N) และบันทึกรายงานทุกครั้ง');
  const worst=(s.problem||[])[0];
  if(worst)steps.push('ติดตามเครื่อง '+esc(worst.id)+' ที่พบ Not Ready '+worst.notReady+' ครั้ง (ระบบที่ล้มบ่อย: '+topFail(worst.fail)+')');
  else steps.push('ยังไม่พบ Kiosk ที่มีปัญหาซ้ำ — คงการตรวจสอบตามรอบปกติ');
  if((s.webPcPct||0)<100||(s.webMobilePct||0)<100)steps.push('ตรวจการแสดงผล Website ทั้ง PC ('+(s.webPcPct||0)+'%) และ Mobile ('+(s.webMobilePct||0)+'%) ที่ยังไม่พร้อมครบทุกรอบ');
  else steps.push('Website (PC/Mobile) พร้อมใช้งานครบทุกรอบที่บันทึกไว้');
  return steps.map((x,i)=>'<div class="step"><div class="step-num">'+(i+1)+'</div><div>'+x+'</div></div>').join('');
}

/* ---------- รายการรายงาน ---------- */
function renderReports(){
  const f=(filter||'').toLowerCase();
  const rows=(data.reports||[]).filter(r=>!f||((dispDate(r.date)+' '+r.shift+' '+r.officer+' '+r.issue).toLowerCase().includes(f)));
  $('content').innerHTML='<div class="toolbar"><input class="input search" value="'+esc(filter)+'" oninput="filter=this.value;render()" placeholder="ค้นหาวันที่ รอบ ผู้ตรวจ หรือปัญหา"><span class="mini">'+(data.reports||[]).length+' รายงาน</span></div>'+
    '<div class="table-wrap"><table><thead><tr><th>วันที่ตรวจสอบ</th><th>รอบ</th><th>ผู้ตรวจสอบ</th><th>Kiosk พร้อม</th><th>Readiness</th><th>Web PC</th><th>Web Mobile</th><th>ปัญหา</th><th></th></tr></thead><tbody>'+
    (rows.map(r=>'<tr><td class="nowrap">'+esc(dispDate(r.date))+'</td><td>'+esc(r.shift)+'</td><td>'+esc(r.officer)+'</td><td class="nowrap">'+r.ready+' / '+r.total+(r.itemsWait?' <span class="mini" style="color:#b45309">(⏳'+r.itemsWait+' รายการ)</span>':'')+'</td><td><span class="tag '+pctTone(r.pct)+'">'+r.pct+'%</span>'+(r.itemsWait?'<div class="mini">ตรวจได้ '+(r.checkedPct==null?'—':r.checkedPct+'%')+'</div>':'')+'</td>'+
      '<td>'+badge(r.webPc)+'</td><td>'+badge(r.webMobile)+'</td><td class="comment">'+(r.issue?esc(r.issue.slice(0,60))+(r.issue.length>60?'…':''):'<span class="mini">—</span>')+'</td>'+
      '<td class="nowrap"><button class="btn icon" onclick="openReportDetail('+r.id+')" title="ดู/แก้ไข">👁</button>'+(can('delete_report')?' <button class="btn icon danger" onclick="deleteReport('+r.id+')" title="ลบ">x</button>':'')+'</td></tr>').join('')||'<tr><td colspan="9" class="empty">ยังไม่มีรายงาน</td></tr>')+
    '</tbody></table></div>';
}
function badge(ok){return '<span class="tag '+(ok?'excellent':'critical')+'">'+(ok?'Ready':'Not Ready')+'</span>';}

/* ---------- สรุปรายเครื่อง Kiosk ---------- */
function renderKiosks(){
  const h=(data.summary&&data.summary.health)||[];
  $('content').innerHTML='<div class="notice">🖥️ <span>สรุปสุขภาพของเครื่อง Kiosk แต่ละตัวจากทุกรอบการตรวจสอบ — ดูได้ว่าเครื่องไหนมีปัญหาบ่อย และระบบใด (System/RustDesk/Network) ที่ล้มบ่อยที่สุด</span></div>'+
    '<div class="table-wrap"><table><thead><tr><th>Kiosk ID</th><th>จำนวนครั้งที่ตรวจ</th><th>Not Ready</th><th>Readiness</th><th>System fail</th><th>RustDesk fail</th><th>Network fail</th></tr></thead><tbody>'+
    (h.map(x=>'<tr><td class="kid">'+esc(x.id)+'</td><td>'+x.checks+'</td><td>'+(x.notReady?'<span class="tag weak">'+x.notReady+'</span>':'<span class="mini">0</span>')+'</td>'+
      '<td>'+(x.pct==null?'<span class="mini">—</span>':'<span class="tag '+pctTone(x.pct)+'">'+x.pct+'%</span>')+'</td>'+
      '<td>'+failCell(x.fail.system)+'</td><td>'+failCell(x.fail.rustdesk)+'</td><td>'+failCell(x.fail.network)+'</td></tr>').join('')||'<tr><td colspan="7" class="empty">ยังไม่มีข้อมูล</td></tr>')+
    '</tbody></table></div>';
}
function failCell(n){return n?('<b style="color:var(--rose)">'+n+'</b>'):'<span class="mini">0</span>';}

/* ---------- วิเคราะห์ภาพรวม ---------- */
function renderInsights(){
  const s=data.summary||{},worst=(s.problem||[])[0],reports=data.reports||[];
  // readiness รายเดือน
  const byMonth={};reports.forEach(r=>{const d=parseDate(r.date);if(!d)return;const k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');(byMonth[k]=byMonth[k]||[]).push(r.pct);});
  const monthRows=Object.entries(byMonth).sort((a,b)=>a[0]<b[0]?1:-1).slice(0,8).map(([k,arr])=>{const a=k.split('-');return [THAI_MONTHS[+a[1]-1]+' '+(+a[0]+543),Math.round(arr.reduce((x,y)=>x+y,0)/arr.length),arr.length];});
  const fail={system:0,rustdesk:0,network:0};(s.health||[]).forEach(h=>{fail.system+=h.fail.system;fail.rustdesk+=h.fail.rustdesk;fail.network+=h.fail.network;});
  const failRows=[['System',fail.system],['RustDesk',fail.rustdesk],['Network',fail.network]].sort((a,b)=>b[1]-a[1]);
  $('content').innerHTML='<div class="dash grid">'+
    '<div class="panel"><div class="panel-head"><div><div class="panel-title">วิเคราะห์ภาพรวม</div><div class="mini">สรุปจากทุกรอบการตรวจสอบ</div></div></div><div class="insight">'+
      '<div class="insight-card"><b>ภาพรวมความพร้อม</b>Readiness เฉลี่ย '+(s.avgReadiness||0)+'% จาก '+(s.total||0)+' รอบการตรวจสอบ · Website PC พร้อม '+(s.webPcPct||0)+'% · Mobile พร้อม '+(s.webMobilePct||0)+'%</div>'+
      '<div class="insight-card"><b>เครื่องที่ควรติดตาม</b>'+(worst?esc(worst.id)+' พบ Not Ready '+worst.notReady+'/'+worst.checks+' ครั้ง (ระบบที่ล้มบ่อย: '+topFail(worst.fail)+')':'ยังไม่พบเครื่องที่มีปัญหาซ้ำ')+'</div>'+
      '<div class="insight-card"><b>ระบบที่ล้มบ่อยที่สุด</b>'+(failRows[0]&&failRows[0][1]?failRows.filter(x=>x[1]).map(x=>x[0]+' ('+x[1]+' ครั้ง)').join(', '):'ไม่พบการล้มของระบบ')+'</div>'+
      '<div class="insight-card"><b>การรับแจ้งปัญหา</b>มีรอบที่บันทึกปัญหา/ข้อเสนอแนะ '+((s.issues||[]).length)+' รอบ</div>'+
    '</div></div>'+
    '<div class="panel"><div class="panel-head"><div><div class="panel-title">Readiness เฉลี่ยรายเดือน</div><div class="mini">8 เดือนล่าสุด</div></div></div>'+
      (monthRows.length?'<div class="table-wrap"><table style="min-width:auto"><thead><tr><th>เดือน</th><th>Readiness</th><th>รอบ</th></tr></thead><tbody>'+monthRows.map(m=>'<tr><td>'+esc(m[0])+'</td><td><span class="tag '+pctTone(m[1])+'">'+m[1]+'%</span></td><td>'+m[2]+'</td></tr>').join('')+'</tbody></table></div>':'<div class="empty">ยังไม่มีข้อมูล</div>')+
    '</div>'+
    '<div class="panel" style="grid-column:1/-1"><div class="panel-head"><div><div class="panel-title">บันทึกปัญหา/ข้อเสนอแนะล่าสุด</div><div class="mini">จากเจ้าหน้าที่ ตม.</div></div></div>'+
      ((s.issues||[]).length?'<div style="display:grid;gap:10px">'+(s.issues||[]).slice(0,12).map(r=>'<div class="insight-card"><b>'+esc(dispDate(r.date))+' · '+esc(r.shift)+' · '+esc(r.officer)+'</b>'+esc(r.issue)+'</div>').join('')+'</div>':'<div class="empty">ยังไม่มีบันทึกปัญหา</div>')+
    '</div></div>';
}

/* ---------- คู่มือการใช้งาน ---------- */
function renderHelp(){
  const roleNow=user.isAdmin?'admin':(user.role||'senior');
  const sec=(t,b)=>'<div class="panel"><div class="panel-title">'+t+'</div><div style="line-height:1.75;color:#28384f">'+b+'</div></div>';
  const ul=a=>'<ul style="margin:6px 0 0;padding-left:20px;line-height:1.9">'+a.map(x=>'<li>'+x+'</li>').join('')+'</ul>';
  const ol=a=>'<ol style="margin:6px 0 0;padding-left:20px;line-height:1.9">'+a.map(x=>'<li>'+x+'</li>').join('')+'</ol>';
  const eff=(role,key)=>{const c=CAPS.find(x=>x.key===key);if(perms&&perms[role]&&perms[role][key]!==undefined)return !!perms[role][key];return c?!!c.def[role]:false;};
  const ctr=v=>'<td style="text-align:center">'+v+'</td>',yn=b=>b?'✔':'—';
  let prows='<tr><td>ส่งรายงานการตรวจสอบ (ฟอร์มสาธารณะ)</td>'+ctr('✔')+ctr('✔')+ctr('✔')+ctr('✔')+'</tr>';
  prows+='<tr><td>ดูแดชบอร์ด / รายงาน / วิเคราะห์ (เข้าระบบ)</td>'+ctr('—')+ctr('✔')+ctr('✔')+ctr('✔')+'</tr>';
  CAPS.forEach(c=>{prows+='<tr><td>'+esc(c.label)+'</td>'+ctr('—')+ctr(yn(eff('senior',c.key)))+ctr(yn(eff('manager',c.key)))+ctr('✔')+'</tr>';});
  prows+='<tr><td><b>จัดการผู้ใช้ / สิทธิ์ / บันทึกการใช้งาน</b></td>'+ctr('—')+ctr('—')+ctr('—')+ctr('<b>✔</b>')+'</tr>';
  let h='';
  h+=sec('คู่มือการใช้งาน OSO-TDAC Operational Report',
    '<span class="tag neutral">เวอร์ชันระบบ '+APP_RELEASE+'</span><br><br>ระบบรายงานการตรวจสอบระบบ TDAC (Website PC+Mobile และ Kiosk IMM001–IMM020) ณ ท่าอากาศยานสุวรรณภูมิ<br>บัญชีของคุณมีสิทธิ์: <span class="tag neutral">'+esc(roleNow)+'</span><br><br>ระบบแบ่งเป็น 2 ส่วน:'+ul([
      '<b>หน้าฟอร์มรายงาน (สาธารณะ)</b> — เจ้าหน้าที่ Onsite Support กรอกรายงานได้เลย ไม่ต้องล็อกอิน',
      '<b>ระบบหลังบ้าน</b> — Senior / Manager / Admin ล็อกอินเพื่อดูสรุป ทำรายงาน และจัดการข้อมูล'
    ]));
  h+=sec('สิทธิ์การใช้งานแต่ละระดับ (ปัจจุบัน)',
    '<div class="table-wrap"><table style="min-width:auto"><thead><tr><th>ความสามารถ</th><th>ผู้กรอก<br>(สาธารณะ)</th><th>senior</th><th>manager</th><th>admin</th></tr></thead><tbody>'+prows+'</tbody></table></div><div class="mini" style="margin-top:8px">admin ปรับสิทธิ์ได้ที่เมนู "จัดการสิทธิ์" มีผลกับผู้ใช้ที่ออนไลน์ทันที</div>');
  h+=sec('A. สำหรับเจ้าหน้าที่ Onsite Support (หน้าสาธารณะ ไม่ต้องล็อกอิน)',
    ol([
      'เปิดลิงก์ระบบ จะเข้าหน้าฟอร์มรายงานทันที',
      'เลือก <b>วันที่</b>, <b>รอบ</b> (IMP/D 10:00 หรือ IMP/N 22:00) และ <b>ชื่อผู้ตรวจสอบ</b>',
      '<b>Kiosk Checklist (4 โซน)</b> — ขออนุญาต ตม. ก่อน แล้วตรวจ System / RustDesk / Network ของ IMM001–IMM020 ตามโซน และ <b>ต้องเลือก "มี/ไม่มี ตม. ประจำจุด" ให้ครบทั้ง 4 โซน</b> จึงส่งรายงานได้ (กด <b>Check All</b> เมื่อพร้อมครบ 3 รายการ)',
      'ถ้าผู้โดยสารกำลังใช้เครื่อง กดปุ่ม <b>🧍 ผู้โดยสารใช้งานอยู่</b> ระบบติ๊ก System และ Network ให้ เหลือ RustDesk เป็น ⏳ และช่องทดสอบความเร็วของเครื่องนั้นเป็นสีเทา ไม่ต้องทดสอบ',
      'กรอก <b>Network speed test</b> ของแต่ละ Kiosk ที่ทดสอบได้จริง (Download / Upload หน่วย Mbps) — ระบบแสดงและบันทึกเครือข่าย/เวอร์ชัน APK ตามเครื่องใน Remark · ช่องว่างหมายถึงยังไม่ทดสอบ ไม่นับเป็น 0',
      '<b>Website/Mobile</b> — เปิด tdac.immigration.go.th บน PC และ Mobile แล้วกดปุ่มเลือก Ready / Not Ready (ถ้า Not Ready ต้องใส่ Remark)',
      'กรอก <b>ปัญหา/ข้อเสนอแนะ</b> จากเจ้าหน้าที่ ตม. (ถ้ามี) และแนบรูปได้สูงสุด 3 รูปต่อช่อง',
      'ที่การ์ด <b>เวลาที่ตรวจสอบเสร็จ</b> พิมพ์เวลาแบบ 24 ชั่วโมง (HH:MM) หรือกด <b>ใช้เวลาปัจจุบัน</b>',
      'กด <b>ส่งรายงานการตรวจสอบ</b> → แถบสรุปด้านบนแสดง Readiness แบบ real-time',
      'ต้องการแก้/เพิ่มข้อมูลภายหลัง → เปิด <b>ลิงก์แก้ไขรายงาน</b> ท้ายอีเมล (ใช้ได้ 7 วัน เปิดได้จากทุกเครื่อง · วันที่/รอบ/ผู้ตรวจแก้ไม่ได้ · ห้ามส่งต่อ) <b>อย่าพิมพ์เพิ่มในไฟล์ DOCX</b> เพราะไม่เข้าระบบ'
    ])+'<div class="mini" style="margin-top:8px">หมายเหตุ: เครื่องเป็น <b>Not Ready</b> เมื่อ <b>System หรือ Network เป็น ✘</b> เท่านั้น · <b>RustDesk ✘ ไม่ถือว่าเครื่องไม่พร้อม</b> แต่นับ % RustDesk แยก · ⏳ ยังไม่ได้ตรวจ ไม่ใช่เครื่องเสีย · ต้องใส่ Remark ทุกครั้งที่กด ✘</div>');
  h+=sec('B. สำหรับ Senior / Manager (หลังล็อกอิน)',
    'เมนูด้านซ้าย:'+ul([
      '<b>1. แดชบอร์ด</b> — KPI (จำนวนรายงาน, Readiness เฉลี่ย, รอบล่าสุด), เครื่องที่ต้องติดตาม, จำนวนตามรอบ/ผู้ตรวจ',
      '<b>2. รายการรายงาน</b> — ดูทุกรายงาน ค้นหาได้ · กด 👁 เพื่อดู/แก้ไขรายละเอียดทั้งฉบับ · ลบได้ (ตามสิทธิ์)',
      '<b>3. สรุปรายเครื่อง Kiosk</b> — สุขภาพรายเครื่อง: จำนวนครั้งตรวจ, Not Ready, Readiness, ระบบที่ล้มบ่อย',
      '<b>4. วิเคราะห์ภาพรวม</b> — Readiness รายเดือน + ระบบที่ล้มบ่อย + บันทึกปัญหา',
      '<b>จัดการรายชื่อ</b> — เพิ่ม/ลบ/เปิด-ปิด ชื่อเจ้าหน้าที่ผู้ตรวจสอบ',
      '<b>Dashboard ทดสอบความเร็ว (admin)</b> — ค่าเฉลี่ย Download/Upload รวมทุกโซนและแยก Zone 1–4 พร้อมจำนวนเครื่องที่ทดสอบ กรองช่วงวันที่ และสรุปเป็น DOCX',
      '<b>Tools</b> — ออกรายงาน DOCX, ส่งออก CSV, รีเฟรช, เปลี่ยนรหัสผ่าน'
    ]));
  h+=sec('C. สำหรับ Admin (เพิ่มเติม)',
    'admin ทำได้ทุกอย่างของ senior/manager และมีเมนูพิเศษ:'+ul([
      '<b>จัดการผู้ใช้ระบบ</b> — เพิ่ม/เปลี่ยนสิทธิ์/ลบบัญชี + อนุมัติคำขอลงทะเบียน',
      '<b>จัดการสิทธิ์</b> — กำหนดว่า senior/manager ทำอะไรได้ (มีผลทันที)',
      '<b>บันทึกการใช้งานระบบ (Audit Log)</b> — ประวัติการเพิ่ม/แก้/ลบ/เข้าระบบ',
      '<b>อีเมลที่ส่งออก</b> — ประวัติอีเมลรายงานทุกฉบับที่ระบบส่ง (ผู้ส่ง ผู้รับ หัวเรื่อง ไฟล์แนบ สถานะ ส่งแล้ว/ไม่สำเร็จ/ถูกบล็อก) ค้นหาได้',
      '<b>ตั้งค่าส่งอีเมลอัตโนมัติ</b> — ส่งรายงาน DOCX ของเดือนก่อนหน้าอัตโนมัติ 1 ครั้ง/เดือน'
    ]));
  h+=sec('D. รายงานและการส่งออก',
    ul([
      '<b>รายงาน DOCX</b> — เมนู Tools หรือปุ่มมุมขวาบน → เลือกรายวัน/รายเดือน/รายปี → ได้ไฟล์ Word: KPI + ตารางสรุปความเร็วเครือข่าย TDAC + กราฟ Not Ready รายเครื่อง + ตารางสรุป + บันทึกปัญหา · รายงานรอบแยกรายการ Kiosk ตามโซน',
      '<b>ส่งออก CSV</b> — ทุกรายงานเปิดใน Excel ได้',
      '<b>ส่งอีเมล (DOCX)</b> — ในหน้าต่างรายงาน กรอกอีเมลผู้รับ → ส่งแนบไฟล์ DOCX (ตั้งค่า Brevo ก่อน — ดู SEND-EMAIL.md)',
      '<b>ส่งอัตโนมัติทุกเดือน</b> — เมนู "ตั้งค่าส่งอีเมลอัตโนมัติ" (admin) ดู AUTO-REPORT.md'
    ]));
  $('content').innerHTML=h;
}

/* ---------- จัดการรายชื่อเจ้าหน้าที่ ---------- */
async function renderDirectory(){
  $('content').innerHTML=LOADING;
  const {data:o,error}=await sb.from('officers').select('*').order('name');
  if(error){$('content').innerHTML='<div class="empty">โหลดรายชื่อไม่สำเร็จ</div>';return;}
  const items=o||[];
  $('content').innerHTML='<div class="panel"><div class="panel-head"><div><div class="panel-title">เจ้าหน้าที่ Onsite Support (ผู้ตรวจสอบ)</div><div class="mini">'+items.length+' รายชื่อ · ปิดใช้งานจะไม่แสดงในฟอร์มสาธารณะ · <b>อีเมล</b> = ที่อยู่รับรายงาน PDF อัตโนมัติจากฟอร์ม</div></div></div>'+
    '<div class="dir-add"><input class="input" id="add_officer" placeholder="พิมพ์ชื่อแล้วกดเพิ่ม" onkeydown="if(event.key===\'Enter\')addOfficer()"><button class="btn primary" onclick="addOfficer()">เพิ่ม</button></div>'+
    '<div class="dir-list">'+(items.map(it=>'<div class="dir-item" style="align-items:center"><div style="flex:1;min-width:0"><div>'+esc(it.name)+(it.active?'':' <span class="tag neutral">ปิดใช้งาน</span>')+'</div><input class="input" type="email" style="min-height:34px;margin-top:6px;max-width:300px" value="'+esc(it.email||'')+'" placeholder="อีเมลรับรายงาน PDF (เช่น name@example.com)" onchange="setOfficerEmail('+it.id+',this.value)"></div><div style="display:flex;gap:6px;flex-shrink:0"><button class="btn sm" onclick="toggleOfficer('+it.id+','+(it.active?'false':'true')+')">'+(it.active?'ปิดใช้งาน':'เปิดใช้งาน')+'</button><button class="btn icon danger" title="ลบ" onclick="delOfficer('+it.id+')">x</button></div></div>').join('')||'<div class="empty">ยังไม่มีรายชื่อ</div>')+'</div></div>';
}
async function setOfficerEmail(id,email){
  email=(email||'').trim().toLowerCase();
  if(email&&!/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/.test(email))return toast('รูปแบบอีเมลไม่ถูกต้อง',true);
  const {error}=await sb.from('officers').update({email:email||null}).eq('id',id);
  if(error)return toast('บันทึกอีเมลไม่สำเร็จ: '+error.message,true);
  logAction('update','officer','id='+id+' email='+(email||'(ลบ)'));toast('บันทึกอีเมลแล้ว');
}
function nkey(s){return String(s||'').trim().replace(/\s+/g,' ').toLowerCase();}
async function addOfficer(){
  const el=$('add_officer'),name=(el.value||'').trim().replace(/\s+/g,' ');if(!name)return toast('กรุณากรอกชื่อ',true);
  const {data:ex}=await sb.from('officers').select('name');if((ex||[]).some(x=>nkey(x.name)===nkey(name)))return toast('มีชื่อ "'+name+'" อยู่แล้ว',true);
  const {error}=await sb.from('officers').insert({name});if(error)return toast('เพิ่มไม่สำเร็จ: '+error.message,true);
  el.value='';logAction('create','officer',name);toast('เพิ่มแล้ว');renderDirectory();
}
async function toggleOfficer(id,active){
  const {error}=await sb.from('officers').update({active}).eq('id',id);if(error)return toast('อัปเดตไม่สำเร็จ: '+error.message,true);
  logAction('update','officer','id='+id+' active='+active);renderDirectory();
}
async function delOfficer(id){
  if(!confirm('ลบรายชื่อนี้?'))return;const {error}=await sb.from('officers').delete().eq('id',id);if(error)return toast('ลบไม่สำเร็จ: '+error.message,true);
  logAction('delete','officer','id='+id);toast('ลบแล้ว');renderDirectory();
}

/* ---------- Modal รายละเอียด/แก้ไขรายงาน ---------- */
function openReportDetail(id){
  detailId=Number(id);const r=(data.reports||[]).find(x=>x.id===detailId);if(!r)return toast('ไม่พบรายงาน',true);
  if((r.kiosks||[]).length!==r.total)return toast('โหลดข้อมูลรายเครื่องไม่ครบ กรุณารีเฟรช — ไม่เปิดแก้ไขเพื่อป้องกันข้อมูลเดิมถูกทับ',true);
  const editable=can('edit_report');
  $('rdTitle').textContent=(editable?'แก้ไขรายงาน':'รายละเอียดรายงาน')+' · '+dispDate(r.date);
  $('rdSub').textContent='รอบ '+r.shift+(r.inspectStart?' · เวลา '+r.inspectStart+(r.inspectEnd?'–'+r.inspectEnd:''):'')+' · ผู้ตรวจ '+r.officer+' · บันทึกเมื่อ '+r.created;
  const dis=editable?'':' disabled';
  let b='<div class="form-grid">'+
    '<div class="field"><label class="label">วันที่ตรวจสอบ</label><input type="date" class="input" id="rdDate" value="'+esc(r.date)+'"'+dis+'></div>'+
    '<div class="field"><label class="label">รอบการตรวจสอบ</label><select class="input" id="rdShift"'+dis+'>'+SHIFTS.map(s=>'<option value="'+esc(s)+'"'+(s===r.shift?' selected':'')+'>'+esc(s)+'</option>').join('')+'</select></div></div>'+
    '<div class="form-grid"><div class="field"><label class="label">เวลาเริ่มตรวจ</label><input type="text" class="input time24" id="rdStart" inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" value="'+esc(r.inspectStart||'')+'"'+dis+'></div>'+
    '<div class="field"><label class="label">ตรวจเสร็จเวลา</label><input type="text" class="input time24" id="rdEnd" inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" value="'+esc(r.inspectEnd||'')+'"'+dis+'></div></div>'+
    '<div class="field"><label class="label">ชื่อเจ้าหน้าที่ผู้ตรวจสอบ</label><select class="input" id="rdOfficer"'+dis+'>'+
      [r.officer].concat((data.officers||[]).filter(n=>n!==r.officer)).map(n=>'<option value="'+esc(n)+'"'+(n===r.officer?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select></div>'+
    '<div class="sumbar" style="margin:6px 0 14px;grid-template-columns:repeat(3,1fr)">'+
      // % รายหัวข้อ — ตัวหารคือเครื่องที่ตรวจหัวข้อนั้นได้ (ตัด ⏳ ออก)
      ((r.per||[]).map(p=>'<div class="sumchip pct" title="'+esc(p.l)+': ผ่าน '+p.ok+' · ใช้งานไม่ได้ '+p.no+' · ยังไม่ได้ตรวจ '+p.wait+'"><div class="n">'+(p.pct==null?'—':p.pct+'%')+'</div><div class="l">'+esc(p.l)+'</div><div class="s">'+p.ok+'/'+p.checked+' ตรวจได้'+(p.wait?(' · ⏳'+p.wait):'')+'</div></div>').join(''))+
      '<div class="sumchip"><div class="n">'+r.total+'</div><div class="l">Kiosks</div><div class="s">เครื่อง</div></div>'+
      '<div class="sumchip"><div class="n" style="color:#b45309">'+(r.itemsWait||0)+'</div><div class="l">ยังไม่ได้ตรวจ</div><div class="s">'+esc(waitBreakdownText(r.per,r.pax))+'</div></div>'+
      '<div class="sumchip pct" title="'+(r.itemsChecked==null?'':r.itemsChecked+' / '+r.itemsTotal+' รายการ')+'"><div class="n">'+(r.coveragePct==null?'—':r.coveragePct+'%')+'</div><div class="l">ความครบถ้วนการตรวจ</div><div class="s">'+(r.itemsChecked==null?'—':r.itemsChecked+'/'+r.itemsTotal+' รายการ')+'</div></div>'+
      '<div class="sumchip ok"><div class="n">'+r.ready+'</div><div class="l">พร้อมใช้งาน</div><div class="s">Not Ready '+r.notReady+' เครื่อง</div></div>'+
      '<div class="sumchip"><div class="n" style="font-size:16px;color:'+(r.webPc?'var(--green)':'var(--rose)')+'">'+(r.webPc?'Ready':'Not Ready')+'</div><div class="l">Website (PC)</div></div>'+
      '<div class="sumchip"><div class="n" style="font-size:16px;color:'+(r.webMobile?'var(--green)':'var(--rose)')+'">'+(r.webMobile?'Ready':'Not Ready')+'</div><div class="l">Website (Mobile)</div></div></div>'+
    timelineHtml(r)+
    '<div style="overflow:auto"><table class="ktable"><thead><tr><th style="width:90px">Kiosk</th><th>System / RustDesk / Network</th><th style="min-width:150px">Remark</th></tr></thead><tbody id="rdKioskBody">'+kioskRowsHtml()+'</tbody></table></div>'+
    '<div style="overflow:auto;margin-top:12px"><table class="ktable"><thead><tr><th style="width:150px">Platform</th><th style="width:140px">System Ready</th><th>Remark</th></tr></thead><tbody>'+
      '<tr><td class="kid">Website (PC)</td><td><label class="chk webchk'+(r.webPc?' on':' off')+'"><input type="checkbox" id="rdWebPc"'+(r.webPc?' checked':'')+dis+' onchange="webLbl(this)"><span>'+(r.webPc?'✓ Ready':'✘ Not Ready')+'</span></label></td><td><textarea class="remark-input" id="rdWebPcRemark"'+dis+' oninput="autoGrow(this)">'+esc(r.webPcRemark)+'</textarea><div class="photo-box" id="rdPhoto-web-pc"></div></td></tr>'+
      '<tr><td class="kid">Website (Mobile)</td><td><label class="chk webchk'+(r.webMobile?' on':' off')+'"><input type="checkbox" id="rdWebMobile"'+(r.webMobile?' checked':'')+dis+' onchange="webLbl(this)"><span>'+(r.webMobile?'✓ Ready':'✘ Not Ready')+'</span></label></td><td><textarea class="remark-input" id="rdWebMobileRemark"'+dis+' oninput="autoGrow(this)">'+esc(r.webMobileRemark)+'</textarea><div class="photo-box" id="rdPhoto-web-mobile"></div></td></tr>'+
    '</tbody></table></div>'+
    '<div class="field" style="margin-top:14px"><label class="label">ปัญหา / ข้อเสนอแนะ</label><textarea class="input" id="rdIssue"'+dis+' style="min-height:90px">'+esc(r.issue)+'</textarea><div class="photo-box" id="rdPhoto-issue"></div></div>';
  $('rdBody').innerHTML=b;
  photoReadonly=!editable;resetPhotos();
  photoState.issue=(r.issuePhotos||[]).slice();photoState['web-pc']=(r.webPcPhotos||[]).slice();photoState['web-mobile']=(r.webMobilePhotos||[]).slice();
  setKiosks('rdKioskBody',r.kiosks);
  renderPhotos('issue','rdKioskBody');renderPhotos('web-pc','rdKioskBody');renderPhotos('web-mobile','rdKioskBody');
  if(!editable)$('rdKioskBody').querySelectorAll('input,textarea,button').forEach(el=>{if(el.tagName==='BUTTON')el.style.display='none';else el.disabled=true;});
  let foot='<button class="btn" onclick="closeReportDetail()">ปิด</button>';
  if(can('delete_report'))foot='<button class="btn danger" onclick="deleteReport('+r.id+',true)">ลบรายงาน</button>'+foot;
  if(editable)foot+='<button class="btn primary" id="rdSaveBtn" onclick="saveReportDetail()">บันทึกการแก้ไข</button>';
  $('rdFoot').innerHTML=foot;
  bindTime24($('reportDetailModal'));
  $('reportDetailModal').classList.add('open');
}
function closeReportDetail(){$('reportDetailModal').classList.remove('open');detailId=0;}
async function saveReportDetail(){
  if(!validateSpeedFields($('rdKioskBody')))return;
  if(!detailId)return;
  const date=$('rdDate').value,shift=$('rdShift').value,officer=$('rdOfficer').value;
  if(!date||!shift||!officer)return toast('กรอกวันที่ รอบ และผู้ตรวจให้ครบ',true);
  let rdStartValue,rdEndValue;try{rdStartValue=timeInputValue('rdStart');rdEndValue=timeInputValue('rdEnd');}catch(e){return;}
  for(const [cb,rm] of [['rdWebPc','rdWebPcRemark'],['rdWebMobile','rdWebMobileRemark']])if(!$(cb).checked&&!($(rm).value||'').trim()){$(rm).classList.add('invalidf');try{$(rm).focus();}catch(_){}return toast('Website ที่ "ไม่พร้อม" (Not Ready) ต้องระบุ Remark เหตุผล',true);}
  const kiosks=readKiosks('rdKioskBody'),st=readinessStats(kiosks,KIOSK_COUNT);
  $('rdSaveBtn').disabled=true;
  const upd={report_date:date,shift,officer,
    inspect_start:rdStartValue||null,inspect_end:rdEndValue||null,
    web_pc_ready:!!$('rdWebPc').checked,web_pc_remark:($('rdWebPcRemark').value||'').trim()||null,
    web_mobile_ready:!!$('rdWebMobile').checked,web_mobile_remark:($('rdWebMobileRemark').value||'').trim()||null,
    issue_log:($('rdIssue').value||'').trim()||null,
    issue_photos:(photoState.issue||[]).slice(),web_pc_photos:(photoState['web-pc']||[]).slice(),web_mobile_photos:(photoState['web-mobile']||[]).slice(),
    kiosks_total:KIOSK_COUNT,kiosks_ready:st.ready,kiosks_pending:st.pending,readiness_pct:st.pct};
  const {error}=await sb.from('reports').update(upd).eq('id',detailId);
  if(error){$('rdSaveBtn').disabled=false;return toast('บันทึกไม่สำเร็จ: '+error.message,true);}
  // แทนที่ report_kiosks ทั้งชุด (ลบเก่า + ใส่ใหม่)
  await sb.from('report_kiosks').delete().eq('report_id',detailId);
  const rows=kiosks.map(k=>Object.assign({report_id:detailId},k));
  const {error:ke}=await sb.from('report_kiosks').insert(rows);
  $('rdSaveBtn').disabled=false;
  if(ke)return toast('บันทึก Kiosk ไม่สำเร็จ: '+ke.message,true);
  logAction('update','report','id='+detailId+' '+date+' '+shift);
  toast('บันทึกการแก้ไขแล้ว');closeReportDetail();refresh();
}
async function deleteReport(id,fromModal){
  if(!can('delete_report'))return toast('คุณไม่มีสิทธิ์ลบรายงาน',true);
  if(!confirm('ลบรายงานการตรวจสอบนี้? (ลบรายละเอียด Kiosk ทั้งหมดด้วย)\nการลบนี้ย้อนกลับไม่ได้'))return;
  const {error}=await sb.from('reports').delete().eq('id',id);
  if(error)return toast('ลบไม่สำเร็จ: '+error.message,true);
  logAction('delete','report','id='+id);toast('ลบรายงานแล้ว');if(fromModal)closeReportDetail();refresh();
}

/* ---------- ส่งออก CSV ---------- */
async function exportCSV(){
  await ensureFresh();
  const head=['วันที่','รอบ','ผู้ตรวจสอบ','Kiosk พร้อม','Kiosk ทั้งหมด','ยังไม่ได้ตรวจ (รายการ)','Readiness %','ความครบถ้วนการตรวจ %','ผ่านเฉพาะที่ตรวจได้ %']
    .concat(SUBSYS.map(s=>s.l+' %'),SUBSYS.map(s=>s.l+' (ผ่าน/ตรวจได้)'),['Web PC','Web Mobile','ปัญหา/ข้อเสนอแนะ','บันทึกเมื่อ']);
  const rows=(data.reports||[]).map(r=>{
    const per=r.per||[];const pick=(t,f)=>{const p=per.filter(x=>x.t===t)[0];return p?f(p):'';};
    return [dispDate(r.date),r.shift,r.officer,r.ready,r.total,r.itemsWait||0,r.pct,(r.coveragePct==null?'':r.coveragePct),(r.checkedPct==null?'':r.checkedPct)]
      .concat(SUBSYS.map(s=>pick(s.t,p=>p.pct==null?'':p.pct)),SUBSYS.map(s=>pick(s.t,p=>p.ok+'/'+p.checked)),
        [r.webPc?'Ready':'Not Ready',r.webMobile?'Ready':'Not Ready',r.issue||'',r.created]);
  });
  const csv=[head].concat(rows).map(row=>row.map(v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"').join(',')).join('\n');
  const blob=new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8;'}),a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download='OSO_TDAC_Reports_'+new Date().toISOString().slice(0,10)+'.csv';a.click();toast('ส่งออกแล้ว');
}

/* ============================================================
   จัดการผู้ใช้ระบบ / สิทธิ์ / Audit (reuse จาก OSO Evaluation)
   ============================================================ */
async function adminFn(body){
  try{const {data,error}=await sb.functions.invoke('admin-users',{body});
    if(error){let msg=error.message||'error';try{if(error.context&&typeof error.context.json==='function'){const j=await error.context.json();if(j&&j.error)msg=j.error;}}catch(_){}return {error:msg};}
    if(data&&data.error)return {error:data.error};return {data:data||{}};
  }catch(ex){return {error:String((ex&&ex.message)||ex)};}
}
async function renderUsers(){
  if(!user.isAdmin){toast('เฉพาะผู้ดูแลระบบ (admin)',true);view='dashboard';return render();}
  $('content').innerHTML=LOADING;
  const r=await adminFn({action:'list'});
  if(r.error){$('content').innerHTML='<div class="panel"><div class="panel-title">จัดการผู้ใช้ระบบ</div><div class="empty" style="text-align:left;line-height:1.7">เรียกใช้ Edge Function ไม่สำเร็จ<br><b>'+esc(r.error)+'</b><br><br>ตรวจว่า: 1) deploy ฟังก์ชัน <code>admin-users</code> แล้ว 2) ตั้งความลับ <code>ADMIN_EMAILS="'+esc(user.email)+'"</code> (ดู USER-MANAGEMENT.md)</div></div>';return;}
  const users=(r.data&&r.data.users)||[];
  let pmap={};try{const {data:profs}=await sb.from('profiles').select('email,display_name');(profs||[]).forEach(p=>pmap[p.email]=p.display_name||'');}catch(e){}
  let reqs=[];try{const {data:rq}=await sb.from('access_requests').select('*').eq('status','pending').order('created_at',{ascending:false});reqs=rq||[];}catch(e){}
  const reqPanel='<div class="panel" style="margin-top:16px"><div class="panel-title">คำขอลงทะเบียน (รออนุมัติ) ('+reqs.length+')</div><div class="mini" style="margin-bottom:8px">อนุมัติ = กำหนดสิทธิ์ + เปิดให้เข้าใช้งาน · ปฏิเสธ = ลบบัญชีคำขอ</div>'+
    (reqs.length?'<div class="table-wrap"><table><thead><tr><th>อีเมล</th><th>ชื่อ-นามสกุล</th><th>เหตุผล</th><th>วันที่ขอ</th><th>อนุมัติเป็น</th><th></th></tr></thead><tbody>'+
      reqs.map(q=>{const uid=(users.find(u=>u.email===q.email)||{}).id||'';return '<tr><td><b>'+esc(q.email)+'</b></td><td>'+esc(q.full_name||'-')+'</td><td>'+esc(q.reason||'-')+'</td><td class="nowrap">'+esc(q.created_at?fmtDateTime24(q.created_at,true):'-')+'</td><td><select class="input" id="rqrole'+q.id+'" style="min-height:34px;width:auto;padding:4px 10px"><option value="senior">senior</option><option value="manager">manager</option><option value="admin">admin</option></select></td><td class="nowrap"><button class="btn primary sm" onclick="approveRequest('+q.id+',\''+js(q.email)+'\',\''+uid+'\')">อนุมัติ</button> <button class="btn danger sm" onclick="rejectRequest('+q.id+',\''+js(q.email)+'\',\''+uid+'\')">ปฏิเสธ</button></td></tr>';}).join('')+'</tbody></table></div>':'<div class="empty">ไม่มีคำขอรออนุมัติ</div>')+'</div>';
  const roleSel=(id,rr)=>'<select onchange="setUserRole(\''+id+'\',this.value)" class="input" style="min-height:34px;width:auto;padding:4px 10px">'+(rr==='pending'?'<option value="" selected disabled>pending (ยังไม่อนุมัติ)</option>':'')+['admin','senior','manager'].map(x=>'<option value="'+x+'"'+(x===rr?' selected':'')+'>'+x+'</option>').join('')+'</select>';
  $('content').innerHTML=
    '<div class="panel"><div class="panel-head"><div><div class="panel-title">เพิ่มผู้ใช้ใหม่</div><div class="mini">สร้างบัญชี + กำหนดสิทธิ์</div></div></div>'+
    '<div class="form-grid"><div class="field"><label class="label">Email</label><input class="input" id="nuEmail" type="email" placeholder="user@example.com"></div><div class="field"><label class="label">รหัสผ่าน</label><div style="position:relative"><input class="input" id="nuPass" type="password" placeholder="เช่น Onsite@2026" style="padding-right:46px"><button type="button" onclick="togglePass(\'nuPass\',this)" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:0;cursor:pointer;font-size:19px;line-height:1;padding:6px;color:#64748b">👁</button></div></div></div>'+
    '<div style="display:flex;gap:10px;align-items:flex-end;margin-top:12px"><div class="field" style="margin:0"><label class="label">สิทธิ์</label><select class="input" id="nuRole" style="width:auto"><option value="senior">senior</option><option value="manager">manager</option><option value="admin">admin</option></select></div><button class="btn primary" onclick="addUser()">+ เพิ่มผู้ใช้</button></div></div>'+
    reqPanel+
    '<div class="panel" style="margin-top:16px"><div class="panel-title">ผู้ใช้ทั้งหมด ('+users.length+')</div><div class="mini" style="margin-bottom:8px">แก้ "ชื่อที่แสดง" แล้วคลิกออกจากช่อง = บันทึกอัตโนมัติ</div><div class="table-wrap"><table><thead><tr><th>Email</th><th>ชื่อที่แสดง</th><th>สิทธิ์</th><th>เข้าระบบล่าสุด</th><th></th></tr></thead><tbody>'+
    (users.map(u=>'<tr><td><b>'+esc(u.email)+'</b>'+(u.email===user.email?' <span class="tag neutral">คุณ</span>':'')+'</td><td><input class="input" style="min-height:32px;width:180px" value="'+esc(pmap[u.email]||'')+'" placeholder="เช่น นางสาวณัฏฐา ..." onchange="setDisplayName(\''+js(u.email)+'\',this.value)"></td><td>'+roleSel(u.id,u.role)+'</td><td class="nowrap">'+esc(u.last_sign_in_at?fmtDateTime24(u.last_sign_in_at,true):'-')+'</td><td class="nowrap">'+(u.email===user.email?'':'<button class="btn danger sm" onclick="deleteUser(\''+u.id+'\',\''+js(u.email)+'\')">ลบ</button>')+'</td></tr>').join('')||'<tr><td colspan="5" class="empty">ไม่มีผู้ใช้</td></tr>')+
    '</tbody></table></div></div>';
}
async function addUser(){
  const raw=($('nuEmail').value||'');const email=raw.normalize('NFKC').replace(/[^\x21-\x7E]/g,'').toLowerCase();
  const pass=$('nuPass').value||'',role=$('nuRole').value;
  if(!/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/.test(email))return toast('รูปแบบอีเมลไม่ถูกต้อง: '+(email||'(ว่าง)'),true);
  if(pass.length<6)return toast('รหัสผ่านอย่างน้อย 6 ตัวอักษร',true);
  const r=await adminFn({action:'create',email,password:pass,role});if(r.error)return toast('เพิ่มไม่สำเร็จ: '+r.error,true);
  logAction('user_create','user',email+' ('+role+')');toast('เพิ่มผู้ใช้ '+email+' แล้ว');renderUsers();
}
async function setUserRole(id,role){const r=await adminFn({action:'updateRole',id,role});if(r.error)return toast('เปลี่ยนสิทธิ์ไม่สำเร็จ: '+r.error,true);logAction('user_role','user',id+' → '+role);toast('อัปเดตสิทธิ์เป็น '+role+' แล้ว');}
async function deleteUser(id,email){if(!confirm('ลบบัญชีผู้ใช้ '+email+'?'))return;const r=await adminFn({action:'delete',id});if(r.error)return toast('ลบไม่สำเร็จ: '+r.error,true);logAction('user_delete','user',email);toast('ลบผู้ใช้แล้ว');renderUsers();}
async function approveRequest(reqId,email,uid){
  const sel=$('rqrole'+reqId);const role=(sel&&sel.value)||'senior';
  if(!uid)return toast('ไม่พบบัญชีของ '+email+' — ลองรีเฟรช',true);
  const r=await adminFn({action:'approve',id:uid,email,role});if(r.error)return toast('อนุมัติไม่สำเร็จ: '+r.error,true);
  try{await sb.from('access_requests').update({status:'approved',reviewed_by:user.email,reviewed_at:new Date().toISOString()}).eq('id',reqId);}catch(e){}
  logAction('user_approve','user',email+' ('+role+')');toast('อนุมัติ '+email+' เป็น '+role+' แล้ว'+(r.data&&r.data.mailed?' (ส่งอีเมลแล้ว)':''));renderUsers();
}
async function rejectRequest(reqId,email,uid){
  if(!confirm('ปฏิเสธคำขอของ '+email+'? (บัญชีจะถูกลบ)'))return;
  if(uid){const r=await adminFn({action:'delete',id:uid});if(r.error&&!/not.*found|no.*user/i.test(r.error))console.warn('reject delete:',r.error);}
  try{await sb.from('access_requests').update({status:'rejected',reviewed_by:user.email,reviewed_at:new Date().toISOString()}).eq('id',reqId);}catch(e){}
  logAction('user_reject','user',email);toast('ปฏิเสธคำขอแล้ว');renderUsers();
}
async function setDisplayName(email,name){
  name=(name||'').trim();const {error}=await sb.from('profiles').upsert({email,display_name:name||null,updated_at:new Date().toISOString()},{onConflict:'email'});
  if(error)return toast('บันทึกชื่อไม่สำเร็จ: '+error.message,true);
  logAction('update','user','ชื่อที่แสดง: '+email+' = '+(name||'(ลบ)'));toast('บันทึกชื่อที่แสดงแล้ว');
  if(email===user.email){user.displayName=name||user.email;hydrateUser();}
}
async function renderAudit(){
  if(!user.isAdmin){toast('เฉพาะผู้ดูแลระบบ (admin)',true);view='dashboard';return render();}
  $('content').innerHTML=LOADING;
  const {data,error}=await sb.from('audit_log').select('*').order('created_at',{ascending:false}).limit(500);
  if(error){$('content').innerHTML='<div class="panel"><div class="panel-title">บันทึกการใช้งานระบบ</div><div class="empty" style="text-align:left;line-height:1.7">อ่านบันทึกไม่สำเร็จ: <b>'+esc(error.message)+'</b><br>ตรวจว่ารัน schema.sql และตั้ง role=admin แล้วออก-เข้าระบบใหม่</div></div>';return;}
  const rows=data||[];
  const actMap={create:'เพิ่ม',update:'แก้ไข',delete:'ลบ',login:'เข้าระบบ',permissions:'แก้ไขสิทธิ์',user_create:'เพิ่มผู้ใช้',user_role:'เปลี่ยนสิทธิ์ผู้ใช้',user_delete:'ลบผู้ใช้',user_approve:'อนุมัติผู้ใช้',user_reject:'ปฏิเสธผู้ใช้',password:'เปลี่ยนรหัสผ่าน',email:'ส่งอีเมลรายงาน'};
  const f=(filter||'').toLowerCase();
  const v2=rows.filter(r=>!f||((r.actor||'')+' '+(r.action||'')+' '+(r.entity||'')+' '+(r.detail||'')).toLowerCase().includes(f));
  $('content').innerHTML='<div class="toolbar"><input class="input search" value="'+esc(filter)+'" oninput="filter=this.value;render()" placeholder="ค้นหาผู้ใช้ การกระทำ หรือรายละเอียด"><button class="btn" onclick="filter=\'\';renderAudit()">รีเฟรช</button><span class="mini">'+rows.length+' รายการล่าสุด</span></div>'+
    '<div class="table-wrap"><table><thead><tr><th>เวลา</th><th>ผู้ใช้</th><th>การกระทำ</th><th>ส่วน</th><th>รายละเอียด</th></tr></thead><tbody>'+
    (v2.map(r=>'<tr><td class="nowrap">'+esc(fmtDateTime24(r.created_at,true))+'</td><td>'+esc(r.actor||'-')+'</td><td><span class="tag neutral">'+esc(actMap[r.action]||r.action)+'</span></td><td>'+esc(r.entity||'-')+'</td><td class="comment">'+esc(r.detail||'-')+'</td></tr>').join('')||'<tr><td colspan="5" class="empty">ยังไม่มีบันทึก</td></tr>')+
    '</tbody></table></div>';
}
// ponytail: shows the latest 500 sends; add date filter/pagination if the log outgrows that.
async function renderEmails(){
  if(!user.isAdmin){toast('เฉพาะผู้ดูแลระบบ (admin)',true);view='dashboard';return render();}
  $('content').innerHTML=LOADING;
  const {data,error}=await sb.from('email_log').select('*').order('created_at',{ascending:false}).limit(500);
  if(error){$('content').innerHTML='<div class="panel"><div class="panel-title">อีเมลที่ส่งออก</div><div class="empty" style="text-align:left;line-height:1.7">อ่านประวัติไม่สำเร็จ: <b>'+esc(error.message)+'</b><br>ต้องรัน <code>migration-email-log.sql</code> ใน Supabase SQL Editor และ deploy ฟังก์ชัน send-report / send-public-report ก่อน</div></div>';return;}
  const rows=data||[],st={sent:['ผู้ให้บริการรับคำขอ','neutral'],failed:['ส่งไม่สำเร็จ','bad'],blocked:['ถูกบล็อก','bad']};
  const f=(filter||'').toLowerCase();
  const v2=rows.filter(r=>!f||[r.actor,r.recipients,r.subject,r.filenames,r.message,r.error,r.status,r.fn].join(' ').toLowerCase().includes(f));
  const n=s=>rows.filter(r=>r.status===s).length;
  $('content').innerHTML='<div class="toolbar"><input class="input search" value="'+esc(filter)+'" oninput="filter=this.value;render()" placeholder="ค้นหาผู้ส่ง ผู้รับ หัวเรื่อง ไฟล์ หรือข้อความ"><button class="btn" onclick="filter=\'\';renderEmails()">รีเฟรช</button><span class="mini">'+rows.length+' รายการล่าสุด · ผู้ให้บริการรับคำขอ '+n('sent')+' · ไม่สำเร็จ '+n('failed')+' · ถูกบล็อก '+n('blocked')+' (การรับคำขอไม่ยืนยันการส่งถึงปลายทาง ตรวจสอบสถานะใน Brevo Logs)</span></div>'+
    '<div class="table-wrap"><table><thead><tr><th>เวลา</th><th>สถานะ</th><th>Brevo Message ID</th><th>ผู้ส่ง</th><th>ผู้รับ</th><th>หัวเรื่อง</th><th>ไฟล์แนบ</th><th>ข้อความ / สาเหตุ</th></tr></thead><tbody>'+
    (v2.map(r=>{const s=st[r.status]||[r.status,'neutral'];return '<tr><td class="nowrap">'+esc(fmtDateTime24(r.created_at,true))+'</td><td><span class="tag '+s[1]+'">'+esc(s[0])+'</span></td><td>'+esc(r.provider_ref||'-')+'</td><td>'+esc(r.actor||(r.fn==='send-public-report'?'ฟอร์มสาธารณะ':'-'))+'</td><td>'+esc(r.recipients||'-')+'</td><td>'+esc(r.subject||'-')+'</td><td>'+esc(r.filenames||'-')+'</td><td class="comment">'+(r.error?'<b>'+esc(r.error)+'</b><br>':'')+esc(r.message||'')+'</td></tr>';}).join('')||'<tr><td colspan="8" class="empty">ยังไม่มีประวัติการส่งอีเมล</td></tr>')+
    '</tbody></table></div>';
}
function renderPerms(){
  if(!user.isAdmin){toast('เฉพาะผู้ดูแลระบบ (admin)',true);view='dashboard';return render();}
  const cell=(role,c)=>{const cur=(perms[role]&&perms[role][c.key]!==undefined)?!!perms[role][c.key]:!!c.def[role];return '<input type="checkbox" data-role="'+role+'" data-cap="'+c.key+'"'+(cur?' checked':'')+' style="width:18px;height:18px;cursor:pointer">';};
  $('content').innerHTML='<div class="panel"><div class="panel-head"><div><div class="panel-title">จัดการสิทธิ์การใช้งาน</div><div class="mini">กำหนดว่าแต่ละบทบาททำอะไรได้ · admin มีสิทธิ์ทุกอย่างเสมอ</div></div><button class="btn primary" onclick="savePerms()">บันทึกสิทธิ์</button></div>'+
    '<div class="table-wrap"><table style="min-width:auto"><thead><tr><th>ความสามารถ</th><th style="text-align:center">senior</th><th style="text-align:center">manager</th><th style="text-align:center">admin</th></tr></thead><tbody>'+
    CAPS.map(c=>'<tr><td>'+esc(c.label)+'</td><td style="text-align:center">'+cell('senior',c)+'</td><td style="text-align:center">'+cell('manager',c)+'</td><td style="text-align:center">✔</td></tr>').join('')+
    '<tr style="opacity:.7"><td>จัดการผู้ใช้ / สิทธิ์ / บันทึกการใช้งาน</td><td style="text-align:center">—</td><td style="text-align:center">—</td><td style="text-align:center">✔</td></tr>'+
    '</tbody></table></div></div>';
}
async function savePerms(){
  const next={senior:{},manager:{}};
  document.querySelectorAll('#content input[type=checkbox][data-cap]').forEach(b=>{next[b.dataset.role][b.dataset.cap]=b.checked;});
  const {error}=await sb.from('app_settings').upsert({key:'permissions',value:next,updated_at:new Date().toISOString()},{onConflict:'key'});
  if(error)return toast('บันทึกไม่สำเร็จ: '+error.message,true);
  perms=next;logAction('permissions','permissions','update');applyRoleUI();toast('บันทึกสิทธิ์แล้ว');
}

/* ============================================================
   รายงาน DOCX (สร้างในเบราว์เซอร์ด้วย JSZip) — เนื้อหา TDAC
   ============================================================ */
function dEsc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'');}
function dRun(text,o){o=o||{};const sz=Math.round((o.sz||22)*1.3);const rpr='<w:rPr><w:rFonts w:ascii="TH Sarabun New" w:hAnsi="TH Sarabun New" w:cs="TH Sarabun New"/>'+(o.bold?'<w:b/><w:bCs/>':'')+'<w:color w:val="'+(o.color||'1f2937')+'"/><w:sz w:val="'+sz+'"/><w:szCs w:val="'+sz+'"/></w:rPr>';const lines=String(text==null?'':text).split('\n');let out='';for(let i=0;i<lines.length;i++){if(i>0)out+='<w:r>'+rpr+'<w:br/></w:r>';out+='<w:r>'+rpr+'<w:t xml:space="preserve">'+dEsc(lines[i])+'</w:t></w:r>';}return out;}
function dPar(text,o){o=o||{};const jc=o.align?'<w:jc w:val="'+o.align+'"/>':'';const shd=o.fill?'<w:shd w:val="clear" w:color="auto" w:fill="'+o.fill+'"/>':'';const ind=o.indent?'<w:ind w:left="'+o.indent+'"/>':'';const pb=(o.keepNext?'<w:keepNext/>':'')+(o.pageBreak?'<w:pageBreakBefore/>':'');return '<w:p><w:pPr>'+pb+'<w:spacing w:before="'+(o.before||0)+'" w:after="'+(o.after==null?60:o.after)+'" w:line="276" w:lineRule="auto"/>'+jc+shd+ind+'</w:pPr>'+dRun(text,o)+'</w:p>';}
function dHeading(text,o){return dPar(text,Object.assign({sz:26,bold:true,color:'1749c4',before:200,after:80},o||{}));}
function dCellPar(text,o){o=o||{};const shd=o.fill?'<w:shd w:val="clear" w:color="auto" w:fill="'+o.fill+'"/>':'';return '<w:p><w:pPr><w:spacing w:before="20" w:after="20"/>'+(o.align?'<w:jc w:val="'+o.align+'"/>':'')+shd+'</w:pPr>'+dRun(text,o)+'</w:p>';}
// เซลล์ที่ส่งเป็น {xml:'<w:p>...'} จะใส่ XML นั้นตรง ๆ (ใช้กับเซลล์ที่มีทั้งข้อความและรูป)
/* opts.headerAlign = การจัดวางหัวตาราง (ค่าเริ่มต้น 'center' — ส่ง 'left' ได้ถ้าแถวแรกไม่ใช่หัวตารางจริง)
   opts.center      = รายการลำดับคอลัมน์ในเนื้อตารางที่ให้จัดกึ่งกลาง (ใช้กับคอลัมน์ ✔ / ✘ และค่าสั้น ๆ) หรือ 'all' */
function dTable(rows,widths,headerFill,opts){
  opts=opts||{};const va=opts.vAlign||'center';
  const hAlign=opts.headerAlign===undefined?'center':opts.headerAlign;
  const ctr=opts.center||[],isCtr=ci=>ctr==='all'||(Array.isArray(ctr)&&ctr.indexOf(ci)>=0);
  const grid='<w:tblGrid>'+widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>';
  const borders='<w:tblBorders><w:top w:val="single" w:sz="4" w:color="D0D7E5"/><w:left w:val="single" w:sz="4" w:color="D0D7E5"/><w:bottom w:val="single" w:sz="4" w:color="D0D7E5"/><w:right w:val="single" w:sz="4" w:color="D0D7E5"/><w:insideH w:val="single" w:sz="4" w:color="D0D7E5"/><w:insideV w:val="single" w:sz="4" w:color="D0D7E5"/></w:tblBorders>';
  const trs=rows.map((cells,ri)=>{const isH=ri===0,keep=!!opts.keepTogether&&ri<rows.length-1;return '<w:tr>'+(isH?'<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>':'<w:trPr><w:cantSplit/></w:trPr>')+cells.map((cell,ci)=>{const fill=isH?(headerFill||'E8F0FC'):null;
    const al=isH?(hAlign||null):(isCtr(ci)?'center':null);
    let inner=(cell&&typeof cell==='object'&&cell.xml!=null)?cell.xml:dCellPar(cell,{sz:20,bold:isH,color:isH?'0b2f6b':'1f2937',align:al});
    if(keep)inner=inner.replace(/<w:pPr>/g,'<w:pPr><w:keepNext/>');   // ทุกย่อหน้าในแถว (ยกเว้นแถวสุดท้าย) ติดกับแถวถัดไป → ตารางไม่ถูกตัดข้ามหน้าถ้าใส่หน้าเดียวได้
    return '<w:tc><w:tcPr><w:tcW w:w="'+widths[ci]+'" w:type="dxa"/>'+(fill?'<w:shd w:val="clear" w:color="auto" w:fill="'+fill+'"/>':'')+'<w:vAlign w:val="'+(isH?'center':va)+'"/></w:tcPr>'+inner+'</w:tc>';}).join('')+'</w:tr>';}).join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="'+widths.reduce((a,b)=>a+b,0)+'" w:type="dxa"/><w:tblLayout w:type="fixed"/>'+borders+'</w:tblPr>'+grid+trs+'</w:tbl>'+dPar('',{after:60});
}
function dKpiCards(cards){
  const w=Math.floor(9000/cards.length);
  const grid='<w:tblGrid>'+cards.map(()=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>';
  // card[3] = สีค่าตัวเลข (ถ้ามี) ใช้สีเฉพาะการ์ดได้
  const cell=(t,o)=>'<w:tc><w:tcPr><w:tcW w:w="'+w+'" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F2F7FF"/><w:vAlign w:val="center"/></w:tcPr>'+dCellPar(t,o)+'</w:tc>';
  const K=x=>x.replace(/<w:pPr>/g,'<w:pPr><w:keepNext/>');   // การ์ด 3 แถวติดกัน ไม่ถูกตัดข้ามหน้า
  const r1='<w:tr><w:trPr><w:cantSplit/></w:trPr>'+cards.map(c=>K(cell(c[0],{sz:18,color:'6a7d9b',align:'center'}))).join('')+'</w:tr>';
  const r2='<w:tr><w:trPr><w:cantSplit/></w:trPr>'+cards.map(c=>K(cell(c[1],{sz:34,bold:true,color:c[3]||'0b2f6b',align:'center'}))).join('')+'</w:tr>';
  const r3='<w:tr><w:trPr><w:cantSplit/></w:trPr>'+cards.map(c=>cell(c[2],{sz:18,color:'6a7d9b',align:'center'})).join('')+'</w:tr>';
  return '<w:tbl><w:tblPr><w:tblW w:w="'+(w*cards.length)+'" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="DCE5F2"/><w:left w:val="single" w:sz="4" w:color="DCE5F2"/><w:bottom w:val="single" w:sz="4" w:color="DCE5F2"/><w:right w:val="single" w:sz="4" w:color="DCE5F2"/><w:insideH w:val="single" w:sz="4" w:color="DCE5F2"/><w:insideV w:val="single" w:sz="4" w:color="DCE5F2"/></w:tblBorders></w:tblPr>'+grid+r1+r2+r3+'</w:tbl>'+dPar('',{after:80});
}
// โหลดไบต์โลโก้ (cache) สำหรับฝังใน DOCX
let LOGO_CACHE=null;
async function getLogoBytes(){
  if(LOGO_CACHE)return LOGO_CACHE;
  try{const f=async u=>new Uint8Array(await (await fetch(u)).arrayBuffer());
    LOGO_CACHE={tdac:await f('assets/logo-tdac.png'),somapa:await f('assets/logo-somapa.png')};
  }catch(e){LOGO_CACHE={};}
  return LOGO_CACHE;
}
// แถวโลโก้ส่วนหัวเอกสาร DOCX (คืน '' ถ้าโหลดโลโก้ไม่ได้)
function dLogoHeaderXml(logos){
  if(!logos||!logos.tdac||!logos.somapa)return '';
  const cy=430000;  // สูง ~12 มม.
  const pic=(rid,id,cx,name)=>'<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="'+id+'" name="'+name+'"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="'+id+'" name="'+name+'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="'+rid+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  return '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="120"/></w:pPr>'+
    pic('rIdLogo1',101,Math.round(cy*2.64),'logo-tdac')+
    '<w:r><w:rPr><w:rFonts w:ascii="TH Sarabun New" w:hAnsi="TH Sarabun New"/></w:rPr><w:t xml:space="preserve">       </w:t></w:r>'+
    pic('rIdLogo2',102,Math.round(cy*2.97),'logo-somapa')+'</w:p>';
}
const D_LOGO_RELS='<Relationship Id="rIdLogo1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo-tdac.png"/><Relationship Id="rIdLogo2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo-somapa.png"/>';
function addLogoMedia(wordFolder,logos){if(logos&&logos.tdac&&logos.somapa){const m=wordFolder.folder('media');m.file('logo-tdac.png',logos.tdac);m.file('logo-somapa.png',logos.somapa);}}

// ตารางคีย์-ค่า (ไม่มีแถวหัว) — คอลัมน์ซ้ายเป็นป้ายชื่อ
function dKvTable(pairs,w1,w2){
  const borders='<w:tblBorders><w:top w:val="single" w:sz="4" w:color="D0D7E5"/><w:left w:val="single" w:sz="4" w:color="D0D7E5"/><w:bottom w:val="single" w:sz="4" w:color="D0D7E5"/><w:right w:val="single" w:sz="4" w:color="D0D7E5"/><w:insideH w:val="single" w:sz="4" w:color="D0D7E5"/><w:insideV w:val="single" w:sz="4" w:color="D0D7E5"/></w:tblBorders>';
  const trs=pairs.map(p=>'<w:tr><w:trPr><w:cantSplit/></w:trPr>'+
    '<w:tc><w:tcPr><w:tcW w:w="'+w1+'" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F2F7FF"/><w:vAlign w:val="center"/></w:tcPr>'+dCellPar(p[0],{sz:20,bold:true,color:'0b2f6b'})+'</w:tc>'+
    '<w:tc><w:tcPr><w:tcW w:w="'+w2+'" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>'+dCellPar(p[1],{sz:20,color:'1f2937'})+'</w:tc></w:tr>').join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="'+(w1+w2)+'" w:type="dxa"/><w:tblLayout w:type="fixed"/>'+borders+'</w:tblPr><w:tblGrid><w:gridCol w:w="'+w1+'"/><w:gridCol w:w="'+w2+'"/></w:tblGrid>'+trs+'</w:tbl>'+dPar('',{after:80});
}
// ดึงรูปจาก URL เป็นไบต์ + ขนาดจริง (สำหรับฝังใน DOCX) — คืน null ถ้าล้มเหลว (ไม่ทำให้ DOCX พัง)
async function fetchDocxImage(url){
  try{
    const resp=await fetch(url,{mode:'cors',cache:'no-store'});if(!resp.ok)return null;
    const blob=await resp.blob();const bytes=new Uint8Array(await blob.arrayBuffer());
    const dim=await new Promise(res=>{const u=URL.createObjectURL(blob);const im=new Image();im.onload=()=>{res({w:im.naturalWidth||320,h:im.naturalHeight||240});URL.revokeObjectURL(u);};im.onerror=()=>{res({w:320,h:240});URL.revokeObjectURL(u);};im.src=u;});
    return {bytes,w:dim.w,h:dim.h};
  }catch(e){return null;}
}
// ไบต์รูปสำหรับฝัง DOCX: ใช้ของที่แคชไว้ตอนอัปโหลดก่อน (ชัวร์สุด) แล้วค่อย fallback ไปดึงจาก Storage
async function docxImageFor(path){
  const c=photoBytes[path];
  if(c&&c.bytes&&c.bytes.length)return c;
  return await fetchDocxImage(photoUrl(path));
}
// รวบรวม path รูปของ "ข้อเสนอแนะ" เท่านั้น — รูปของ Kiosk และ Website ไปอยู่ในช่อง Remark ของแถวนั้น ๆ แล้ว
function collectReportPhotos(r){
  const out=[],push=(label,arr)=>{(arr||[]).forEach(p=>{if(p)out.push({label,path:p});});};
  push('ข้อเสนอแนะ / ปัญหา', r.issue_photos||r.issuePhotos);
  return out;
}
// XML รูปภาพ inline ขนาด cx,cy (EMU) — o.before/o.after ปรับระยะห่าง, o.align จัดตำแหน่ง
function dPhotoXml(rid,cx,cy,pid,name,o){
  o=o||{};
  return '<w:p><w:pPr><w:spacing w:before="'+(o.before==null?20:o.before)+'" w:after="'+(o.after==null?80:o.after)+'"/>'+(o.align?'<w:jc w:val="'+o.align+'"/>':'')+'</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="'+pid+'" name="'+name+'"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="'+pid+'" name="'+name+'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="'+rid+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
}
// DOCX รายงานการตรวจสอบ 1 ฉบับ (สำหรับส่งอีเมลให้เจ้าหน้าที่ OSO จากฟอร์มสาธารณะ) — รูปแบบทางการ พอดี A4
async function buildSingleReportDocxBlob(r){
  if(typeof JSZip==='undefined'){toast('โหลด JSZip ไม่สำเร็จ',true);return null;}
  const yes='✔',no='✘';   // ✔ / ✘
  const logos=await getLogoBytes();
  let body=dLogoHeaderXml(logos);
  body+=dPar('รายงานการตรวจสอบระบบ TDAC',{sz:38,bold:true,color:'0b2f6b',align:'center',after:40});
  body+=dPar('Website (PC + Mobile) และ Kiosk · Onsite Support Officer · ท่าอากาศยานสุวรรณภูมิ (BKK)',{sz:18,color:'374151',align:'center',after:180});
  const webReady=(r.webPc?1:0)+(r.webMobile?1:0),webPct=Math.round(webReady/2*100);
  const rst=readinessStats(r.kiosks||[],r.total||KIOSK_COUNT);
  const notReady=rst.notReady,checkedPct=rst.checkedPct;
  const tStart=r.inspectStart||'',tEnd=r.inspectEnd||'';
  const timeRange=tStart?(tStart+(tEnd?' – '+tEnd+' น.':' น. (ยังไม่ระบุเวลาสิ้นสุด)')):(tEnd?'ถึง '+tEnd+' น.':'—');
  const TL=inspectionTimeline(r);
  const kv=[
    ['วันที่ตรวจสอบ',dispDate(r.date)],
    ['รอบการตรวจสอบ',r.shift],
    ['ช่วงเวลาการตรวจ',timeRange],
    ['ผู้ตรวจสอบ (OSO)',r.officer],
    ['ความพร้อมใช้งาน Kiosk',rst.pct+'%   ('+rst.usable+' / '+r.total+' เครื่องพร้อมใช้งาน)'],
    // % รายหัวข้อ — ตัวหารคือเฉพาะเครื่องที่ตรวจหัวข้อนั้นได้ (⏳ ถูกตัดออกจากตัวหาร)
    ['ความพร้อมรายหัวข้อ',rst.per.map(p=>p.l+' '+(p.pct==null?'—':p.pct+'%')+' ('+p.ok+'/'+p.checked+' ที่ตรวจได้)').join('   ·   ')],
    ['ความครบถ้วนการตรวจ',(rst.coveragePct==null?'—':rst.coveragePct+'%')+'   ('+rst.itemsChecked+' / '+rst.itemsTotal+' รายการ)'+(rst.itemsWait?'   ·  ยังไม่ได้ตรวจ '+rst.itemsWait+' รายการ':'')],
    ['ผ่านเฉพาะที่ตรวจได้',(checkedPct==null?'—':checkedPct+'%')+'   ('+rst.itemsOk+' / '+rst.itemsChecked+' รายการ)'],
    ['ความพร้อม Website',webPct+'%   ('+webReady+' / 2 แพลตฟอร์มพร้อมใช้งาน)']
  ];
  if(rst.rdDown)kv.push(['เครื่องที่ RustDesk ใช้งานไม่ได้',rst.rdDown+' เครื่อง ('+(r.kiosks||[]).filter(rustdeskDown).map(k=>k.kiosk_id).join(', ')+') — นับ % RustDesk แยก ไม่นับเป็นเครื่องไม่พร้อมใช้งาน']);
  if(rst.pax)kv.push(['เครื่องที่ผู้โดยสารใช้งานอยู่',rst.pax+' เครื่อง ('+paxKiosks(r.kiosks).map(k=>k.kiosk_id).join(', ')+') — ยังตรวจบางหัวข้อไม่ได้ ไม่นับเป็นเครื่องเสีย']);
  kv.push(['ตรวจครบทุกรายการ', rst.itemsWait>0?('ยังไม่ได้ตรวจ '+rst.itemsWait+' รายการ ('+rst.per.filter(p=>p.wait).map(p=>p.l+' '+p.wait).join(' · ')+')'):(TL.completeAt?(TL.completeAt+' น.'+(TL.crossedMidnight?' (วันถัดไป)':'')):'—')]);
  if(TL.pendingNow===0&&TL.totalMin!=null)kv.push(['ระยะเวลาในการตรวจ', fmtDur(TL.totalMin)]);
  else if(TL.firstPassMin!=null)kv.push(['ระยะเวลาในการตรวจ', fmtDur(TL.firstPassMin)]);
  kv.push(['จัดทำเมื่อ',fmtDateTime24(new Date(),true)]);
  body+=dKvTable(kv,3200,6800);
  // การ์ดแถวที่ 1 — % รายหัวข้อ (ตัวหาร = เครื่องที่ตรวจหัวข้อนั้นได้) + ภาพรวมเครื่อง
  body+=dKpiCards(rst.per.map(p=>[p.l,(p.pct==null?'—':p.pct+'%'),p.ok+' / '+p.checked+' ที่ตรวจได้'+(p.wait?('  ·  ⏳'+p.wait):''),
      p.pct==null?'6a7d9b':p.pct>=100?'15803d':p.pct>=80?'b9770e':'c0392b'])
    .concat([['Kiosks Total',String(r.total),'เครื่อง'],
      ['ยังไม่ได้ตรวจ',String(rst.itemsWait),'รายการ',rst.itemsWait?'b9770e':'6a7d9b'],
      ['ความครบถ้วนการตรวจ',(rst.coveragePct==null?'—':rst.coveragePct+'%'),rst.itemsChecked+' / '+rst.itemsTotal+' รายการ']]));
  body+=dKpiCards([['พร้อมใช้งาน',String(rst.usable),'เครื่อง',rst.usable?'15803d':'6a7d9b'],
    ['Not Ready',String(notReady),'เครื่อง',notReady?'c0392b':'6a7d9b'],
    ['ความพร้อมใช้งาน',rst.pct+'%',rst.usable+' / '+r.total+' เครื่อง']]);
  body+=dKpiCards([
    ['Website (PC)',r.webPc?'✔':'✘',r.webPc?'System Ready':'Not Ready',r.webPc?'15803d':'c0392b'],
    ['Website (Mobile)',r.webMobile?'✔':'✘',r.webMobile?'System Ready':'Not Ready',r.webMobile?'15803d':'c0392b'],
    ['Web Readiness',webPct+'%',webReady+' / 2 พร้อม',webPct>=100?'15803d':webPct>=50?'b9770e':'c0392b']
  ]);
  body+=speedSummaryDocx([r]);
  /* ---- ตัวช่วยฝังรูปลงเอกสาร (ใช้ร่วมกันทั้งเซลล์หมายเหตุรายเครื่อง และภาพประกอบท้ายรายงาน) ----
     ทุกรูปผ่านทางนี้ทางเดียว จึงนับเลขไฟล์/relationship ต่อเนื่องกันได้ ไม่ชนกัน
     ถ้ารูปใดฝังไม่ได้ ก็ข้ามไปเฉย ๆ (นับไว้เตือนท้ายสุด) เอกสารยังออกได้ครบ */
  let photoMedia=[],photoRelsXml='',photoSeq=0,photoFailed=0;
  async function embedPhoto(path,maxPx,opt){
    try{
      const img=await docxImageFor(path);
      if(!img||!img.bytes||!img.bytes.length){photoFailed++;return '';}
      const n=++photoSeq,fname='photo-'+n+'.jpg',rid='rIdPhoto'+n,pid=200+n;
      const w0=img.w||320,h0=img.h||240;
      let wpx=Math.min(w0,maxPx),hpx=Math.max(1,Math.round(h0*(wpx/w0)));
      // รูปแนวตั้งอย่าให้สูงจนดันแถวข้ามหน้า — ย่อลงให้สูงไม่เกิน 1.6 เท่าของความกว้างที่กำหนด
      const maxH=Math.round(maxPx*1.6);
      if(hpx>maxH){wpx=Math.max(1,Math.round(wpx*(maxH/hpx)));hpx=maxH;}
      photoMedia.push({name:fname,bytes:img.bytes});
      photoRelsXml+='<Relationship Id="'+rid+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/'+fname+'"/>';
      return dPhotoXml(rid,Math.round(wpx*9525),Math.round(hpx*9525),pid,fname,opt);
    }catch(e){photoFailed++;return '';}
  }
  body+=dHeading('รายละเอียดการตรวจความพร้อมของ KIOSK TDAC (IMM001–IMM020) แยกตามโซน',{keepNext:true});   // ต่อจากตารางความเร็ว โดยให้หัวข้อไปกับตารางโซน
  // ponytail: เก็บสถานะรายเครื่องเดิมไว้ใน remark; โซนที่ข้อมูลเก่าต่างกันแสดงรายเครื่องจนกว่าจะเลือกใหม่
  const KW=[1100,1000,1000,1000,2100,3800];
  const KPHOTO_PX=205;                         // รูปกว้างสุดในเซลล์ Remark (≈ 2.1 นิ้ว)
  for(const zone of ZONES){
    const state=zoneImmSummary(r.kiosks,zone);
    const zoneKiosks=zone.ids.map(id=>(r.kiosks||[]).find(k=>k.kiosk_id===id)).filter(Boolean);
    body+=dHeading(zone.title+' · '+zone.ids[0]+'–'+zone.ids[zone.ids.length-1],{keepNext:true});
    body+=dPar('เจ้าหน้าที่ ตม. ประจำจุด: '+(state==='yes'?'มี':state==='no'?'ไม่มี':state==='mixed'?'ข้อมูลเดิมต่างกัน (แสดงสถานะรายเครื่องด้านล่าง)':'ยังไม่ระบุ'),{sz:20,color:'0b2f6b',after:50,keepNext:true});
    const krows=[];
    for(const k of zoneKiosks){
    const cls=kioskClass(k),wl=waitLabels(k).join(', ');
    const mark=t=>{const s=subStateOf(k,t);return s==='wait'?'⏳':(s==='ok'?yes:no);};
    const paxNow=immSplit(k.remark).pax&&wl?' — ผู้โดยสารใช้งานอยู่':'';
    const rdNote=rustdeskDown(k)&&cls!=='notready'?' · RustDesk ใช้งานไม่ได้ (ไม่นับเป็นเครื่องไม่พร้อม)':'';
    const status=cls==='occupied'?'ยังไม่ได้ตรวจ (ทุกรายการ)'+paxNow
      :cls==='ready'?'พร้อมใช้งาน (ตรวจครบ)'+rdNote
      :cls==='usable_wait'?('พร้อมใช้งาน · ยังไม่ได้ตรวจ '+wl+paxNow+rdNote)
      :'Not Ready';
    const sp=immSplit(k.remark);
    const idText=k.kiosk_id+(state==='mixed'?' (ตม. '+(sp.imm==='yes'?'มี':sp.imm==='no'?'ไม่มี':'ไม่ระบุ')+')':'');
    let cell='';
    const sv=speedSplit(sp.text);
    const txt=speedJoin(sv.text,k.kiosk_id,sv.download,sv.upload,sv.profile).trim();
    if(txt)cell+=dCellPar(txt,{sz:20,color:'1f2937'});
    const pics=(k.remark_photos||[]).filter(Boolean);
    for(let i=0;i<pics.length;i++)
      cell+=await embedPhoto(pics[i],KPHOTO_PX,{before:i?40:(txt?60:20),after:i===pics.length-1?20:40});
    krows.push([idText,mark('system'),mark('rustdesk'),mark('network'),status,{xml:cell||dCellPar('-',{sz:20,color:'1f2937',align:'center'})}]);
    }
    if(krows.length)body+=dTable([['Kiosk','System','RustDesk','Network','สถานะ','Remark (หมายเหตุ + ภาพถ่าย)']].concat(krows),KW,null,{vAlign:'top',center:[0,1,2,3],keepTogether:true});   // ตารางโซนใส่หน้าเดียวไม่พอ → ย้ายทั้งตารางไปเริ่มหน้าใหม่
  }
  body+=dHeading('Website / Mobile Checklist',{keepNext:true});
  /* รูปของ Website (PC/Mobile) ไปอยู่ในช่อง Remark ของแถวนั้น ๆ เช่นเดียวกับ Kiosk */
  const WPHOTO_PX=300;                         // รูปกว้างสุดในเซลล์ Remark ของ Website (≈ 3.1 นิ้ว)
  const webCell=async(remark,paths)=>{
    let x='';const t=String(remark||'').trim();
    if(t)x+=dCellPar(t,{sz:20,color:'1f2937'});
    const ps=(paths||[]).filter(Boolean);
    for(let i=0;i<ps.length;i++)
      x+=await embedPhoto(ps[i],WPHOTO_PX,{before:i?40:(t?60:20),after:i===ps.length-1?20:40});
    return {xml:x||dCellPar('-',{sz:20,color:'1f2937',align:'center'})};
  };
  body+=dTable([['Platform','System Ready','Remark (หมายเหตุ + ภาพถ่าย)'],
    ['Website (PC)',r.webPc?yes:no,await webCell(r.webPcRemark,r.web_pc_photos||r.webPcPhotos)],
    ['Website (Mobile)',r.webMobile?yes:no,await webCell(r.webMobileRemark,r.web_mobile_photos||r.webMobilePhotos)]],[2700,2200,5100],null,{vAlign:'top',center:[1],keepTogether:true});
  body+=dHeading('รายละเอียดการรับแจ้งปัญหา / ข้อเสนอแนะ');
  body+=dPar(r.issue||'— ไม่มี —',{fill:'F4F6F9'});
  // ---- ภาพประกอบเฉพาะข้อเสนอแนะ — รูปของ Kiosk และ Website อยู่ในช่อง Remark ของแถวนั้น ๆ แล้ว ----
  try{
    let gallery='';
    for(const ph of collectReportPhotos(r)){
      const xml=await embedPhoto(ph.path,340);
      if(xml)gallery+=dPar(ph.label,{sz:18,bold:true,color:'0b2f6b',after:20})+xml;
    }
    if(gallery)body+=dHeading('ภาพประกอบ (ข้อเสนอแนะ)')+gallery;
  }catch(e){}
  // เดิม: รูปหายเงียบ ๆ ไม่มีใครรู้ — ตอนนี้เตือนให้เห็นว่าแนบรูปไม่ครบ
  if(photoFailed)toast('แนบรูปลงไฟล์รายงานไม่สำเร็จ '+photoFailed+' รูป (รายงานส่งได้ แต่ไม่มีรูปครบ)',true);
  const hasLogo=!!(logos&&logos.tdac&&logos.somapa);
  const docXml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:right="850" w:bottom="900" w:left="850"/></w:sectPr></w:body></w:document>';
  const ct='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
  const rels='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  const drels='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+(hasLogo?D_LOGO_RELS:'')+photoRelsXml+'</Relationships>';
  const zip=new JSZip();
  zip.file('[Content_Types].xml',ct);
  zip.folder('_rels').file('.rels',rels);
  const wordF=zip.folder('word');wordF.file('document.xml',docXml);
  if(hasLogo||photoMedia.length)wordF.folder('_rels').file('document.xml.rels',drels);
  if(hasLogo)addLogoMedia(wordF,logos);
  if(photoMedia.length){const m=wordF.folder('media');photoMedia.forEach(p=>m.file(p.name,p.bytes));}
  return await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
// กราฟแท่ง: bars=[{label,value,color}]
function chartCanvas(bars,unit){
  const cv=document.createElement('canvas');cv.width=640;cv.height=340;const g=cv.getContext('2d');
  g.fillStyle='#ffffff';g.fillRect(0,0,cv.width,cv.height);
  const n=Math.max(1,bars.length),pad=46,baseY=250,h=196;
  const maxV=Math.max(1,...bars.map(b=>b.value));
  const slot=(cv.width-pad*2)/n,bw=Math.min(58,slot*0.62);
  g.strokeStyle='#e2e8f0';g.fillStyle='#94a3b8';g.font='11px Tahoma';g.textAlign='right';
  for(let i=0;i<=5;i++){const y=baseY-h*i/5;g.beginPath();g.moveTo(pad,y);g.lineTo(cv.width-pad,y);g.stroke();g.fillText(String(Math.round(maxV*i/5)),pad-6,y+4);}
  g.textAlign='center';
  bars.forEach((b,i)=>{const x=pad+slot*i+slot/2,bh=h*b.value/maxV;
    g.fillStyle=b.color||'#2563eb';g.fillRect(x-bw/2,baseY-bh,bw,bh);
    g.fillStyle='#0b2f6b';g.font='bold 12px Tahoma';g.fillText(String(b.value),x,baseY-bh-6);
    g.fillStyle='#334155';g.font='10px Tahoma';g.save();g.translate(x,baseY+10);g.rotate(-Math.PI/4);g.textAlign='right';g.fillText(b.label,0,0);g.restore();});
  return cv;
}
function chartPng(bars){const b64=chartCanvas(bars).toDataURL('image/png').split(',')[1];const bin=atob(b64);const arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);return arr;}
function dImage(){const cx=640*9525,cy=340*9525;return '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="40" w:after="120"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="1" name="chart"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="chart.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';}

// คัดข้อมูลตามช่วงวันที่ (report_date อยู่ในช่วง [start,end))
function periodReports(start,end){return (data.reports||[]).filter(r=>{const d=parseDate(r.date);return d&&d>=start&&d<end;});}
function problemBars(reports){
  const hmap={};KIOSKS.forEach(id=>hmap[id]={id,notReady:0,checks:0});
  reports.forEach(r=>r.kiosks.forEach(k=>{const h=hmap[k.kiosk_id];if(!h)return;
    const st=subStatesOf(k);if(st.every(x=>x==='wait'))return;   // ยังไม่ได้ตรวจเลย = ไม่นับ
    h.checks++;if(isNotReadyStates(st))h.notReady++;}));
  return Object.values(hmap).filter(h=>h.notReady>0).sort((a,b)=>b.notReady-a.notReady).slice(0,12).map(h=>({label:h.id,value:h.notReady,color:'#f43f5e'}));
}
async function buildReportDocxBlob(start,end,word,label){
  if(typeof JSZip==='undefined'){toast('โหลด JSZip ไม่สำเร็จ',true);return null;}
  const now=new Date();await ensureFresh();
  const reports=periodReports(start,end),s=summarize(reports);
  const bars=problemBars(reports);const hasChart=bars.length>0;
  const logos=await getLogoBytes();const hasLogo=!!(logos&&logos.tdac&&logos.somapa);
  toast('กำลังสร้าง DOCX...');
  let body=dLogoHeaderXml(logos);
  body+=dPar('รายงานการตรวจสอบระบบ TDAC (Website + Kiosk) '+word+' '+label,{sz:34,bold:true,color:'111827',align:'center',after:60});
  body+=dPar('Onsite Support Officer · ท่าอากาศยานสุวรรณภูมิ (BKK)',{sz:20,color:'374151',align:'center',after:200});
  body+=dTable([['รอบรายงาน',label],['วันที่จัดทำ',fmtDateTime24(now,true)],['จัดทำโดย',user.displayName||user.email],['แหล่งข้อมูล','OSO-TDAC Operational Report (Supabase)']],[2600,6400],'F2F7FF',{headerAlign:null});
  body+=dHeading('สรุปภาพรวม (Dashboard Summary)');
  body+=dKpiCards([['จำนวนรายงาน',String(s.total),'รอบ'],['Readiness เฉลี่ย',(s.avgReadiness||0)+'%','ทุกรอบ'],['Web PC พร้อม',(s.webPcPct||0)+'%','ของรอบ'],['Web Mobile พร้อม',(s.webMobilePct||0)+'%','ของรอบ']]);
  body+=speedSummaryDocx(reports);
  body+=dHeading('กราฟจำนวนครั้ง Not Ready รายเครื่อง');
  if(hasChart)body+=dImage();else body+=dPar('ไม่พบเครื่อง Kiosk ที่ Not Ready ในรอบรายงานนี้ (ทุกเครื่องพร้อมใช้งาน)',{color:'15803d'});
  body+=dHeading('เครื่อง Kiosk ที่ต้องติดตาม');
  const ph=(s.problem||[]).map((h,i)=>[String(i+1),h.id,String(h.notReady)+' / '+h.checks,(h.pct==null?'-':h.pct+'%'),topFail(h.fail)]);
  body+=ph.length?dTable([['ลำดับ','Kiosk ID','Not Ready','Readiness','ระบบที่ล้มบ่อย']].concat(ph),[900,2200,2000,1600,2300],null,{center:[0,1,2,3]}):dPar('ไม่มีเครื่องที่พบปัญหาในรอบรายงานนี้',{color:'15803d'});
  body+=dHeading('จำนวนรายงานตามรอบ');
  const sr=Object.entries(s.shiftCounts||{}).sort((a,b)=>b[1]-a[1]).map((x,i)=>[String(i+1),x[0]||'-',String(x[1])]);
  body+=sr.length?dTable([['ลำดับ','รอบการตรวจสอบ','จำนวนรายงาน']].concat(sr),[900,6000,2100],null,{center:[0,2]}):dPar('ไม่มีข้อมูล',{color:'6a7d9b'});
  body+=dHeading('จำนวนรายงานตามผู้ตรวจสอบ');
  const or=Object.entries(s.officerCounts||{}).sort((a,b)=>b[1]-a[1]).map((x,i)=>[String(i+1),x[0]||'-',String(x[1])]);
  body+=or.length?dTable([['ลำดับ','เจ้าหน้าที่ Onsite Support','จำนวนรายงาน']].concat(or),[900,6000,2100],null,{center:[0,2]}):dPar('ไม่มีข้อมูล',{color:'6a7d9b'});
  body+=dHeading('ข้อเสนอแนะเชิงบริหาร');
  const worst=(s.problem||[])[0];
  const r1=s.total?'รักษาการตรวจสอบระบบ TDAC ให้ครบทุกกะ (IMP/D และ IMP/N) และบันทึกรายงานทุกครั้งเพื่อให้ติดตามแนวโน้มได้':'เริ่มบันทึกรายงานการตรวจสอบให้ครบถ้วนทุกกะก่อนใช้ประกอบการตัดสินใจ';
  const r2=worst?'เร่งตรวจสอบและประสานงานซ่อมบำรุงเครื่อง '+worst.id+' ซึ่งพบ Not Ready '+worst.notReady+' ครั้ง (ระบบที่ล้มบ่อย: '+topFail(worst.fail)+')':'ยังไม่พบเครื่อง Kiosk ที่มีปัญหาซ้ำ คงการตรวจสอบตามรอบปกติ';
  const r3=((s.webPcPct||0)<100||(s.webMobilePct||0)<100)?'ติดตามการแสดงผลของ Website TDAC ทั้ง PC ('+(s.webPcPct||0)+'%) และ Mobile ('+(s.webMobilePct||0)+'%) ที่ยังไม่พร้อมครบทุกรอบ':'Website (PC/Mobile) พร้อมใช้งานครบทุกรอบที่บันทึกไว้ ให้คงมาตรฐานนี้';
  body+=dPar('1. '+r1,{fill:'F4F6F9',after:40});
  body+=dPar('2. '+r2,{fill:'F4F6F9',after:40});
  body+=dPar('3. '+r3,{fill:'F4F6F9',after:40});
  body+=dHeading('รายละเอียดรายงานทั้งหมดในรอบ');
  const dr=reports.map((r,i)=>[String(i+1),dispDate(r.date),r.shift,r.officer,r.ready+'/'+r.total,r.pct+'%']);
  body+=dr.length?dTable([['ลำดับ','วันที่','รอบ','ผู้ตรวจสอบ','Kiosk พร้อม','Readiness']].concat(dr),[700,2000,1800,2300,1100,1100],null,{center:[0,1,2,4,5]}):dPar('ไม่มีรายงานในรอบนี้',{color:'6a7d9b'});
  body+=dHeading('บันทึกปัญหา/ข้อเสนอแนะในรอบรายงาน');
  const issues=reports.filter(r=>r.issue);
  if(issues.length)issues.forEach(r=>{body+=dPar(dispDate(r.date)+' · '+r.shift+' · '+r.officer,{sz:18,bold:true,color:'0b2f6b',before:80,after:20});body+=dPar(r.issue,{fill:'F4F6F9'});});
  else body+=dPar('ไม่มีบันทึกปัญหาในรอบรายงานนี้',{color:'6a7d9b'});

  const docXml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>'+body+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="900" w:right="900" w:bottom="900" w:left="900"/></w:sectPr></w:body></w:document>';
  const ct='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
  const rels='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  const drels='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/chart1.png"/>'+(hasLogo?D_LOGO_RELS:'')+'</Relationships>';
  const zip=new JSZip();
  zip.file('[Content_Types].xml',ct);
  zip.folder('_rels').file('.rels',rels);
  const wordF=zip.folder('word');wordF.file('document.xml',docXml);wordF.folder('_rels').file('document.xml.rels',drels);
  wordF.folder('media').file('chart1.png',chartPng(hasChart?bars:[{label:'-',value:0,color:'#cbd5e1'}]));
  addLogoMedia(wordF,logos);
  return await zip.generateAsync({type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
async function makeReport(start,end,word,label,suffix){
  const blob=await buildReportDocxBlob(start,end,word,label);if(!blob)return;
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='OSO_TDAC_'+suffix+'.docx';a.click();toast('สร้างรายงาน DOCX แล้ว');
}
function blobToB64(blob){return new Promise(res=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result).split(',')[1]);fr.onerror=()=>res(null);fr.readAsDataURL(blob);});}

// ---------- HTML preview ----------
function reportStyles(){return '<style>.rpt{font-family:"TH Sarabun New","Sarabun",Tahoma,sans-serif;color:#1f2937;font-size:16px;line-height:1.5;background:#fff;padding:16px}.rpt h1{color:#1749c4;font-size:24px;text-align:center;margin:0 0 4px}.rpt .sub{text-align:center;color:#374151;margin:0 0 16px;font-size:15px}.rpt h2{color:#0b2f6b;font-size:18px;border-bottom:2px solid #e8f0fc;padding-bottom:4px;margin:18px 0 8px}.rpt table{border-collapse:collapse;width:100%;margin:6px 0;font-size:14px;table-layout:fixed}.rpt th,.rpt td{border:1px solid #d0d7e5;padding:5px 7px;text-align:left;vertical-align:top;word-break:break-word}.rpt thead th{background:#e8f0fc;color:#0b2f6b}.rpt .meta th{width:130px;background:#f2f7ff}.rpt .kpis{display:flex;gap:10px;margin:8px 0}.rpt .kpi{flex:1;border:1px solid #dce5f2;border-radius:8px;padding:10px;text-align:center;background:#f8fbff}.rpt .kpi .n{font-size:22px;font-weight:700;color:#0b2f6b}.rpt ul{margin:6px 0;padding-left:20px}.rpt img{max-width:100%;display:block;margin:0 auto}body{margin:0}@media print{.noprint{display:none}}</style>';}
function buildReportInner(start,end,word,label){
  const reports=periodReports(start,end),s=summarize(reports),bars=problemBars(reports);
  const tbl=(head,rows,cols)=>'<table><thead><tr>'+head.map((h,i)=>'<th'+(cols&&cols[i]?' style="width:'+cols[i]+'"':'')+'>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+(rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="'+head.length+'" style="text-align:center;color:#888">ไม่มีข้อมูล</td></tr>')+'</tbody></table>';
  let h='<h1>รายงานการตรวจสอบระบบ TDAC (Website + Kiosk) '+esc(word)+' '+esc(label)+'</h1><p class="sub">Onsite Support Officer · ท่าอากาศยานสุวรรณภูมิ (BKK)</p>';
  h+='<table class="meta"><tbody><tr><th>รอบรายงาน</th><td>'+esc(label)+'</td></tr><tr><th>วันที่จัดทำ</th><td>'+esc(fmtDateTime24(new Date(),true))+'</td></tr><tr><th>จัดทำโดย</th><td>'+esc(user.displayName||user.email)+'</td></tr></tbody></table>';
  h+='<h2>สรุปภาพรวม</h2><div class="kpis"><div class="kpi"><div class="n">'+s.total+'</div><div>จำนวนรายงาน</div></div><div class="kpi"><div class="n">'+(s.avgReadiness||0)+'%</div><div>Readiness เฉลี่ย</div></div><div class="kpi"><div class="n">'+(s.webPcPct||0)+'%</div><div>Web PC พร้อม</div></div><div class="kpi"><div class="n">'+(s.webMobilePct||0)+'%</div><div>Web Mobile พร้อม</div></div></div>';
  if(bars.length){const url=chartCanvas(bars).toDataURL('image/png');h+='<h2>จำนวนครั้ง Not Ready รายเครื่อง</h2><div style="text-align:center"><img src="'+url+'" style="max-width:660px;width:100%;border:1px solid #e2e8f0;border-radius:8px"></div>';}
  h+='<h2>เครื่อง Kiosk ที่ต้องติดตาม</h2>'+tbl(['ลำดับ','Kiosk ID','Not Ready','Readiness','ระบบที่ล้มบ่อย'],(s.problem||[]).map((x,i)=>[i+1,esc(x.id),x.notReady+' / '+x.checks,(x.pct==null?'-':x.pct+'%'),esc(topFail(x.fail))]),['8%','22%','22%','18%','30%']);
  h+='<h2>จำนวนรายงานตามรอบ</h2>'+tbl(['ลำดับ','รอบ','จำนวน'],Object.entries(s.shiftCounts||{}).sort((a,b)=>b[1]-a[1]).map((x,i)=>[i+1,esc(x[0]||'-'),x[1]]),['12%','60%','28%']);
  h+='<h2>จำนวนรายงานตามผู้ตรวจสอบ</h2>'+tbl(['ลำดับ','เจ้าหน้าที่','จำนวน'],Object.entries(s.officerCounts||{}).sort((a,b)=>b[1]-a[1]).map((x,i)=>[i+1,esc(x[0]||'-'),x[1]]),['12%','60%','28%']);
  h+='<h2>รายละเอียดรายงานทั้งหมด</h2>'+tbl(['ลำดับ','วันที่','รอบ','ผู้ตรวจสอบ','Kiosk พร้อม','Readiness'],reports.map((r,i)=>[i+1,esc(dispDate(r.date)),esc(r.shift),esc(r.officer),r.ready+'/'+r.total,r.pct+'%']),['7%','22%','18%','27%','13%','13%']);
  const issues=reports.filter(r=>r.issue);
  h+='<h2>บันทึกปัญหา/ข้อเสนอแนะ</h2>'+(issues.length?'<ul>'+issues.map(r=>'<li><b>'+esc(dispDate(r.date))+' · '+esc(r.shift)+' · '+esc(r.officer)+'</b><br>'+esc(r.issue)+'</li>').join('')+'</ul>':'<p style="color:#888">ไม่มีบันทึกปัญหาในรอบรายงานนี้</p>');
  return h;
}
async function previewReportPDF(start,end,word,label){
  await ensureFresh();
  const w=window.open('','_blank');if(!w)return toast('เบราว์เซอร์บล็อก popup',true);
  const html='<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><title>ตัวอย่างรายงาน</title>'+reportStyles()+'</head><body><div class="rpt" style="max-width:820px;margin:0 auto">'+buildReportInner(start,end,word,label)+'<div class="noprint" style="text-align:center;margin:22px 0"><button onclick="window.print()" style="padding:10px 22px;font-size:15px;background:#2563eb;color:#fff;border:0;border-radius:8px;cursor:pointer">🖨 พิมพ์ / บันทึกเป็น PDF</button></div></div></body></html>';
  w.document.write(html);w.document.close();
}

// ---------- เลือกช่วงรายงาน ----------
function openReportModal(){
  const now=new Date(),p2=n=>String(n).padStart(2,'0');
  const today=now.getFullYear()+'-'+p2(now.getMonth()+1)+'-'+p2(now.getDate());
  $('rptMonth').value=now.getFullYear()+'-'+p2(now.getMonth()+1);$('rptFrom').value=today;$('rptTo').value=today;
  const yr=now.getFullYear();let yo='';for(let y=yr+1;y>=yr-6;y--)yo+='<option value="'+y+'"'+(y===yr?' selected':'')+'>'+(y+543)+' ('+y+')</option>';
  $('rptYear').innerHTML=yo;$('rptType').value='month';updateReportFields();$('reportModal').classList.add('open');
}
function closeReport(){$('reportModal').classList.remove('open');}
function updateReportFields(){const t=$('rptType').value;$('rpt_day').classList.toggle('hidden',t!=='day');$('rpt_month').classList.toggle('hidden',t!=='month');$('rpt_year').classList.toggle('hidden',t!=='year');}
function computePeriod(){
  const t=$('rptType').value;let start,end,word,label,suffix;
  if(t==='day'){
    const f=$('rptFrom').value,to=$('rptTo').value;if(!f||!to){toast('เลือกช่วงวันที่ก่อน',true);return null;}
    let sa=new Date(f+'T00:00:00'),eb=new Date(to+'T00:00:00');if(eb<sa){const x=sa;sa=eb;eb=x;}
    start=sa;end=new Date(eb.getTime()+86400000);
    if(sa.getTime()===eb.getTime()){word='ประจำวันที่';label=thaiDate(sa);}else{word='ระหว่างวันที่';label=thaiDate(sa)+' ถึง '+thaiDate(eb);}
    suffix='Daily_'+f+(f===to?'':('_to_'+to));
  }else if(t==='month'){
    const m=$('rptMonth').value;if(!m){toast('เลือกเดือนก่อน',true);return null;}
    const a=m.split('-').map(Number);start=new Date(a[0],a[1]-1,1);end=new Date(a[0],a[1],1);
    word='ประจำเดือน';label=THAI_MONTHS[a[1]-1]+' '+(a[0]+543);suffix='Monthly_'+m;
  }else{
    const y=Number($('rptYear').value);start=new Date(y,0,1);end=new Date(y+1,0,1);
    word='ประจำปี';label='พ.ศ. '+(y+543);suffix='Year_'+y;
  }
  return {start,end,word,label,suffix};
}
async function runReport(action){
  const p=computePeriod();if(!p)return;
  if(action==='preview')return previewReportPDF(p.start,p.end,p.word,p.label);
  if(action==='email')return emailReportPDF(p.start,p.end,p.word,p.label,p.suffix);
  closeReport();toast('กำลังสร้าง DOCX...');await makeReport(p.start,p.end,p.word,p.label,p.suffix);
}
async function callFn(name,body){
  try{const {data,error}=await sb.functions.invoke(name,{body});
    if(error){let msg=error.message||'error';try{if(error.context&&typeof error.context.json==='function'){const j=await error.context.json();if(j&&j.error)msg=j.error;}}catch(_){}return {error:msg};}
    if(data&&data.error)return {error:data.error};return {data:data||{}};
  }catch(ex){return {error:String((ex&&ex.message)||ex)};}
}
async function emailReport(to,start,end,word,label,suffix){
  await ensureFresh();
  const dblob=await buildReportDocxBlob(start,end,word,label);if(!dblob)return {ok:false,error:'สร้างไฟล์ DOCX ไม่สำเร็จ'};
  const docxB64=await blobToB64(dblob);if(!docxB64)return {ok:false,error:'แปลงไฟล์ DOCX ไม่สำเร็จ'};
  const reports=periodReports(start,end),s=summarize(reports),worst=(s.problem||[])[0],signer=user.displayName||user.email;
  const subject='รายงานการตรวจสอบระบบ TDAC '+word+' '+label;
  const msg='เรียน ผู้เกี่ยวข้อง\n\n'+
    'สรุปผลการตรวจสอบระบบ TDAC '+word+' '+label+'\n'+
    '• จำนวนรายงาน: '+s.total+' รอบ\n'+
    '• Readiness เฉลี่ย: '+(s.avgReadiness||0)+'%\n'+
    '• Website PC พร้อม: '+(s.webPcPct||0)+'% · Mobile พร้อม: '+(s.webMobilePct||0)+'%\n'+
    (worst?'• เครื่องที่ควรติดตาม: '+worst.id+' (Not Ready '+worst.notReady+' ครั้ง)\n':'• ไม่พบเครื่อง Kiosk ที่มีปัญหาซ้ำ\n')+
    '\nรายละเอียดทั้งหมดอยู่ในไฟล์ DOCX ที่แนบมาพร้อมอีเมลนี้\n\nขอแสดงความนับถือ\n'+signer;
  const r=await callFn('send-report',{to,subject,attachments:[{content:docxB64,name:'OSO_TDAC_'+suffix+'.docx'}],message:msg});
  if(r.error)return {ok:false,error:r.error};
  logAction('email','report',to+' / '+label+' (DOCX)');return {ok:true,sent:to};
}
async function emailReportPDF(start,end,word,label,suffix){
  const list=($('rptEmail').value||'').normalize('NFKC').replace(/[^\x21-\x7E]/g,'').toLowerCase().split(/[,;]+/).map(s=>s.trim()).filter(Boolean);
  const reMail=/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;
  if(!list.length||!list.every(e=>reMail.test(e)))return toast('อีเมลผู้รับไม่ถูกต้อง: '+(list.join(', ')||'(ว่าง)'),true);
  const to=list.join(',');toast('กำลังสร้างรายงาน DOCX...');
  try{const r=await emailReport(to,start,end,word,label,suffix);if(!r.ok)return toast('ส่งไม่สำเร็จ: '+(r.error||''),true);toast('ระบบอีเมลรับคำขอส่งรายงานแล้ว → '+to+' กรุณาตรวจสอบกล่องจดหมาย');closeReport();}
  catch(e){toast('สร้าง/ส่งรายงานไม่สำเร็จ: '+((e&&e.message)||e),true);}
}

/* ============================================================
   ส่งรายงานรายเดือนอัตโนมัติ (GitHub Actions) + ตั้งค่า
   ============================================================ */
async function sendAutoMonthly(recipientsCsv,force){
  try{
    if(!sb)return {ok:false,error:'ยังไม่ได้ตั้งค่า Supabase'};
    const cfg=await loadAutoReport();
    if(!force&&cfg.enabled!==true)return {ok:true,skipped:true,message:'ปิดการส่งอัตโนมัติอยู่'};
    const now=new Date();
    const start=new Date(now.getFullYear(),now.getMonth()-1,1),end=new Date(now.getFullYear(),now.getMonth(),1);
    const word='ประจำเดือน',label=THAI_MONTHS[start.getMonth()]+' '+(start.getFullYear()+543),suffix=start.getFullYear()+'-'+String(start.getMonth()+1).padStart(2,'0');
    const src=((cfg.recipients||'').trim())||String(recipientsCsv||'');
    const list=src.normalize('NFKC').replace(/[^\x21-\x7E]/g,'').toLowerCase().split(/[,;]+/).map(s=>s.trim()).filter(Boolean);
    const reMail=/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;
    const valid=list.filter(e=>reMail.test(e));
    if(!valid.length)return {ok:false,error:'ไม่มีอีเมลผู้รับที่ถูกต้อง'};
    const r=await emailReport(valid.join(','),start,end,word,label,suffix);
    if(r&&r.ok&&!force){try{const thNow=new Date(Date.now()+7*3600*1000);const monthKey=thNow.getUTCFullYear()+'-'+String(thNow.getUTCMonth()+1).padStart(2,'0');await sb.from('app_settings').update({value:{enabled:cfg.enabled,day:cfg.day,hour:cfg.hour,lastSent:monthKey},updated_at:new Date().toISOString()}).eq('key','auto_report_sched');}catch(e){}}
    return Object.assign({period:label,recipients:valid},r);
  }catch(e){return {ok:false,error:String((e&&e.message)||e)};}
}
window.sendAutoMonthly=sendAutoMonthly;
async function loadAutoReport(){try{const {data}=await sb.from('app_settings').select('value').eq('key','auto_report').maybeSingle();return (data&&data.value)||{};}catch(e){return {};}}
async function renderAutoReport(){
  if(!user.isAdmin){toast('เฉพาะผู้ดูแลระบบ (admin)',true);view='dashboard';return render();}
  $('content').innerHTML=LOADING;
  const cfg=await loadAutoReport();const enabled=cfg.enabled===true,recipients=esc(cfg.recipients||'');
  const day=Number(cfg.day||1),hour=(cfg.hour!=null?Number(cfg.hour):8);
  const dayOpts=Array.from({length:31},(_,i)=>i+1).map(d=>'<option value="'+d+'"'+(d===day?' selected':'')+'>'+d+(d>=29?' (หรือวันสุดท้ายของเดือน)':'')+'</option>').join('');
  const hourOpts=Array.from({length:24},(_,i)=>i).map(hh=>'<option value="'+hh+'"'+(hh===hour?' selected':'')+'>'+String(hh).padStart(2,'0')+':00 น.</option>').join('');
  $('content').innerHTML=
    '<div class="panel"><div class="panel-title">ตั้งค่าส่งรายงานรายเดือนอัตโนมัติ</div>'+
    '<div class="mini" style="margin:6px 0 14px;line-height:1.7">ระบบจะส่งรายงาน <b>DOCX พร้อมกราฟ</b> ทางอีเมลอัตโนมัติตาม <b>วันและเวลา</b> ที่กำหนด (เวลาไทย) โดยใช้ข้อมูล <b>วันที่ 1 ถึงสิ้นเดือนของเดือนก่อนหน้า</b></div>'+
    '<label style="display:flex;align-items:center;gap:10px;background:#f2f7ff;border:1px solid var(--line);border-radius:10px;padding:12px 14px;cursor:pointer;margin-bottom:14px"><input type="checkbox" id="arEnabled" '+(enabled?'checked':'')+' style="width:20px;height:20px;cursor:pointer"><span><b>เปิดการส่งอัตโนมัติ</b></span></label>'+
    '<div class="form-grid"><div class="field"><label class="label">ส่งทุกวันที่ (ของเดือน)</label><select class="input" id="arDay">'+dayOpts+'</select></div><div class="field"><label class="label">เวลาที่ส่ง (เวลาไทย)</label><select class="input" id="arHour">'+hourOpts+'</select></div></div>'+
    '<div class="field"><label class="label">อีเมลผู้รับรายงาน (หลายคนคั่นด้วย , )</label><textarea class="input" id="arRecipients" style="min-height:80px" placeholder="name@example.com, name2@example.com">'+recipients+'</textarea></div>'+
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px"><button class="btn primary" onclick="saveAutoReport()">บันทึกการตั้งค่า</button><button class="btn" onclick="testAutoReport()">✉ ทดสอบส่งทันที (เดือนก่อนหน้า)</button></div>'+
    '<div class="mini" style="margin-top:14px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 13px;line-height:1.7">📌 ต้องตั้งค่า <b>GitHub Secrets</b> (บัญชีบอท) และ <b>Brevo</b> ก่อน ดู <code>AUTO-REPORT.md</code></div></div>';
}
async function saveAutoReport(){
  const enabled=$('arEnabled').checked,recipients=($('arRecipients').value||'').trim();
  const day=Number($('arDay').value)||1,hour=Number($('arHour').value)||0,ts=new Date().toISOString();
  let lastSent=null;try{const {data:pv}=await sb.from('app_settings').select('value').eq('key','auto_report_sched').maybeSingle();lastSent=(pv&&pv.value&&pv.value.lastSent)||null;}catch(e){}
  const r1=await sb.from('app_settings').upsert({key:'auto_report',value:{enabled,recipients,day,hour},updated_at:ts},{onConflict:'key'});
  const r2=await sb.from('app_settings').upsert({key:'auto_report_sched',value:{enabled,day,hour,lastSent},updated_at:ts},{onConflict:'key'});
  if(r1.error||r2.error)return toast('บันทึกไม่สำเร็จ: '+((r1.error||r2.error).message),true);
  logAction('update','auto_report',(enabled?'เปิด':'ปิด')+' · วันที่ '+day+' '+String(hour).padStart(2,'0')+':00 · '+recipients);toast('บันทึกการตั้งค่าแล้ว');
}
async function testAutoReport(){
  const recipients=($('arRecipients').value||'').trim();if(!recipients)return toast('กรุณากรอกอีเมลผู้รับก่อนทดสอบ',true);
  const now=new Date();const start=new Date(now.getFullYear(),now.getMonth()-1,1),end=new Date(now.getFullYear(),now.getMonth(),1);
  const label=THAI_MONTHS[start.getMonth()]+' '+(start.getFullYear()+543);
  if(!confirm('ส่งรายงานทดสอบ ('+label+') ไปยัง:\n'+recipients+' ?'))return;
  const suffix=start.getFullYear()+'-'+String(start.getMonth()+1).padStart(2,'0');
  const list=recipients.normalize('NFKC').replace(/[^\x21-\x7E]/g,'').toLowerCase().split(/[,;]+/).map(s=>s.trim()).filter(Boolean);
  const reMail=/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;const valid=list.filter(e=>reMail.test(e));
  if(!valid.length)return toast('อีเมลผู้รับไม่ถูกต้อง',true);
  toast('กำลังส่งรายงานทดสอบ...');
  const r=await emailReport(valid.join(','),start,end,'ประจำเดือน',label,suffix);
  if(!r.ok)return toast('ส่งไม่สำเร็จ: '+(r.error||''),true);toast('ส่งรายงานทดสอบแล้ว → '+valid.join(', '));
}
