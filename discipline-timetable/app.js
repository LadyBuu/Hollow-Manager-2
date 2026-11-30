(() => {
  'use strict';
  const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const COLORS = ['lilac','blue','mint','peach','rose','yellow'];
  const STORAGE_KEY = 'discipline-timetable-v1';
  const THEME_KEY = 'discipline-timetable-theme-v1';
  const THEMES = ['dark','light','pastel','carnival','stained-glass-dark','stained-glass-light','deco-nouveau','vaporwave','maximal','gits','grotesque','illuminated','discowing','choc-cake','dada','ukiyo-e','brutalist','orchestrion','rococo','nautical-tile','dating-sim'];
  const $ = id => document.getElementById(id);
  let state = loadState(), selectedDisciplineId = null, editingSlotId = null, pendingImport = null;

  function uid(prefix='id'){return prefix+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8)}
  function number(v){return Number.isFinite(Number(v))?Number(v):0}
  function loadState(){try{const v=JSON.parse(localStorage.getItem(STORAGE_KEY));if(v&&Array.isArray(v.disciplines)&&Array.isArray(v.slots))return normalize(v)}catch(e){}return {version:1,disciplines:[],slots:[]}}
  function normalize(v){return {version:1,disciplines:v.disciplines.filter(x=>x&&typeof x.name==='string').map(x=>({id:String(x.id||uid('disc')),name:x.name.trim(),weeklyHours:Math.max(0,number(x.weeklyHours)),color:COLORS.includes(x.color)?x.color:'lilac'})),slots:(v.slots||[]).filter(x=>x&&v.disciplines.some(d=>String(d.id)===String(x.disciplineId))).map(x=>({id:String(x.id||uid('slot')),disciplineId:String(x.disciplineId),day:Math.min(7,Math.max(1,number(x.day)||1)),start:validTime(x.start)?x.start:'09:00',duration:Math.min(12,Math.max(.5,number(x.duration)||1))}))}}
  function validTime(v){return /^([01]\d|2[0-3]):[0-5]\d$/.test(v||'')}
  function save(){localStorage.setItem(STORAGE_KEY,JSON.stringify(state));render()}
  function applyTheme(theme){const chosen=THEMES.includes(theme)?theme:'light';document.body.dataset.theme=chosen;$('themeSelect').value=chosen;localStorage.setItem(THEME_KEY,chosen)}
  function hours(n){return Number.isInteger(n)?n+'h':n.toFixed(1)+'h'}
  function discipline(id){return state.disciplines.find(d=>d.id===id)}
  function slotEnd(s){const [h,m]=s.start.split(':').map(Number);return h*60+m+s.duration*60}
  function overlaps(a,b){return a.day===b.day&&a.start<b.end&&b.start<a.end}
  function slotRange(s){const [h,m]=s.start.split(':').map(Number);return {start:h*60+m,end:slotEnd(s)}}
  function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  function render(){
    $('disciplineCount').textContent=state.disciplines.length;
    const total=state.slots.reduce((a,s)=>a+s.duration,0),target=state.disciplines.reduce((a,d)=>a+d.weeklyHours,0);
    $('scheduledTotal').textContent=hours(total);$('targetTotal').textContent=hours(target);$('remainingTotal').textContent=hours(Math.max(0,target-total));
    $('disciplineList').innerHTML=state.disciplines.length?state.disciplines.map(d=>{const done=state.slots.filter(s=>s.disciplineId===d.id).reduce((a,s)=>a+s.duration,0);return '<button class="discipline-item '+(selectedDisciplineId===d.id?'active':'')+'" data-discipline="'+escapeHtml(d.id)+'"><i class="swatch tone-'+d.color+'"></i><span class="discipline-meta"><span class="discipline-name">'+escapeHtml(d.name)+'</span><span class="discipline-hours">'+hours(done)+' / '+hours(d.weeklyHours)+' scheduled</span></span></button>'}).join(''):'<p class="hint">No disciplines yet. Add your first one above.</p>';
    renderTimetable();
    if(selectedDisciplineId&&!discipline(selectedDisciplineId))selectedDisciplineId=null;
  }
  function renderTimetable(){
    const hoursRows=Array.from({length:16},(_,i)=>i+7), days=DAYS.map((d,i)=>'<th>'+d+'</th>').join('');
    let html='<table class="timetable"><thead><tr><th></th>'+days+'</tr></thead><tbody>';
    for(const h of hoursRows){html+='<tr><td>'+String(h).padStart(2,'0')+':00</td>';for(let day=1;day<=7;day++){const slots=state.slots.filter(s=>s.day===day&&Math.floor(slotRange(s).start/60)===h).sort((a,b)=>a.start.localeCompare(b.start));html+='<td class="day-cell" data-day="'+day+'" data-hour="'+h+'">'+slots.map(s=>{const d=discipline(s.disciplineId);if(!d)return '';return '<button class="slot tone-'+d.color+'" data-slot="'+escapeHtml(s.id)+'" title="Edit '+escapeHtml(d.name)+'"><strong>'+escapeHtml(d.name)+'</strong><span>'+s.start+' · '+hours(s.duration)+'</span></button>'}).join('')+'</td>'}html+='</tr>'}
    html+='</tbody></table>';$('timetable').innerHTML=html;
  }
  function openDiscipline(id=null){selectedDisciplineId=id;const d=id?discipline(id):null;$('editorTitle').textContent=d?'Edit discipline':'New discipline';$('disciplineName').value=d?.name||'';$('disciplineHours').value=d?.weeklyHours??3;$('disciplineColor').value=d?.color||'lilac';$('deleteDisciplineBtn').hidden=!d;render()}
  function openSlot(id=null,defaults={}){if(!state.disciplines.length){openDiscipline();$('disciplineName').focus();return}editingSlotId=id;const s=id?state.slots.find(x=>x.id===id):null;$('slotDialogTitle').textContent=s?'Edit session':'Add session';$('slotDiscipline').innerHTML=state.disciplines.map(d=>'<option value="'+escapeHtml(d.id)+'">'+escapeHtml(d.name)+'</option>').join('');$('slotDiscipline').value=s?.disciplineId||defaults.disciplineId||selectedDisciplineId||state.disciplines[0].id;$('slotDay').value=s?.day||defaults.day||1;$('slotStart').value=s?.start||defaults.start||'09:00';$('slotDuration').value=s?.duration||1;$('slotError').textContent='';$('deleteSlotBtn').hidden=!s;$('slotDialog').showModal()}
  function closeSlot(){$('slotDialog').close();editingSlotId=null}
  $('addDisciplineBtn').addEventListener('click',()=>openDiscipline());
  $('disciplineList').addEventListener('click',e=>{const b=e.target.closest('[data-discipline]');if(b)openDiscipline(b.dataset.discipline)});
  $('disciplineForm').addEventListener('submit',e=>{e.preventDefault();const name=$('disciplineName').value.trim(),weeklyHours=number($('disciplineHours').value);if(!name||weeklyHours<0||weeklyHours>60)return;let d=discipline(selectedDisciplineId);if(d)Object.assign(d,{name,weeklyHours,color:$('disciplineColor').value});else{d={id:uid('disc'),name,weeklyHours,color:$('disciplineColor').value};state.disciplines.push(d);selectedDisciplineId=d.id}save();openDiscipline(d.id)});
  $('deleteDisciplineBtn').addEventListener('click',()=>{const d=discipline(selectedDisciplineId);if(!d||!confirm('Delete '+d.name+' and all its timetable sessions?'))return;state.disciplines=state.disciplines.filter(x=>x.id!==d.id);state.slots=state.slots.filter(x=>x.disciplineId!==d.id);selectedDisciplineId=null;save();openDiscipline()});
  $('addSlotBtn').addEventListener('click',()=>openSlot());
  $('timetable').addEventListener('click',e=>{const b=e.target.closest('[data-slot]');if(b){openSlot(b.dataset.slot);return}const cell=e.target.closest('[data-day][data-hour]');if(cell){const hour=String(cell.dataset.hour).padStart(2,'0');openSlot(null,{day:Number(cell.dataset.day),start:hour+':00'})}});
  $('slotForm').addEventListener('submit',e=>{e.preventDefault();const s={id:editingSlotId||uid('slot'),disciplineId:$('slotDiscipline').value,day:Number($('slotDay').value),start:$('slotStart').value,duration:number($('slotDuration').value)};if(!validTime(s.start)||s.duration<.5||s.duration>12||slotEnd(s)>1440){$('slotError').textContent='Check the start time and duration.';return}const range=slotRange(s),candidate={day:s.day,start:range.start,end:range.end};const conflict=state.slots.find(x=>x.id!==s.id&&overlaps(candidate,{day:x.day,...slotRange(x)}));if(conflict){$('slotError').textContent='This overlaps another session ('+discipline(conflict.disciplineId)?.name+').';return}const i=state.slots.findIndex(x=>x.id===s.id);if(i>=0)state.slots[i]=s;else state.slots.push(s);selectedDisciplineId=s.disciplineId;closeSlot();save()});
  $('deleteSlotBtn').addEventListener('click',()=>{if(!editingSlotId)return;state.slots=state.slots.filter(s=>s.id!==editingSlotId);closeSlot();save()});
  $('closeDialog').addEventListener('click',closeSlot);
  $('exportBtn').addEventListener('click',()=>{const blob=new Blob([JSON.stringify({app:'discipline-timetable',version:1,exportedAt:new Date().toISOString(),disciplines:state.disciplines,slots:state.slots},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='discipline-timetable.json';a.click();URL.revokeObjectURL(url)});
  $('importBtn').addEventListener('click',()=>$('importFile').click());
  $('importFile').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{const parsed=JSON.parse(await file.text());if(!parsed||!Array.isArray(parsed.disciplines)||!Array.isArray(parsed.slots))throw new Error('Expected a timetable JSON with disciplines and slots.');pendingImport=normalize(parsed);$('importDialog').showModal()}catch(err){alert('Could not import: '+err.message)}});
  function importData(mode){if(!pendingImport)return;if(mode==='replace')state=pendingImport;else{const idMap={};for(const d of pendingImport.disciplines){let existing=state.disciplines.find(x=>x.name.toLowerCase()===d.name.toLowerCase());if(!existing){existing={...d,id:uid('disc')};state.disciplines.push(existing)}idMap[d.id]=existing.id}for(const s of pendingImport.slots){const mapped={...s,id:uid('slot'),disciplineId:idMap[s.disciplineId]};const range=slotRange(mapped),candidate={day:mapped.day,start:range.start,end:range.end};if(!state.slots.some(x=>overlaps(candidate,{day:x.day,...slotRange(x)})))state.slots.push(mapped)}}pendingImport=null;$('importDialog').close();save();openDiscipline()}
  $('replaceImport').addEventListener('click',()=>importData('replace'));$('mergeImport').addEventListener('click',()=>importData('merge'));$('closeImport').addEventListener('click',()=>{$('importDialog').close();pendingImport=null});
  $('themeSelect').addEventListener('change',e=>applyTheme(e.target.value));
  applyTheme(localStorage.getItem(THEME_KEY)||'light');
  render();openDiscipline();
})();