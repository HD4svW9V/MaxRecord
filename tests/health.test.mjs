import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {prepareFood,round1,daily,grams,isPee,isPoop} from '../health-core.mjs';
const food = {type:'ドライ',dryAction:'instant',serveGrams:'３．２',discardGrams:'0.5'};
test('decimal, full width and invalid amounts',()=>{
 assert.equal(prepareFood(food).eatenGrams,2.7);
 for(const n of ['',-1,'Infinity','3abc']) assert.throws(()=>prepareFood({...food,serveGrams:n}));
 assert.throws(()=>prepareFood({...food,discardGrams:4}));
 assert.equal(prepareFood({...food,discardGrams:0}).eatenGrams,3.2);
});
test('discard date and legacy toilet/food data remain meaningful',()=>{
 const logs=[{category:'food',timestamp:'2026-09-11T23:00',details:{type:'ドライ',dryAction:'serve',serveGrams:3}},
 {category:'food',timestamp:'2026-09-12T08:00',details:{type:'ドライ',dryAction:'discard',effectiveDate:'2026-09-12',eatenGrams:2}},
 {category:'food',timestamp:'2026-09-12T09:00',details:{type:'ドライ',amount:'普通'}},
 ...['うんこ','うんち','便','おしっこ','尿','両方'].map(type=>({category:'toilet',timestamp:'2026-09-12T10:00',details:{type}}))];
 assert.equal(daily(logs,'2026-09-11').dry,null);
 assert.deepEqual([daily(logs,'2026-09-12').dry,daily(logs,'2026-09-12').legacy,daily(logs,'2026-09-12').pee,daily(logs,'2026-09-12').poop],[2,1,3,4]);
 assert.equal(isPee('両方'), true);
 assert.equal(isPoop('うんこ'), true);
});
function harness(){
 let app, counter=0; const data=new Map();
 const col={};
 const ctx={prepareFood,round1,daily,grams,isPee,isPoop,console,Date,setInterval:()=>{},setTimeout:()=>{},
 ref:v=>({value:v}),computed:f=>({get value(){return f()}}),watch:()=>{},nextTick:async()=>{},onMounted:()=>{},
 createApp:obj=>({mount(){app=obj.setup()}}),initializeApp:()=>({}),getAuth:()=>({}),getFirestore:()=>({}),Chart:{register(){}},ChartDataLabels:{},
 collection:()=>col,doc:(c,id)=>({id:id||`test-${++counter}`}),runTransaction:async(db,f)=>{
  const pending=[]; await f({get:async r=>({exists:()=>data.has(r.id),data:()=>structuredClone(data.get(r.id))}),set:(r,v)=>pending.push(()=>data.set(r.id,v)),update:(r,v)=>pending.push(()=>{const l=data.get(r.id);for(const [k,val] of Object.entries(v)){if(k.startsWith('details.'))l.details[k.slice(8)]=val;else l[k]=val;}}),delete:r=>pending.push(()=>data.delete(r.id))});
  pending.forEach(f=>f()); app.logs.value=[...data].map(([id,l])=>({id,...structuredClone(l)}));
 }};
 let src=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1];
 src=src.replace(/^\s*import .*?;$/gm,'');
 // Expose only authentication state needed by the persistence harness.
 src=src.replace('categories, weekly, todayHealth,','currentUser, categories, weekly, todayHealth,');
 vm.runInNewContext(src,ctx);
 app.currentUser.value={uid:'test'};app.isOnline.value=true;
 return {app,data};
}
test('atomic serving lifecycle: save, no double discard, edit, reopen on delete',async()=>{
 const {app:a,data}=harness();
 a.openModal('food');a.form.value.food.serveGrams='3.2';a.form.value.timestamp='2026-09-11T23:00';await a.saveLog();
 assert.equal(data.size,1);const serve=a.logs.value[0];
 a.openDiscardModal(serve);a.form.value.timestamp='2026-09-12T08:00';a.form.value.food.discardGrams='0.5';await a.saveLog();
 assert.equal(data.size,2);assert.equal(data.get(serve.id).details.isClosed,true);
 const discard=a.logs.value.find(l=>l.details.dryAction==='discard');assert.equal(discard.details.eatenGrams,2.7);
 a.openDiscardModal(serve);a.form.value.timestamp='2026-09-12T09:00';a.form.value.food.discardGrams='0';await a.saveLog();assert.equal(data.size,2);assert.match(a.bannerNotice.value,/回収済/);
 a.openEditModal(discard);a.form.value.food.discardGrams='1.2';await a.saveLog();assert.equal(data.get(discard.id).details.eatenGrams,2);
 await a.executeDeleteLog(serve.id);assert.equal(data.size,2);
 await a.executeDeleteLog(discard.id);assert.equal(data.size,1);assert.equal(data.get(serve.id).details.isClosed,false);
});
test('legacy edit preserves old type and amount; offline never fakes a save',async()=>{
 const {app:a,data}=harness();
 const old={category:'food',title:'ごはん',timestamp:'2026-09-11T09:00',details:{type:'ドライ',amount:'少なめ',note:'旧記録'}};data.set('old',old);
 a.openEditModal({id:'old',...old});await a.saveLog();assert.equal(data.get('old').details.amount,'少なめ');assert.equal(data.get('old').details.eatenGrams,undefined);
 a.openModal('notice');a.form.value.notice.description='残す';a.isOnline.value=false;await a.saveLog();assert.equal(data.size,1);assert.equal(a.form.value.notice.description,'残す');assert.match(a.bannerNotice.value,/接続/);
});
test('mobile viewport and A4 landscape print contract are present',()=>{
 const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/<meta name="viewport" content="width=device-width, initial-scale=1\.0(?:,[^"]*)?">/);
 assert.match(html,/@page \{ size: A4 landscape; margin: 9mm; \}/);
 assert.match(html,/<svg viewBox="0 0 1160 520"/);
 assert.match(html,/@media print \{[^}]*\.no-print/s);
 assert.doesNotMatch(html,/v-for="tType in[^\n]*\['おしっこ', 'うんち', '両方'\]/);
});

test('water collection uses actual weights, applies evaporation once and reopens on delete', async () => {
 const {app:a,data} = harness();
 a.openModal('water');
 a.form.value.water.serveMl = '２５０．５';
 a.form.value.timestamp = '2026-09-11T23:00';
 await a.saveLog();
 const serve = a.logs.value[0];
 assert.equal(serve.details.evaporationGrams, undefined);
 a.openDiscardWaterModal(serve);
 const today = a.form.value.timestamp.slice(0,10);
 const water = a.form.value.water;
 water.discardMl = '１９０';
 assert.equal(a.waterPreview.value, '60.5 g');
 water.evaporationGrams = 15;
 assert.equal(a.waterPreview.value, '45.5 g');
 await a.saveLog();
 const log = a.logs.value.find(x => x.details.waterAction === 'discard');
 assert.deepEqual([log.details.serveMl, log.details.discardMl, log.details.evaporationGrams,
                   log.details.drunkMl, log.details.effectiveDate], [250.5,190,15,45.5,today]);
 assert.equal(a.reportData.value.at(-1).waterMl, 45.5);
 a.openEditModal(log);
 assert.equal(a.alreadyAdjusted.value, false);
 assert.equal(a.waterPreview.value,'45.5 g');
 await a.saveLog();
 assert.equal(data.get(log.id).details.drunkMl,45.5);
 a.openModal('water');
 assert.equal(a.form.value.water.evaporationGrams,0);
 assert.equal(a.alreadyAdjusted.value,true);
 Object.assign(a.form.value.water,{waterAction:'instant',serveMl:250,discardMl:190,evaporationGrams:15});
 await a.saveLog();
 assert.match(a.bannerNotice.value,/すでに蒸発分/);
 assert.equal(data.size,2);
 a.form.value.timestamp='2026-09-12T09:45';
 assert.equal(a.alreadyAdjusted.value,false);
 a.openEditModal(log);
 a.form.value.water.evaporationGrams=0;
 await a.saveLog();
 assert.equal(data.get(log.id).details.drunkMl,60.5);
 assert.equal(a.todayHealth.value.waterMl,60.5);
 await a.executeDeleteLog(log.id);
 assert.equal(data.get(serve.id).details.isClosed,false);
 assert.equal(a.todayHealth.value.waterMl,null);
});

test('instant water clamps at zero, rejects invalid weights, and preserves prior entries',async()=>{
 for (const [end,adjustment,expected] of [[190,15,45],[190,0,60],[235,15,0],[249,15,0],[251,15,null],['',15,null]]) {
  const {app:a,data}=harness();
  a.openModal('water');
  Object.assign(a.form.value.water,{waterAction:'instant',serveMl:250,discardMl:end,evaporationGrams:adjustment});
  await a.saveLog();
  assert.equal(data.size,expected===null?0:1);
  assert.equal(a.todayHealth.value.waterMl,expected);
 }
 const {app:a,data}=harness();
 const old={category:'water',timestamp:'2026-09-11T09:00',details:{waterAction:'instant',serveMl:250,discardMl:205,drunkMl:45}};
 data.set('old',old);
 a.openEditModal({id:'old',...old});
 assert.equal(a.form.value.water.evaporationGrams,0);
 await a.saveLog();
 assert.equal(data.get('old').details.drunkMl,45);
});
