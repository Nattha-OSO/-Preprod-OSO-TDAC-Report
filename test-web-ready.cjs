const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const app=fs.readFileSync(__dirname+'/app.js','utf8'),idx=fs.readFileSync(__dirname+'/index.html','utf8'),guide=fs.readFileSync(__dirname+'/guide.html','utf8');
const c={window:{addEventListener(){}},document:{addEventListener(){}},setTimeout,clearTimeout};vm.createContext(c);vm.runInContext(app,c);
// Website (PC/Mobile): ปุ่ม 2 สถานะ Ready / Not Ready เหมือนปุ่มของ Kiosk
const webLbl=vm.runInContext('webLbl',c);
const mk=checked=>{const cls=new Set(),span={textContent:''};const label={classList:{toggle:(k,on)=>on?cls.add(k):cls.delete(k)},querySelector:()=>span};return{cb:{checked,closest:()=>label},cls,span};};
let t=mk(true);webLbl(t.cb);assert.equal(t.span.textContent,'✓ Ready');assert.ok(t.cls.has('on')&&!t.cls.has('off'));
t=mk(false);webLbl(t.cb);assert.equal(t.span.textContent,'✘ Not Ready');assert.ok(t.cls.has('off')&&!t.cls.has('on'));
// ฟอร์มสาธารณะ: เริ่มต้น Not Ready และไม่มีข้อความ System Ready ในปุ่ม
for(const id of ['lblWebPc','lblWebMobile'])assert.ok(new RegExp('id="'+id+'"').test(idx)&&idx.includes('class="chk webchk off" id="'+id+'"'),id+' starts off');
assert.ok(!/<span>System Ready<\/span>/.test(idx),'no System Ready button text in form');
assert.ok(!/<span>System Ready<\/span>/.test(app),'no System Ready button text in admin edit');
assert.equal((app.match(/onchange=\\?"webLbl\(this\)/g)||[]).length,2,'admin edit toggles label');
assert.ok(idx.includes('onchange="togglePubWeb('),'form toggle kept');
// ร่าง/รีเซ็ตต้องซิงก์ป้ายปุ่ม
assert.ok(/function applyDraft[\s\S]*?webLbl\(\$\('pubWebPc'\)\)[\s\S]*?webLbl\(\$\('pubWebMobile'\)\)/.test(app),'applyDraft syncs label');
assert.ok(/function resetPublic[\s\S]*?webLbl\(\$\('pubWebPc'\)\)[\s\S]*?webLbl\(\$\('pubWebMobile'\)\)/.test(app),'resetPublic syncs label');
// Not Ready ต้องมีเหตุผลทุกครั้ง ทั้งตอนส่งและตอนแอดมินแก้ไข
assert.ok(/function submitPublic[\s\S]*?!\$\('pubWebPc'\)\.checked&&!\(\$\('pubWebPcRemark'\)/.test(app)||/!\$\('pubWebPc'\)\.checked&&!\(\$\('pubWebPcRemark'\)\.value/.test(app),'submit requires reason');
const save=app.slice(app.indexOf('async function saveReportDetail'));
assert.ok(/\['rdWebPc','rdWebPcRemark'\],\['rdWebMobile','rdWebMobileRemark'\]\]\)if\(!\$\(cb\)\.checked&&!\(\$\(rm\)\.value\|\|''\)\.trim\(\)/.test(save),'admin edit requires reason (PC+Mobile)');
assert.ok(guide.includes('Ready / Not Ready'),'guide mentions Ready / Not Ready');
console.log('PASS website Ready/Not Ready button, reason required');
// ไม่แสดงช่องเช็คบ็อกซ์ในส่วนที่ 3 (ปุ่มอย่างเดียว) ทั้งฟอร์มและหน้าแอดมิน
assert.equal((idx.match(/class="chk webchk off" id="lblWeb/g)||[]).length,2,'form labels webchk');
assert.equal((app.match(/class=\?"chk webchk'\+\(r\.web/g)||[]).length,2,'admin labels webchk');
assert.ok(/\.chk\.webchk input\{[^}]*opacity:0/.test(idx),'checkbox hidden by css');
console.log('PASS website checkbox hidden');
