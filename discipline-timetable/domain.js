/* Pure scheduling and degree-calculation rules for the standalone timetable. */
(function(root){
  'use strict';
  function minutes(time){
    if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
    const [h,m]=time.split(':').map(Number); return h*60+m;
  }
  function slotRange(slot){
    const start=minutes(slot.start);
    return {start,end:start+Number(slot.duration||0)*60};
  }
  function rangesOverlap(a,b){
    const ar=slotRange(a),br=slotRange(b);
    return a.day===b.day&&ar.start<br.end&&br.start<ar.end;
  }
  function semestersOverlap(a,b){
    const sa=a?.semester||'full-year',sb=b?.semester||'full-year';
    return sa==='full-year'||sb==='full-year'||sa===sb;
  }
  // An unassigned-year discipline is a shared pool, not a copy in every year.
  // Shared disciplines conflict with other unassigned disciplines; assigned
  // year schedules remain independent from that pool.
  function sameYearScope(a,b){
    if(!a||!b)return false;
    return a.year==null&&b.year==null || a.year!=null&&b.year!=null&&Number(a.year)===Number(b.year);
  }
  function sessionsConflict(a,b,disciplines){
    const byId=new Map(disciplines.map(d=>[String(d.id),d]));
    return sameYearScope(byId.get(String(a.disciplineId)),byId.get(String(b.disciplineId))) &&
      semestersOverlap(byId.get(String(a.disciplineId)),byId.get(String(b.disciplineId))) &&
      rangesOverlap(a,b);
  }
  function appliesToSemester(d,semester){
    return semester==='all'||d.semester==='full-year'||d.semester===semester;
  }
  function semesterStats(disciplines,slots,{year=null,semester='all'}={}){
    const ds=disciplines.filter(d=>(year==null||d.year==null||Number(d.year)===Number(year))&&appliesToSemester(d,semester));
    const ids=new Set(ds.map(d=>String(d.id)));
    const relevant=slots.filter(s=>ids.has(String(s.disciplineId)));
    const target=ds.reduce((n,d)=>n+Math.max(0,Number(d.weeklyHours)||0),0);
    const scheduled=relevant.reduce((n,s)=>n+Math.max(0,Number(s.duration)||0),0);
    return {disciplines:ds,slots:relevant,target,scheduled,remaining:Math.max(0,target-scheduled),overScheduled:Math.max(0,scheduled-target),complete:semester==='all'?null:target>0&&scheduled>=target};
  }
  function ectsTotals(disciplines){
    const semester1=disciplines.filter(d=>d.semester==='semester-1').reduce((n,d)=>n+(Number(d.credits)||0),0);
    const semester2=disciplines.filter(d=>d.semester==='semester-2').reduce((n,d)=>n+(Number(d.credits)||0),0);
    const fullYear=disciplines.filter(d=>d.semester==='full-year').reduce((n,d)=>n+(Number(d.credits)||0),0);
    return {semester1,semester2,fullYear,total:semester1+semester2+fullYear};
  }
  function yearOverview(disciplines,slots){
    const years=[...new Set(disciplines.map(d=>d.year).filter(y=>Number.isInteger(y)&&y>=1))].sort((a,b)=>a-b);
    const rows=years.map(year=>{
      const ds=disciplines.filter(d=>d.year===year);
      const s1=semesterStats(ds,slots,{year,semester:'semester-1'});
      const s2=semesterStats(ds,slots,{year,semester:'semester-2'});
      const ects=ectsTotals(ds);
      return {year,disciplines:ds.length,ects:{...ects,semester1Total:ects.semester1+ects.fullYear,semester2Total:ects.semester2+ects.fullYear},semester1:{target:s1.target,scheduled:s1.scheduled,remaining:s1.remaining,complete:s1.complete},semester2:{target:s2.target,scheduled:s2.scheduled,remaining:s2.remaining,complete:s2.complete}};
    });
    const unassigned=disciplines.filter(d=>d.year==null);
    const unassignedEcts=ectsTotals(unassigned);\n    return {years:rows,unassigned:{disciplines:unassigned.length,ects:{...unassignedEcts,semester1Total:unassignedEcts.semester1+unassignedEcts.fullYear,semester2Total:unassignedEcts.semester2+unassignedEcts.fullYear}}};
  }
  function validateSlot(slot,{minTime='07:00',maxTime='23:00',step=30,maxDuration=12}={}){
    const start=minutes(slot.start),end=start+Number(slot.duration)*60;
    if(!Number.isFinite(start)||!Number.isFinite(end))return {valid:false,reason:'invalid-time'};
    if(!Number.isInteger(Number(slot.day))||slot.day<1||slot.day>7)return {valid:false,reason:'invalid-day'};
    if(start<minutes(minTime)||end>minutes(maxTime))return {valid:false,reason:'outside-display-range'};
    if((start-minutes(minTime))%step!==0)return {valid:false,reason:'invalid-start-step'};
    if(!(Number(slot.duration)>=.5&&Number(slot.duration)<=maxDuration))return {valid:false,reason:'invalid-duration'};
    return {valid:true,reason:null};
  }
  const api={minutes,slotRange,rangesOverlap,semestersOverlap,sameYearScope,sessionsConflict,appliesToSemester,semesterStats,ectsTotals,yearOverview,validateSlot};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.TimetableDomain=api;
})(typeof globalThis!=='undefined'?globalThis:this);
