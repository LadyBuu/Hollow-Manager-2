(function(root){
  'use strict';
  function clone(value){return JSON.parse(JSON.stringify(value));}
  function assertSupportedVersion(value){const version=Number(value&&Object.prototype.hasOwnProperty.call(value,'version')?value.version:1);if(!Number.isInteger(version)||version!==1)throw new Error('Unsupported timetable data version: '+version);return value;}
  function read(storage,key,fallback,normalize){
    try{
      const raw=storage.getItem(key);
      if(raw===null)return {state:clone(fallback),found:false,error:null};
      const parsed=JSON.parse(raw);
      return {state:normalize?normalize(parsed):parsed,found:true,error:null};
    }catch(error){return {state:clone(fallback),found:false,error};}
  }
  function write(storage,key,state){
    try{
      const serialised=JSON.stringify(state);
      storage.setItem(key,serialised);
      if(storage.getItem(key)!==serialised)throw new Error('Storage verification failed after writing.');
      return {ok:true,error:null};
    }catch(error){return {ok:false,error};}
  }
  function prepareImport(current,incoming,mode,makeId,conflicts){
    const next=clone(current), report={addedDisciplines:0,updatedDisciplines:0,matchedDisciplines:0,addedSessions:0,skippedSessions:0,removedSessions:0,conflicts:[]};
    const scope=incoming.exportScope==='timetable'?'timetable':'degree';
    if(mode==='replace'&&scope==='degree'){
      const replacement={version:1,degreeName:incoming.degreeName||'',disciplines:clone(incoming.disciplines),slots:[]};
      for(const source of incoming.slots){
        const conflict=replacement.slots.find(existing=>conflicts(source,existing,replacement.disciplines));
        if(conflict){report.skippedSessions++;report.conflicts.push({incoming:clone(source),existing:conflict,reason:'overlap'});}
        else{replacement.slots.push(clone(source));report.addedSessions++;}
      }
      report.addedDisciplines=replacement.disciplines.length;report.removedSessions=current.slots.length;
      return {state:replacement,report};
    }
    const idMap={};
    for(const source of incoming.disciplines){
      let target=source.id?next.disciplines.find(d=>d.id===source.id):null;
      if(target){
        report.matchedDisciplines++;
        if(mode==='replace'){Object.assign(target,clone(source));report.updatedDisciplines++;}
        idMap[source.id]=target.id;
      }else{
        const added={...clone(source),id:makeId('disc')};
        next.disciplines.push(added);report.addedDisciplines++;
        idMap[source.id]=added.id;
      }
    }
    if(mode==='replace'&&scope==='timetable'){
      const inScope=d=>(incoming.scopeYear===null||incoming.scopeYear===undefined||d.year===null||d.year===incoming.scopeYear)&&
        (incoming.scopeSemester==='all'||!incoming.scopeSemester||d.semester==='full-year'||d.semester===incoming.scopeSemester);
      const ids=new Set(current.disciplines.filter(inScope).map(d=>d.id));
      for(const source of incoming.disciplines){if(idMap[source.id])ids.add(idMap[source.id]);}
      const before=next.slots.length;
      next.slots=next.slots.filter(s=>!ids.has(s.disciplineId));
      report.removedSessions=before-next.slots.length;
    }
    for(const source of incoming.slots){
      const mapped={...clone(source),id:makeId('slot'),disciplineId:idMap[source.disciplineId]||source.disciplineId};
      const conflict=next.slots.find(existing=>conflicts(mapped,existing,next.disciplines));
      if(conflict){
        report.skippedSessions++;
        report.conflicts.push({incoming:mapped,existing:conflict,reason:'overlap'});
      }else{next.slots.push(mapped);report.addedSessions++;}
    }
    if(mode==='replace'&&incoming.degreeName)next.degreeName=incoming.degreeName;
    return {state:next,report};
  }
  const api={read,write,prepareImport,clone,assertSupportedVersion};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.TimetableStorage=api;
})(typeof globalThis!=='undefined'?globalThis:this);
