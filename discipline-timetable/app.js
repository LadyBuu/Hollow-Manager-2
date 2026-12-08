(() => {
  'use strict';
  const DAYS = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const COLORS = ['lilac','blue','mint','peach','rose','yellow'];
  const STORAGE_KEY = 'discipline-timetable-v1';
  const THEME_KEY = 'discipline-timetable-theme-v1';
  const VIEW_KEY = 'discipline-timetable-view-v1';
  const LIBRARY_KEY = 'discipline-timetable-library-v1';
  const THEMES = ['dark','light','vaporwave','pastel','carnival','maximal','gits','stained-glass','stained-glass-dark','deco-nouveau','grotesque','illuminated','discowing','choc-cake','dada','ukiyo-e','brutalist','orchestrion','rococo','nautical-tile','dating-sim'];
  const $ = id => document.getElementById(id);
  const EMPTY_STATE={version:1,degreeName:'',disciplines:[],slots:[]};
  // Keep a permanent reference because the editor is moved between list entries.
  const disciplineEditorElement = $('disciplineEditor');
  let state = loadState(), selectedDisciplineId = null, editingSlotId = null, pendingImport = null, calendarView = loadCalendarView(), calendarSemester = calendarView.semester, calendarYear = calendarView.year, disciplineYearFilter = 'all', disciplineSemesterFilter = 'all', disciplineTypeFilter = 'all';

  let degreeLibrary = loadDegreeLibrary(state);
  state = TimetableStorage.clone(degreeLibrary.degrees.find(d=>d.id===degreeLibrary.activeId)?.plan || state);
  function loadDegreeLibrary(current){
    try{
      const saved=JSON.parse(localStorage.getItem(LIBRARY_KEY)||'null');
      if(saved&&saved.version===1&&Array.isArray(saved.degrees)&&saved.degrees.length){
        const degrees=saved.degrees.filter(d=>d&&typeof d.id==='string'&&d.plan&&Array.isArray(d.plan.disciplines)&&Array.isArray(d.plan.slots)).map(d=>({id:d.id,name:String(d.name||d.plan.degreeName||'Untitled degree'),plan:normalize(d.plan)}));
        if(degrees.length)return {version:1,activeId:degrees.some(d=>d.id===saved.activeId)?saved.activeId:degrees[0].id,degrees};
      }
    }catch(e){setStorageStatus('Could not read the degree library. Your previous single-degree plan is still available.',true);}
    const first={id:uid('degree'),name:current.degreeName||'My degree',plan:TimetableStorage.clone(current)};
    const library={version:1,activeId:first.id,degrees:[first]};
    try{localStorage.setItem(LIBRARY_KEY,JSON.stringify(library));}catch(e){setStorageStatus('Could not initialise the degree library. Export a backup before changing degrees.',true);}
    return library;
  }
  function saveDegreeLibrary(){
    try{localStorage.setItem(LIBRARY_KEY,JSON.stringify(degreeLibrary));return true;}
    catch(e){setStorageStatus('The degree library could not be saved. Export all data before leaving this page.',true);return false;}
  }
  function activeDegree(){return degreeLibrary.degrees.find(d=>d.id===degreeLibrary.activeId);}
  function syncActiveDegree(next=state){
    const active=activeDegree();if(!active)return false;
    active.plan=TimetableStorage.clone(next);active.name=String(next.degreeName||active.name||'Untitled degree');
    return saveDegreeLibrary();
  }
  function renderDegreeManager(){
    $('degreeLibraryList').innerHTML=degreeLibrary.degrees.map(d=>'<div class="degree-library-entry"><button type="button" class="degree-library-choice '+(d.id===degreeLibrary.activeId?'active':'')+'" data-open-degree="'+escapeHtml(d.id)+'"><strong>'+escapeHtml(d.name||'Untitled degree')+'</strong><span>'+(d.plan.disciplines?.length||0)+' disciplines · '+(d.plan.slots?.length||0)+' sessions</span>'+(d.id===degreeLibrary.activeId?'<em>Currently open</em>':'')+'</button><button type="button" class="button danger small" data-delete-degree="'+escapeHtml(d.id)+'" '+(degreeLibrary.degrees.length===1?'disabled':'')+'>Delete</button></div>').join('')||'<p class="hint">No saved degrees yet.</p>';
  }
  function openDegreeManager(){
    const dialog=$('degreeDialog');
    if(!dialog)return;
    renderDegreeManager();
    if(dialog.open)return;
    try{dialog.showModal();}
    catch(error){
      // Older/incompatible browsers can fail showModal; keep the manager usable as a non-modal dialog.
      if(!dialog.open)dialog.setAttribute('open','');
      setStorageStatus('The degree manager opened without a modal backdrop because this browser does not support the modal dialog API.',true);
    }
  }
  function switchDegree(id){
    const target=degreeLibrary.degrees.find(d=>d.id===id);if(!target)return;
    if(!syncActiveDegree(state)){alert('Could not save the current degree. Switching was cancelled to protect your changes.');return;}
    degreeLibrary.activeId=id;
    state=TimetableStorage.clone(target.plan);
    selectedDisciplineId=null;editingSlotId=null;disciplineEditorElement.hidden=true;
    persistState(state);saveDegreeLibrary();
    if($('degreeDialog').open)$('degreeDialog').close();render();
    setStorageStatus('Opened '+(target.name||'degree')+'. Changes save separately from other degree plans.');
  }
  function createDegree(name){
    const clean=String(name||'').trim();if(!clean){alert('Enter a name for the new degree.');return;}
    if(!syncActiveDegree(state)){alert('Could not save the current degree. Creating another degree was cancelled to protect your changes.');return;}
    const entry={id:uid('degree'),name:clean,plan:{version:1,degreeName:clean,disciplines:[],slots:[]}};
    degreeLibrary.degrees.push(entry);degreeLibrary.activeId=entry.id;state=TimetableStorage.clone(entry.plan);
    selectedDisciplineId=null;editingSlotId=null;disciplineEditorElement.hidden=true;
    if(!persistState(state)||!saveDegreeLibrary()){alert('The new degree could not be safely saved. Export all data before continuing.');return;}
    $('newDegreeName').value='';renderDegreeManager();if($('degreeDialog').open)$('degreeDialog').close();render();
  }
  function deleteDegree(id){
    if(degreeLibrary.degrees.length<=1){alert('Keep at least one degree plan.');return;}
    const target=degreeLibrary.degrees.find(d=>d.id===id);if(!target||!confirm('Delete the degree "'+target.name+'" and all its data? This cannot be undone.'))return;
    degreeLibrary.degrees=degreeLibrary.degrees.filter(d=>d.id!==id);
    if(degreeLibrary.activeId===id){degreeLibrary.activeId=degreeLibrary.degrees[0].id;state=TimetableStorage.clone(activeDegree().plan);persistState(state);}
    if(!saveDegreeLibrary())return;
    renderDegreeManager();render();
  }
  function loadCalendarView(){try{const saved=JSON.parse(localStorage.getItem(VIEW_KEY)||'{}');return {year:typeof saved.year==='string'?saved.year:'all',semester:['all','semester-1','semester-2'].includes(saved.semester)?saved.semester:'all'};}catch(e){return {year:'all',semester:'all'};}}
  function saveCalendarView(){try{localStorage.setItem(VIEW_KEY,JSON.stringify({year:calendarYear,semester:calendarSemester}));}catch(e){setStorageStatus('Your timetable is saved, but the selected year and semester could not be remembered.',true);}}
  function uid(prefix='id'){return prefix+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8)}
  function number(v){return Number.isFinite(Number(v))?Number(v):0}
  function setStorageStatus(message,error=false){const el=$('storageStatus');if(el){el.textContent=message;el.dataset.state=error?'error':'ok';}}
  function getStorage(){try{return window.localStorage}catch(e){return null}}
  function persistState(next=state){const result=TimetableStorage.write(getStorage(),STORAGE_KEY,next);const librarySaved=result.ok?syncActiveDegree(next):false;setStorageStatus(result.ok&&librarySaved?'Saved in this browser':'Could not save all degree data. Your changes remain in memory. Export all data before leaving this page.',!(result.ok&&librarySaved));return result.ok&&librarySaved}
  function loadState(){const result=TimetableStorage.read(getStorage(),STORAGE_KEY,EMPTY_STATE,v=>{TimetableStorage.assertSupportedVersion(v);if(!v||!Array.isArray(v.disciplines)||!Array.isArray(v.slots))throw new Error('Invalid timetable data');return normalize(v)});if(result.error)setStorageStatus('Could not read saved data. Starting with an empty in-memory plan.',true);else setStorageStatus(result.found?'Loaded saved plan from this browser':'Ready. Changes will save in this browser.');return result.state}
  function normalize(v){return {version:1,degreeName:String(v.degreeName||''),disciplines:v.disciplines.filter(x=>x&&typeof x.name==='string').map(x=>({id:String(x.id||uid('disc')),name:x.name.trim(),weeklyHours:Math.max(0,number(x.weeklyHours)),color:COLORS.includes(x.color)?x.color:'lilac',semester:['semester-1','semester-2','full-year'].includes(x.semester)?x.semester:'full-year',classType:x.classType==='optional'?'optional':'common',credits:Math.max(0,number(x.credits)),year:Number.isInteger(Number(x.year))&&Number(x.year)>=1?Number(x.year):null})),slots:(v.slots||[]).filter(x=>x&&v.disciplines.some(d=>String(d.id)===String(x.disciplineId))).map(x=>({id:String(x.id||uid('slot')),disciplineId:String(x.disciplineId),day:Math.min(7,Math.max(1,number(x.day)||1)),start:validTime(x.start)?x.start:'09:00',duration:Math.min(12,Math.max(.5,number(x.duration)||1))}))}}
  function validTime(v){return /^([01]\d|2[0-3]):[0-5]\d$/.test(v||'')}
  function save(){persistState();render()}
  function applyTheme(theme){const chosen=THEMES.includes(theme)?theme:'dark';document.body.dataset.theme=chosen;$('themeSelect').value=chosen;try{localStorage.setItem(THEME_KEY,chosen)}catch(e){setStorageStatus('Theme could not be saved in this browser.',true)}}
  function hours(n){return Number.isInteger(n)?n+'h':n.toFixed(1)+'h'}
  function discipline(id){return state.disciplines.find(d=>d.id===id)}
  function appliesToCalendar(d){return !!d&&(calendarSemester==='all'||d.semester==='full-year'||d.semester===calendarSemester)}
  function visibleDisciplines(){return state.disciplines.filter(d=>appliesToCalendar(d)&&(calendarYear==='all'||d.year===null||String(d.year)===calendarYear))}
  function renderCalendarYearFilter(){
    const select=$('calendarYear'),years=[...new Set(state.disciplines.map(d=>d.year).filter(Number.isInteger))].sort((a,b)=>a-b);
    select.innerHTML='<option value="all">All years overview</option>'+years.map(y=>'<option value="'+y+'">Year '+y+'</option>').join('');
    if(calendarYear!=='all'&&!years.some(y=>String(y)===calendarYear)){calendarYear='all';saveCalendarView();}
    select.value=calendarYear;
  }
  function listedDisciplines(){return visibleDisciplines().filter(d=>(disciplineYearFilter==='all'||d.year===null||String(d.year)===disciplineYearFilter)&&(disciplineSemesterFilter==='all'||d.semester===disciplineSemesterFilter)&&(disciplineTypeFilter==='all'||d.classType===disciplineTypeFilter)).sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}))}
  function renderYearFilter(){const select=$('disciplineYearFilter'),years=[...new Set(state.disciplines.map(d=>d.year).filter(y=>Number.isInteger(y)))].sort((a,b)=>a-b);select.innerHTML='<option value="all">All years</option>'+years.map(y=>'<option value="'+y+'">Year '+y+'</option>').join('');if(disciplineYearFilter!=='all'&&!years.some(y=>String(y)===disciplineYearFilter))disciplineYearFilter='all';select.value=disciplineYearFilter}
  function visibleSlots(){const ids=new Set(visibleDisciplines().map(d=>d.id));return state.slots.filter(s=>ids.has(s.disciplineId))}
  function slotEnd(s){const [h,m]=s.start.split(':').map(Number);return h*60+m+s.duration*60}
  function overlaps(a,b){return a.day===b.day&&a.start<b.end&&b.start<a.end}
  function sessionsConflict(a,b){
    return TimetableDomain.sessionsConflict(a,b,state.disciplines);
  }
  function slotRange(s){const [h,m]=s.start.split(':').map(Number);return {start:h*60+m,end:slotEnd(s)}}
  function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  function ectsFor(ds,semester){return TimetableDomain.ectsTotals(ds)[semester==='semester-1'?'semester1':semester==='semester-2'?'semester2':'fullYear']}
  function fmtEcts(n){return n.toLocaleString(undefined,{maximumFractionDigits:1})}
  function renderDegreeOverview(){
    const overview=TimetableDomain.yearOverview(state.disciplines,state.slots);
    const rows=overview.years.map(row=>{
      const e=row.ects;
      const status=part=>part.target===0?'No weekly target':part.complete?'Complete':'Needs scheduling';
      return '<div class="degree-year-row"><strong>Year '+row.year+'</strong><span>'+row.disciplines+' disciplines</span><span>'+fmtEcts(e.semester1Total)+' S1 total ECTS</span><span>'+fmtEcts(e.semester2Total)+' S2 total ECTS</span><span>'+fmtEcts(e.fullYear)+' full-year ECTS</span><b>'+fmtEcts(e.total)+' total ECTS</b><span>S1 '+hours(row.semester1.scheduled)+' / '+hours(row.semester1.target)+'</span><span class="year-status '+(row.semester1.complete?'complete':'incomplete')+'">'+status(row.semester1)+'</span><span>S2 '+hours(row.semester2.scheduled)+' / '+hours(row.semester2.target)+'</span><span class="year-status '+(row.semester2.complete?'complete':'incomplete')+'">'+status(row.semester2)+'</span></div>';
    }).join('');
    const unassigned=overview.unassigned;
    const unassignedRow=unassigned.disciplines?'<div class="degree-year-row unassigned-year-row"><strong>Unassigned year</strong><span>'+unassigned.disciplines+' disciplines</span><span>'+fmtEcts(unassigned.ects.semester1Total)+' S1 total ECTS</span><span>'+fmtEcts(unassigned.ects.semester2Total)+' S2 total ECTS</span><span>'+fmtEcts(unassigned.ects.fullYear)+' full-year ECTS</span><b>'+fmtEcts(unassigned.ects.total)+' total ECTS</b><span>Assign a year for progress tracking</span></div>':'';
    $('degreeYearOverview').innerHTML=rows||unassignedRow?rows+unassignedRow:'<p class="hint">Add disciplines to build the degree overview.</p>';
  }
  function render(){
    renderYearFilter();
    renderCalendarYearFilter();
    $('degreeName').value=state.degreeName||'';
    const allEcts=state.disciplines.reduce((sum,d)=>sum+d.credits,0);
    $('ectsTotal').textContent=fmtEcts(allEcts);
    renderDegreeOverview();
    const listed=listedDisciplines();
    const activeElement=document.activeElement,editorHadFocus=disciplineEditorElement.contains(activeElement),focusedFieldId=editorHadFocus?activeElement.id:null;
    let selection=null;try{if(editorHadFocus&&typeof activeElement.selectionStart==='number')selection=[activeElement.selectionStart,activeElement.selectionEnd]}catch(e){}
    if(disciplineEditorElement.parentNode)disciplineEditorElement.parentNode.removeChild(disciplineEditorElement);
    $('disciplineCount').textContent=listed.length;
    const shownDisciplines=visibleDisciplines(),shownSlots=visibleSlots();
    const stats=TimetableDomain.semesterStats(state.disciplines,state.slots,{year:calendarYear==='all'?null:Number(calendarYear),semester:calendarSemester});
    $('scheduledTotal').textContent=hours(stats.scheduled);$('targetTotal').textContent=hours(stats.target);$('remainingTotal').textContent=hours(stats.remaining);
    $('disciplineList').innerHTML=listed.length?listed.map(d=>{const done=state.slots.filter(s=>s.disciplineId===d.id).reduce((a,s)=>a+s.duration,0);return '<div class="discipline-entry"><button class="discipline-item '+(selectedDisciplineId===d.id?'active':'')+'" data-discipline="'+escapeHtml(d.id)+'"><i class="swatch tone-'+d.color+'"></i><span class="discipline-meta"><span class="discipline-name">'+escapeHtml(d.name)+'</span><span class="discipline-hours">'+hours(done)+' / '+hours(d.weeklyHours)+' scheduled</span></span></button></div>'}).join(''):'<p class="hint">No disciplines yet. Add your first one above.</p>';
    placeDisciplineEditor(selectedDisciplineId);
    if(editorHadFocus&&focusedFieldId){const field=$(focusedFieldId);if(field){field.focus({preventScroll:true});if(selection)try{field.setSelectionRange(selection[0],selection[1])}catch(e){}}}
    renderTimetable();
    if(selectedDisciplineId&&!discipline(selectedDisciplineId))selectedDisciplineId=null;
  }
  function renderTimetable(){
    const yearCount=new Set(state.disciplines.map(d=>d.year).filter(Number.isInteger)).size;
    if(calendarYear==='all'&&yearCount>1){$('timetable').innerHTML='<p class="hint year-overview-hint">The degree contains multiple year schedules. Choose a year above to view its weekly timetable. The year overview tracks completion and ECTS for every year.</p>';return;}
    const rows=Array.from({length:32},(_,i)=>i), days=DAYS.map(d=>'<th>'+d+'</th>').join('');
    const starts=new Map();
    for(const s of visibleSlots()){const mins=slotRange(s).start;const row=Math.max(0,Math.min(31,Math.floor((mins-420)/30)));if(!starts.has(s.day+'-'+row))starts.set(s.day+'-'+row,[]);starts.get(s.day+'-'+row).push(s)}
    let html='<table class="timetable"><thead><tr><th></th>'+days+'</tr></thead><tbody>';
    for(const row of rows){const mins=420+row*30,h=Math.floor(mins/60),m=mins%60;html+='<tr><td class="time-label">'+(m===0?String(h).padStart(2,'0')+':00':'')+'</td>';
      for(let day=1;day<=7;day++){
        const key=day+'-'+row, slots=(starts.get(key)||[]).sort((a,b)=>a.start.localeCompare(b.start));
        if(slots.length){const s=slots[0],d=discipline(s.disciplineId);if(!d){html+='<td class="day-cell"></td>';continue}
          const span=Math.max(1,Math.round(s.duration*2));
          html+='<td class="day-cell slot-cell" rowspan="'+span+'"><button class="slot tone-'+d.color+'" data-slot="'+escapeHtml(s.id)+'" title="Edit '+escapeHtml(d.name)+'"><strong>'+escapeHtml(d.name)+'</strong><span>'+s.start+' · '+hours(s.duration)+'</span><small>'+(d.classType==='optional'?'Optional':'Common')+' · '+(d.semester==='semester-1'?'S1':d.semester==='semester-2'?'S2':'Full year')+' · '+d.credits+' cr</small></button></td>';
        }else if(!visibleSlots().some(s=>s.day===day&&Math.floor((slotRange(s).start-420)/30)<row&&Math.floor((slotRange(s).start-420)/30)+Math.round(s.duration*2)>row)){
          html+='<td class="day-cell" data-day="'+day+'" data-hour="'+h+'" data-minute="'+m+'"></td>';
        }
      }
      html+='</tr>';
    }
    html+='</tbody></table>';$('timetable').innerHTML=html;
  }
  function placeDisciplineEditor(id=null){
    const editor=disciplineEditorElement,list=$('disciplineList');
    if(!editor||!list||!list.parentNode)return;
    const selected=id?Array.from(list.querySelectorAll('[data-discipline]')).find(el=>el.dataset.discipline===String(id)):null;
    const entry=selected?.closest('.discipline-entry');
    if(entry)entry.appendChild(editor);
    else list.parentNode.insertBefore(editor,list.nextSibling);
  }
  function openDiscipline(id=null){
    const editor=disciplineEditorElement;
    if(!editor)return;
    editor.hidden=false;
    selectedDisciplineId=id;
    const d=id?discipline(id):null;
    const fields={
      title:$('editorTitle'),name:$('disciplineName'),hours:$('disciplineHours'),
      year:$('disciplineYear'),semester:$('disciplineSemester'),type:$('disciplineType'),
      credits:$('disciplineCredits'),color:$('disciplineColor'),deleteButton:$('deleteDisciplineBtn')
    };
    if(Object.values(fields).some(el=>!el))return;
    fields.title.textContent=d?'Edit discipline':'New discipline';
    fields.name.value=d?.name||'';
    fields.hours.value=d?.weeklyHours??3;
    fields.year.value=d?.year??'';
    fields.semester.value=d?.semester||'full-year';
    fields.type.value=d?.classType||'common';
    fields.credits.value=d?.credits??0;
    fields.color.value=d?.color||'lilac';
    fields.deleteButton.hidden=!d;
    render();
    placeDisciplineEditor(id);
  }
  function openSlot(id=null,defaults={}){if(calendarYear==='all'&&new Set(state.disciplines.map(d=>d.year).filter(Number.isInteger)).size>1){alert('Choose a timetable year before adding or editing a session.');return}const available=visibleDisciplines();if(!available.length){alert('There are no disciplines for this calendar semester. Add or change a discipline first.');return}editingSlotId=id;const s=id?state.slots.find(x=>x.id===id):null;$('slotDialogTitle').textContent=s?'Edit session':'Add session';$('slotDiscipline').innerHTML=available.map(d=>'<option value="'+escapeHtml(d.id)+'">'+escapeHtml(d.name)+'</option>').join('');$('slotDiscipline').value=(s&&appliesToCalendar(discipline(s.disciplineId))?s.disciplineId:null)||defaults.disciplineId|| (appliesToCalendar(discipline(selectedDisciplineId))?selectedDisciplineId:null)||available[0].id;$('slotDay').value=s?.day||defaults.day||1;$('slotStart').value=s?.start||defaults.start||'09:00';$('slotDuration').value=s?.duration||1;$('slotError').textContent='';$('deleteSlotBtn').hidden=!s;$('slotDialog').showModal()}
  function closeSlot(){$('slotDialog').close();editingSlotId=null}
  $('addDisciplineBtn').addEventListener('click',()=>{openDiscipline();disciplineEditorElement.scrollIntoView({behavior:'smooth',block:'nearest'});$('disciplineName').focus({preventScroll:true})});
  $('disciplineYearFilter').addEventListener('change',e=>{disciplineYearFilter=e.target.value;selectedDisciplineId=null;disciplineEditorElement.hidden=true;render()});
  $('disciplineSemesterFilter').addEventListener('change',e=>{disciplineSemesterFilter=e.target.value;render()});
  $('disciplineTypeFilter').addEventListener('change',e=>{disciplineTypeFilter=e.target.value;render()});
  $('degreeName').addEventListener('change',e=>{state.degreeName=e.target.value.trim();const active=activeDegree();if(active)active.name=state.degreeName||'Untitled degree';persistState();});
  $('disciplineList').addEventListener('click',e=>{const b=e.target.closest('[data-discipline]');if(!b)return;const id=b.dataset.discipline;if(selectedDisciplineId===id&&!disciplineEditorElement.hidden){selectedDisciplineId=null;disciplineEditorElement.hidden=true;render()}else openDiscipline(id)});
  function refreshDisciplineSummaries(d){
    $('ectsTotal').textContent=fmtEcts(state.disciplines.reduce((sum,item)=>sum+item.credits,0));
    renderDegreeOverview();
    const card=Array.from($('disciplineList').querySelectorAll('[data-discipline]')).find(el=>el.dataset.discipline===d.id);
    if(card){
      card.querySelector('.discipline-name').textContent=d.name;
      const done=state.slots.filter(s=>s.disciplineId===d.id).reduce((sum,s)=>sum+s.duration,0);
      card.querySelector('.discipline-hours').textContent=hours(done)+' / '+hours(d.weeklyHours)+' scheduled';
      card.querySelector('.swatch').className='swatch tone-'+d.color;
    }
    const stats=TimetableDomain.semesterStats(state.disciplines,state.slots,{year:calendarYear==='all'?null:Number(calendarYear),semester:calendarSemester});
    $('scheduledTotal').textContent=hours(stats.scheduled);$('targetTotal').textContent=hours(stats.target);$('remainingTotal').textContent=hours(stats.remaining);
    renderTimetable();
  }
  function autosaveDiscipline(){
    const name=$('disciplineName').value.trim(),weeklyHours=number($('disciplineHours').value),yearValue=$('disciplineYear').value.trim(),year=yearValue?Number(yearValue):null;
    if(!name){$('disciplineSaveStatus').textContent='Enter a name to save this discipline.';return}
    if(weeklyHours<0||weeklyHours>60){$('disciplineSaveStatus').textContent='Weekly hours must be between 0 and 60.';return}
    if(year!==null&&(!Number.isInteger(year)||year<1)){$('disciplineSaveStatus').textContent='Year must be a whole number greater than zero.';return}
    const values={name,weeklyHours,year,semester:$('disciplineSemester').value,classType:$('disciplineType').value,credits:Math.max(0,number($('disciplineCredits').value)),color:$('disciplineColor').value};
    let d=discipline(selectedDisciplineId),isNew=!d;
    if(d)Object.assign(d,values);
    else{d={id:uid('disc'),...values};state.disciplines.push(d);selectedDisciplineId=d.id;$('deleteDisciplineBtn').hidden=false;$('editorTitle').textContent='Edit discipline'}
    // Only the first keystroke that creates a new record needs a full list render.
    // Subsequent keystrokes update dependent summaries in place, leaving the input DOM untouched.
    if(isNew)render();
    else refreshDisciplineSummaries(d);
    $('disciplineSaveStatus').textContent=persistState()?'Saved automatically':'Not saved. Your edits are still in memory; export a backup before closing.';
  }
  $('disciplineForm').addEventListener('input',autosaveDiscipline);
  $('disciplineForm').addEventListener('change',autosaveDiscipline);
  $('disciplineForm').addEventListener('submit',e=>{e.preventDefault();autosaveDiscipline()});
  $('deleteDisciplineBtn').addEventListener('click',()=>{const d=discipline(selectedDisciplineId);if(!d||!confirm('Delete '+d.name+' and all its timetable sessions?'))return;state.disciplines=state.disciplines.filter(x=>x.id!==d.id);state.slots=state.slots.filter(x=>x.disciplineId!==d.id);selectedDisciplineId=null;save();disciplineEditorElement.hidden=true;render()});
  $('addSlotBtn').addEventListener('click',()=>openSlot());
  $('calendarSemester').addEventListener('change',e=>{calendarSemester=e.target.value;saveCalendarView();selectedDisciplineId=null;disciplineEditorElement.hidden=true;render()});
  $('calendarYear').addEventListener('change',e=>{calendarYear=e.target.value;saveCalendarView();selectedDisciplineId=null;disciplineEditorElement.hidden=true;render()});
  $('clearTimetableBtn').addEventListener('click',()=>{if(!state.slots.length)return;if(!confirm('Wipe every timetable session? Your disciplines and their settings will be kept.'))return;state.slots=[];editingSlotId=null;save()});
  $('timetable').addEventListener('click',e=>{const b=e.target.closest('[data-slot]');if(b){openSlot(b.dataset.slot);return}const cell=e.target.closest('[data-day][data-hour]');if(cell){const hour=String(cell.dataset.hour).padStart(2,'0'),minute=String(cell.dataset.minute||0).padStart(2,'0');openSlot(null,{day:Number(cell.dataset.day),start:hour+':'+minute})}});
  $('slotForm').addEventListener('submit',e=>{e.preventDefault();const s={id:editingSlotId||uid('slot'),disciplineId:$('slotDiscipline').value,day:Number($('slotDay').value),start:$('slotStart').value,duration:number($('slotDuration').value)};const validation=TimetableDomain.validateSlot(s);if(!validation.valid){$('slotError').textContent=validation.reason==='outside-display-range'?'Sessions must fit between 07:00 and 23:00.':'Use a valid day, a half-hour start, and a duration between 0.5 and 12 hours.';return}const conflict=state.slots.find(x=>x.id!==s.id&&sessionsConflict(s,x));if(conflict){$('slotError').textContent='This overlaps another session ('+discipline(conflict.disciplineId)?.name+').';return}const i=state.slots.findIndex(x=>x.id===s.id);if(i>=0)state.slots[i]=s;else state.slots.push(s);selectedDisciplineId=s.disciplineId;closeSlot();save()});
  $('deleteSlotBtn').addEventListener('click',()=>{if(!editingSlotId)return;state.slots=state.slots.filter(s=>s.id!==editingSlotId);closeSlot();save()});
  $('closeDialog').addEventListener('click',closeSlot);
  function downloadExport(data,filename){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url)}
  function exportDegree(){downloadExport({app:'discipline-timetable',version:1,exportScope:'degree',exportedAt:new Date().toISOString(),degreeName:state.degreeName,disciplines:state.disciplines,slots:state.slots},'degree-plan.json')}
  function exportAllData(){if(!syncActiveDegree(state)){alert('Could not save the latest degree data. Export was cancelled to avoid an incomplete backup.');return;}downloadExport({app:'discipline-timetable',version:1,exportScope:'all-data',exportedAt:new Date().toISOString(),activeDegreeId:degreeLibrary.activeId,degrees:degreeLibrary.degrees},'all-degree-data.json')}
  function exportCurrentTimetable(){
    const year=calendarYear==='all'?null:Number(calendarYear),semester=calendarSemester;
    const disciplines=state.disciplines.filter(d=>(year===null||d.year===null||d.year===year)&&(semester==='all'||d.semester==='full-year'||d.semester===semester));
    const ids=new Set(disciplines.map(d=>d.id)),slots=state.slots.filter(s=>ids.has(s.disciplineId));
    const label=[year===null?'all-years':'year-'+year,semester==='all'?'full-year':semester].join('-');
    downloadExport({app:'discipline-timetable',version:1,exportScope:'timetable',scopeYear:year,scopeSemester:semester,exportedAt:new Date().toISOString(),degreeName:state.degreeName,disciplines,slots},label+'-timetable.json');
  }
  $('exportTimetableBtn').addEventListener('click',exportCurrentTimetable);
  $('exportDegreeBtn').addEventListener('click',exportDegree);
  $('exportAllDataBtn').addEventListener('click',exportAllData);
  $('manageDegreesBtn').addEventListener('click',openDegreeManager);
  $('closeDegreeDialog').addEventListener('click',()=>{const dialog=$('degreeDialog');if(dialog?.open)dialog.close();});
  $('createDegreeBtn').addEventListener('click',()=>createDegree($('newDegreeName').value));
  $('degreeLibraryList').addEventListener('click',e=>{const open=e.target.closest('[data-open-degree]'),del=e.target.closest('[data-delete-degree]');if(open)switchDegree(open.dataset.openDegree);else if(del)deleteDegree(del.dataset.deleteDegree)});
  $('importBtn').addEventListener('click',()=>$('importFile').click());
  function parseCharacterSchedule(text){
    const lines=text.split(/\r?\n/);
    if(!/^Hollow Blades\s*[—-]\s*Character Schedule Export/i.test(lines[0]||''))throw new Error('This is not a Hollow Blades Character Schedule Export.');
    const character=(lines[1]||'').trim();
    const weekMatch=(lines[2]||'').match(/Week\s+(\d+)/i);
    if(!character||!weekMatch)throw new Error('Could not read the character name or week.');
    const labels=new Map(), slots=[];
    const cells=line=>Array.from({length:7},(_,i)=>(line.slice(7+i*16,23+i*16)||'').trim());
    for(const line of lines){
      const match=line.match(/^\s*(\d{2}):00\s{2}/);
      if(!match)continue;
      const hour=Number(match[1]), values=cells(line);
      values.forEach((label,i)=>{
        if(!label||label==='—'||label==='-' )return;
        if(!labels.has(label))labels.set(label,{id:uid('disc'),name:label,weeklyHours:0,color:COLORS[labels.size%COLORS.length],semester:'full-year',classType:'common',credits:0,year:null});
        const d=labels.get(label), prior=slots.find(s=>s.disciplineId===d.id&&s.day===i+1&&slotEnd(s)===hour*60);
        if(prior)prior.duration+=1;
        else slots.push({id:uid('slot'),disciplineId:d.id,day:i+1,start:String(hour).padStart(2,'0')+':00',duration:1});
        d.weeklyHours+=1;
      });
    }
    if(!slots.length)throw new Error('No scheduled classes were found in this text export.');
    return {version:1,disciplines:Array.from(labels.values()),slots,_sourceLabel:character+' · week '+weekMatch[1],_characterSchedule:true};
  }
  function refreshImportPreview(){
    if(!pendingImport)return;
    const incoming=TimetableStorage.clone(pendingImport);
    if(incoming.characterSchedule&&$('characterSemester').value){const yearValue=$('characterYear').value;incoming.disciplines=incoming.disciplines.map(d=>({...d,year:yearValue&&Number.isInteger(Number(yearValue))&&Number(yearValue)>=1?Number(yearValue):null,semester:$('characterSemester').value}));}
    const mergePreview=TimetableStorage.prepareImport(state,incoming,'merge',uid,(x,y,ds)=>TimetableDomain.sessionsConflict(x,y,ds));
    const replacePreview=TimetableStorage.prepareImport(state,incoming,'replace',uid,(x,y,ds)=>TimetableDomain.sessionsConflict(x,y,ds));
    $('importPreview').textContent='Detected '+(pendingImport.characterSchedule?'character schedule':pendingImport.exportScope==='timetable'?'timetable':'whole-degree')+' export: '+incoming.disciplines.length+' disciplines and '+incoming.slots.length+' sessions. Replace would add '+replacePreview.report.addedSessions+' sessions, remove '+replacePreview.report.removedSessions+' and skip '+replacePreview.report.skippedSessions+' conflicts. Add would add '+mergePreview.report.addedDisciplines+' disciplines and '+mergePreview.report.addedSessions+' sessions, skipping '+mergePreview.report.skippedSessions+' conflicts.'+(pendingImport.characterSchedule?' Choose a year (optional) and semester before applying.':'');
  }
  $('characterSemester').addEventListener('change',refreshImportPreview);$('characterYear').addEventListener('input',refreshImportPreview);
  $('importFile').addEventListener('change',async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{const text=await file.text();let importable;if(/\.txt$/i.test(file.name)||text.startsWith('Hollow Blades'))importable=parseCharacterSchedule(text);else{const parsed=TimetableStorage.assertSupportedVersion(JSON.parse(text));if(!parsed||!Array.isArray(parsed.disciplines)||!Array.isArray(parsed.slots))throw new Error('Import the Hollow Blades Character Schedule Export (.txt), or a timetable JSON backup.');importable=parsed;}pendingImport={...normalize(importable),exportScope:importable.exportScope==='timetable'?'timetable':'degree',scopeYear:Number.isInteger(importable.scopeYear)?importable.scopeYear:null,scopeSemester:['all','semester-1','semester-2'].includes(importable.scopeSemester)?importable.scopeSemester:'all',characterSchedule:!!importable._characterSchedule};if(pendingImport.characterSchedule){$('characterYear').value='';$('characterSemester').value=''}$('characterMapping').hidden=!pendingImport.characterSchedule;refreshImportPreview();$('importDialog').showModal();if(importable._sourceLabel)alert('Converted '+importable._sourceLabel+'. Choose Replace or Add to import it.')}catch(err){alert('Could not import: '+err.message)}});
  function importData(mode){
    if(!pendingImport)return;
    const incoming=TimetableStorage.clone(pendingImport);
    if(incoming.characterSchedule){
      if(!$('characterSemester').value){alert('Choose the semester for this character schedule before importing.');return}
      const yearValue=$('characterYear').value;
      if(yearValue&&(!Number.isInteger(Number(yearValue))||Number(yearValue)<1)){alert('Academic year must be a whole number greater than zero.');return}
      incoming.disciplines=incoming.disciplines.map(d=>({...d,year:yearValue?Number(yearValue):null,semester:$('characterSemester').value}));
    }
    const plan=TimetableStorage.prepareImport(state,incoming,mode,uid,(a,b,ds)=>TimetableDomain.sessionsConflict(a,b,ds));
    if(!persistState(plan.state)){setStorageStatus('Import was not applied because storage failed. Existing data remains unchanged; export the current in-memory plan.',true);return;}
    state=plan.state;pendingImport=null;$('importDialog').close();render();
    const r=plan.report;
    alert('Import complete\nDisciplines added: '+r.addedDisciplines+'\nDisciplines updated: '+r.updatedDisciplines+'\nExisting disciplines matched: '+r.matchedDisciplines+'\nSessions added: '+r.addedSessions+'\nSessions removed: '+r.removedSessions+'\nSessions skipped due to conflicts: '+r.skippedSessions);
  }
  $('replaceImport').addEventListener('click',()=>importData('replace'));$('mergeImport').addEventListener('click',()=>importData('merge'));$('closeImport').addEventListener('click',()=>{$('importDialog').close();pendingImport=null});
  $('themeSelect').addEventListener('change',e=>applyTheme(e.target.value));
  let savedTheme='dark';try{savedTheme=localStorage.getItem(THEME_KEY)||'dark'}catch(e){setStorageStatus('Browser storage is unavailable. Changes can be exported but may not persist.',true)}
  applyTheme(savedTheme);
  render();disciplineEditorElement.hidden=true;
})();