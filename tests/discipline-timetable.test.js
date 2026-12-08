import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const require=createRequire(import.meta.url);
const D=require('../discipline-timetable/domain.js');

const disciplines=[
  {id:'a',name:'A',year:1,semester:'semester-1',weeklyHours:4,credits:6},
  {id:'b',name:'B',year:1,semester:'semester-2',weeklyHours:3,credits:6},
  {id:'c',name:'C',year:1,semester:'full-year',weeklyHours:2,credits:12},
  {id:'d',name:'D',year:2,semester:'semester-1',weeklyHours:5,credits:6},
  {id:'u',name:'Shared',year:null,semester:'semester-1',weeklyHours:1,credits:3}
];
const slots=[
  {id:'a1',disciplineId:'a',day:1,start:'09:00',duration:2},
  {id:'b1',disciplineId:'b',day:1,start:'09:00',duration:3},
  {id:'c1',disciplineId:'c',day:2,start:'10:00',duration:2},
  {id:'d1',disciplineId:'d',day:1,start:'09:00',duration:5},
  {id:'u1',disciplineId:'u',day:3,start:'11:00',duration:1}
];

test('calculates weekly targets and completion independently for each year and semester',()=>{
  const s1=D.semesterStats(disciplines,slots,{year:1,semester:'semester-1'});
  const s2=D.semesterStats(disciplines,slots,{year:1,semester:'semester-2'});
  assert.equal(s1.target,7); // semester 1 plus full-year and shared unassigned discipline
  assert.equal(s1.scheduled,5); // 2h S1 + 2h full-year + 1h shared
  assert.equal(s1.remaining,2);
  assert.equal(s1.complete,false);
  assert.equal(s2.target,5); // semester 2 plus full-year
  assert.equal(s2.scheduled,5); // 3h S2 + 2h full-year
  assert.equal(s2.complete,true);
});

test('includes full-year disciplines in both semester progress views without doubling degree ECTS',()=>{
  const s1=D.semesterStats(disciplines,slots,{year:1,semester:'semester-1'});
  const s2=D.semesterStats(disciplines,slots,{year:1,semester:'semester-2'});
  assert.ok(s1.disciplines.some(d=>d.id==='c'));
  assert.ok(s2.disciplines.some(d=>d.id==='c'));
  assert.deepEqual(D.ectsTotals(disciplines.filter(d=>d.year===1)),{semester1:6,semester2:6,fullYear:12,total:24});
  const year=D.yearOverview(disciplines,slots).years.find(row=>row.year===1);
  assert.equal(year.ects.semester1Total,18); // S1 disciplines plus full-year disciplines
  assert.equal(year.ects.semester2Total,18); // S2 disciplines plus full-year disciplines
  assert.equal(year.ects.total,24); // full-year credits counted once in the degree total
});

test('shows unassigned-year disciplines and credits in a clearly labelled overview group',()=>{
  const overview=D.yearOverview(disciplines,slots);
  assert.equal(overview.unassigned.disciplines,1);
  assert.equal(overview.unassigned.ects.total,3);
  assert.equal(overview.unassigned.ects.semester1Total,3);
  assert.equal(overview.unassigned.ects.semester2Total,0);
  assert.deepEqual(overview.years.map(x=>x.year),[1,2]);
});

test('does not report all-semester aggregate hours as a completion result',()=>{
  const all=D.semesterStats(disciplines,slots,{year:1,semester:'all'});
  assert.equal(all.complete,null);
});

test('detects overlaps between sessions in the same year and same semester',()=>{
  const a={disciplineId:'a',day:1,start:'09:00',duration:2};
  const another={disciplineId:'a',day:1,start:'10:00',duration:1};
  assert.equal(D.sessionsConflict(a,another,disciplines),true);
});

test('detects a full-year session overlapping either semester in the same year',()=>{
  const full={disciplineId:'c',day:1,start:'09:00',duration:2};
  const s1={disciplineId:'a',day:1,start:'10:00',duration:1};
  const s2={disciplineId:'b',day:1,start:'10:00',duration:1};
  assert.equal(D.sessionsConflict(full,s1,disciplines),true);
  assert.equal(D.sessionsConflict(full,s2,disciplines),true);
});

test('allows Semester 1 and Semester 2 sessions to share a time without treating them as simultaneous',()=>{
  const s1={disciplineId:'a',day:1,start:'09:00',duration:2};
  const s2={disciplineId:'b',day:1,start:'09:00',duration:2};
  assert.equal(D.sessionsConflict(s1,s2,disciplines),false);
});

test('applies a consistent conflict rule to unassigned-year disciplines',()=>{
  const shared={disciplineId:'u',day:1,start:'09:00',duration:1};
  const otherShared={...shared,id:'u2'};
  const assigned={disciplineId:'a',day:1,start:'09:00',duration:1};
  assert.equal(D.sessionsConflict(shared,otherShared,disciplines),true);
  assert.equal(D.sessionsConflict(shared,assigned,disciplines),false);
});

test('calculates under-scheduled and over-scheduled hours per discipline and semester',()=>{
  const under=D.semesterStats(disciplines,slots,{year:1,semester:'semester-1'});
  const over=D.semesterStats([{...disciplines[0],weeklyHours:1}],slots,{year:1,semester:'semester-1'});
  assert.equal(under.remaining,2);
  assert.equal(over.overScheduled,1);
});

test('rejects sessions outside the supported timetable range and accepts valid half-hour starts',()=>{
  assert.deepEqual(D.validateSlot({day:1,start:'06:30',duration:1}),{valid:false,reason:'outside-display-range'});
  assert.deepEqual(D.validateSlot({day:1,start:'22:30',duration:1}),{valid:false,reason:'outside-display-range'});
  assert.equal(D.validateSlot({day:1,start:'09:30',duration:1}).valid,true);
});

test.todo('renders every stored session or visibly reports an invalid collision instead of hiding entries');
test.todo('renders valid sessions before 07:00 and after 23:00 without clamping them to false positions');
test.todo('refreshes dependent summaries after discipline autosave without moving focus or collapsing the editor');
test.todo('reports invalid editor input instead of leaving a stale saved status');

test.todo('preserves recoverable in-memory edits and offers an export path after a storage failure');
test.todo('starts with the discipline editor closed on a fresh page load');



test.todo('imports a character schedule without silently assigning an academic year or semester');
test.todo('keeps exported degree data round-trippable across all years and semesters');

const P=require('../discipline-timetable/persistence.js');
test('guarded storage reports unavailable reads and failed writes without throwing',()=>{
  const broken={getItem(){throw new Error('blocked')},setItem(){throw new Error('quota')}};
  const fallback={version:1,degreeName:'',disciplines:[],slots:[]};
  assert.equal(P.read(broken,'key',fallback).error.message,'blocked');
  assert.equal(P.write(broken,'key',fallback).ok,false);
});
test('storage writes are read back before being reported successful',()=>{
  const values=new Map(),storage={setItem(k,v){values.set(k,v)},getItem(k){return values.get(k)||null}};
  assert.equal(P.write(storage,'plan',{version:1}).ok,true);
  const mismatch={setItem(){},getItem(){return 'different'}};
  assert.equal(P.write(mismatch,'plan',{version:1}).ok,false);
});
test('imports keep same-name disciplines with different IDs separate',()=>{
  const current={version:1,degreeName:'',disciplines:[{id:'local',name:'History',year:1,semester:'semester-1'}],slots:[]};
  const incoming={exportScope:'degree',disciplines:[{id:'foreign',name:'History',year:1,semester:'semester-1'}],slots:[]};
  const result=P.prepareImport(current,incoming,'merge',p=>p+'_new',()=>false);
  assert.equal(result.state.disciplines.length,2);assert.equal(result.report.addedDisciplines,1);
});
test('degree replace prepares a complete candidate without mutating current state',()=>{
  const current={version:1,degreeName:'Old',disciplines:[{id:'old',name:'Old'}],slots:[]};
  const incoming={exportScope:'degree',degreeName:'New',disciplines:[{id:'new',name:'New'}],slots:[]};
  const result=P.prepareImport(current,incoming,'replace',p=>p+'_id',()=>false);
  assert.equal(current.degreeName,'Old');assert.equal(result.state.degreeName,'New');assert.deepEqual(result.state.disciplines.map(d=>d.id),['new']);
});
test('timetable replace reports removed sessions and preserves other years',()=>{
  const current={version:1,degreeName:'',disciplines:[{id:'a',name:'A',year:1,semester:'semester-1'},{id:'b',name:'B',year:2,semester:'semester-1'}],slots:[{id:'old-a',disciplineId:'a',day:1,start:'09:00',duration:1},{id:'old-b',disciplineId:'b',day:1,start:'09:00',duration:1}]};
  const incoming={exportScope:'timetable',scopeYear:1,scopeSemester:'semester-1',disciplines:[{id:'a',name:'A',year:1,semester:'semester-1'}],slots:[{id:'new-a',disciplineId:'a',day:1,start:'09:00',duration:1}]};
  const result=P.prepareImport(current,incoming,'replace',p=>p+'_new',()=>false);
  assert.equal(result.report.removedSessions,1);assert.equal(result.state.slots.some(s=>s.id==='old-b'),true);assert.equal(result.report.addedSessions,1);
});
test('import planning reports conflicting sessions instead of silently dropping them',()=>{
  const current={version:1,degreeName:'',disciplines:[{id:'a',name:'A',year:1,semester:'semester-1'}],slots:[{id:'old',disciplineId:'a',day:1,start:'09:00',duration:2}]};
  const incoming={exportScope:'degree',disciplines:[{id:'b',name:'B',year:1,semester:'semester-1'}],slots:[{id:'new',disciplineId:'b',day:1,start:'10:00',duration:1}]};
  const result=P.prepareImport(current,incoming,'merge',p=>p+'_id',(a,b)=>a.day===b.day&&a.start==='10:00'&&b.start==='09:00');
  assert.equal(result.report.skippedSessions,1);assert.equal(result.report.conflicts.length,1);assert.equal(result.report.addedSessions,0);
});

test('degree replacement reports internal schedule conflicts instead of importing overlapping sessions',()=>{
  const current={version:1,degreeName:'Old',disciplines:[],slots:[]};
  const incoming={exportScope:'degree',degreeName:'New',disciplines:[{id:'a',name:'A',year:1,semester:'semester-1'},{id:'b',name:'B',year:1,semester:'semester-1'}],slots:[{id:'one',disciplineId:'a',day:1,start:'09:00',duration:2},{id:'two',disciplineId:'b',day:1,start:'10:00',duration:1}]};
  const result=P.prepareImport(current,incoming,'replace',p=>p+'_id',(a,b)=>a.day===b.day&&a.start==='10:00'&&b.start==='09:00');
  assert.equal(result.report.addedSessions,1);assert.equal(result.report.skippedSessions,1);assert.equal(result.state.slots.length,1);
});

test('rejects unknown timetable data versions instead of silently normalising them',()=>{
  assert.equal(P.assertSupportedVersion({version:1}).version,1);
  assert.throws(()=>P.assertSupportedVersion({version:2}),/Unsupported timetable data version/);assert.throws(()=>P.assertSupportedVersion({version:0}),/Unsupported timetable data version/);
});

test('standalone browser controller and persistence module parse as JavaScript',()=>{
  const app=readFileSync(new URL('../discipline-timetable/app.js',import.meta.url),'utf8');
  const persistence=readFileSync(new URL('../discipline-timetable/persistence.js',import.meta.url),'utf8');
  assert.doesNotThrow(()=>new vm.Script(app));assert.doesNotThrow(()=>new vm.Script(persistence));
});
test('standalone HTML loads domain, persistence and app in dependency order',()=>{
  const html=readFileSync(new URL('../discipline-timetable/index.html',import.meta.url),'utf8');
  const domain=html.indexOf('src="domain.js"'),persistence=html.indexOf('src="persistence.js"'),app=html.indexOf('src="app.js"');
  assert.ok(domain>=0&&persistence>domain&&app>persistence);
  assert.match(html,/id="storageStatus"/);assert.match(html,/id="importPreview"/);assert.match(html,/id="characterSemester" required/);
});


test('remembers the selected calendar year and semester across reloads',()=>{
 const source=readFileSync(new URL('../discipline-timetable/app.js',import.meta.url),'utf8');
 assert.match(source,/const VIEW_KEY = 'discipline-timetable-view-v1'/);
 assert.match(source,/calendarView = loadCalendarView\(\)/);
 assert.match(source,/localStorage\.setItem\(VIEW_KEY,JSON\.stringify\(\{year:calendarYear,semester:calendarSemester\}\)\)/);
 assert.match(source,/calendarSemester=e\.target\.value;saveCalendarView\(\)/);
 assert.match(source,/calendarYear=e\.target\.value;saveCalendarView\(\)/);
});

test('initialises EMPTY_STATE before the first loadState call',()=>{
 const source=readFileSync(new URL('../discipline-timetable/app.js',import.meta.url),'utf8');
 const declaration=source.indexOf('const EMPTY_STATE=');
 const stateInitialisation=source.indexOf('let state = loadState()');
 assert.ok(declaration>=0,'EMPTY_STATE declaration exists');
 assert.ok(stateInitialisation>=0,'initial state is loaded');
 assert.ok(declaration<stateInitialisation,'EMPTY_STATE must be initialised before loadState is invoked');
});
test('discipline autosave does not rebuild the editor for existing records',()=>{
 const source=readFileSync(new URL('../discipline-timetable/app.js',import.meta.url),'utf8');
 const start=source.indexOf('  function autosaveDiscipline(){');
 const end=source.indexOf("\n  $('disciplineForm').addEventListener",start);
 const body=source.slice(start,end);
 assert.ok(start>=0&&end>start,'autosave function can be isolated');
 assert.match(body,/if\(isNew\)render\(\)/);
 assert.match(body,/else refreshDisciplineSummaries\(d\)/);
 assert.doesNotMatch(body,/\n\s*render\(\);\s*\n\s*\$\('disciplineSaveStatus'\)/);
});
test('provides a degree library, separate degree creation and all-data export',()=>{
 const app=readFileSync(new URL('../discipline-timetable/app.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../discipline-timetable/index.html',import.meta.url),'utf8');
 assert.match(app,/const LIBRARY_KEY = 'discipline-timetable-library-v1'/);
 assert.match(app,/function loadDegreeLibrary\(current\)/);
 assert.match(app,/function createDegree\(name\)/);
 assert.match(app,/function switchDegree\(id\)/);
 assert.match(app,/function exportAllData\(\)/);
 assert.match(app,/exportScope:'all-data'/);
 assert.match(html,/id="manageDegreesBtn"/);
 assert.match(html,/id="degreeLibraryList"/);
 assert.match(html,/id="newDegreeName"/);
 assert.match(html,/id="exportAllDataBtn"/);
 assert.match(html,/id="exportDegreeBtn"/);
});


test('degree manager modal is guarded and supports a non-modal fallback',()=>{
 const app=readFileSync(new URL('../discipline-timetable/app.js',import.meta.url),'utf8');
 assert.match(app,/if\(dialog\.open\)return/);
 assert.match(app,/dialog\.showModal\(\)/);
 assert.match(app,/dialog\.setAttribute\('open',''\)/);
 assert.match(app,/if\(dialog\?\.open\)dialog\.close\(\)/);
});
test('degree manager and export controls use theme tokens and viewport-contained sizing',()=>{
 const css=readFileSync(new URL('../discipline-timetable/style.css',import.meta.url),'utf8');
 assert.match(css,/\.button\.secondary\{\s*background:var\(--control-bg\)/);
 assert.match(css,/\.button\.danger\{\s*background:var\(--danger-bg\)/);
 assert.match(css,/dialog#degreeDialog\{[\s\S]*?width:min\(720px,calc\(100vw - 32px\)\)/);
 assert.match(css,/#degreeDialog \.degree-dialog-content\{width:100%;min-width:0/);
 assert.match(css,/@media\(max-width:600px\)[\s\S]*?dialog#degreeDialog/);
});


test('toolbar action buttons share the theme picker control baseline and height',()=>{
 const css=readFileSync(new URL('../discipline-timetable/style.css',import.meta.url),'utf8');
 assert.match(css,/\.top-actions\{[\s\S]*?align-items:flex-end/);
 assert.match(css,/\.top-actions \.theme-control\{[\s\S]*?display:grid/);
 assert.match(css,/\.top-actions \.theme-control select\{[\s\S]*?min-height:40px/);
 assert.match(css,/\.top-actions>\.button\{[\s\S]*?height:40px[\s\S]*?align-items:center/);
});
