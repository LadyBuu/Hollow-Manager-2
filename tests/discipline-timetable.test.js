import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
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
  assert.equal(s1.target,8); // semester 1, full-year and shared unassigned discipline
  assert.equal(s1.scheduled,5); // 2h S1 + 2h full-year + 1h shared
  assert.equal(s1.remaining,3);
  assert.equal(s1.complete,false);
  assert.equal(s2.target,6); // semester 2, full-year and shared unassigned discipline
  assert.equal(s2.scheduled,6); // 3h S2 + 2h full-year + 1h shared
  assert.equal(s2.complete,true);
});

test('includes full-year disciplines in both semester progress views without doubling degree ECTS',()=>{
  const s1=D.semesterStats(disciplines,slots,{year:1,semester:'semester-1'});
  const s2=D.semesterStats(disciplines,slots,{year:1,semester:'semester-2'});
  assert.ok(s1.disciplines.some(d=>d.id==='c'));
  assert.ok(s2.disciplines.some(d=>d.id==='c'));
  assert.deepEqual(D.ectsTotals(disciplines.filter(d=>d.year===1)),{semester1:6,semester2:6,fullYear:12,total:24});
});

test('shows unassigned-year disciplines and credits in a clearly labelled overview group',()=>{
  const overview=D.yearOverview(disciplines,slots);
  assert.equal(overview.unassigned.disciplines,1);
  assert.equal(overview.unassigned.ects.total,3);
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
  assert.equal(under.remaining,3);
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
test.todo('handles local-storage write failures without claiming that changes were saved');
test.todo('preserves recoverable in-memory edits and offers an export path after a storage failure');
test.todo('starts with the discipline editor closed on a fresh page load');
test.todo('imports matching disciplines by stable identity where available, not name alone');
test.todo('previews or reports imported disciplines and sessions that are added, updated, skipped or removed');
test.todo('replaces only the selected timetable scope and preserves data outside that scope');
test.todo('imports a character schedule without silently assigning an academic year or semester');
test.todo('keeps exported degree data round-trippable across all years and semesters');
