/* Full name history model.
 * Existing character name fields remain authoritative for the current name.
 * This module stores dated snapshots of changes; it never mutates character fields.
 */
(function(root){
  'use strict';
  var VERSION = 1;
  function clean(v){ return v == null ? '' : String(v).trim(); }
  function parts(value){
    value = value || {};
    return {first:clean(value.first),middle:clean(value.middle),last:clean(value.last),
      display:clean(value.display),nickname:clean(value.nickname),alias:clean(value.alias)};
  }
  function hasName(p){ return Object.keys(p).some(function(k){ return !!p[k]; }); }
  function normaliseEntry(entry, index){
    entry = entry || {};
    var from = parts(entry.from || entry.previousName || {});
    var to = parts(entry.to || entry.name || {});
    var year = entry.year == null || entry.year === '' ? null : Number(entry.year);
    return {id:clean(entry.id) || 'name-history-' + (index + 1),from:from,to:to,
      year:Number.isFinite(year) ? year : null,date:clean(entry.date) || null,
      reason:clean(entry.reason) || 'unspecified',notes:clean(entry.notes),
      kind:clean(entry.kind) || 'name-change'};
  }
  function chronology(entry){
    if(entry.date){
      var iso=String(entry.date).match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);
      if(iso){
        var exact=new Date(0);exact.setUTCHours(0,0,0,0);
        exact.setUTCFullYear(Number(iso[1]),Number(iso[2])-1,Number(iso[3]));
        return exact.getTime();
      }
      var stamp=Date.parse(entry.date);
      if(Number.isFinite(stamp))return stamp;
    }
    if(entry.year!=null&&Number.isFinite(Number(entry.year))){
      var yearStart=new Date(0);yearStart.setUTCHours(0,0,0,0);
      yearStart.setUTCFullYear(Number(entry.year),0,1);
      return yearStart.getTime();
    }
    return null;
  }
  function sortEntries(entries){
    return entries.map(function(entry,index){return {entry:entry,index:index,key:chronology(entry)}})
      .sort(function(a,b){
        if(a.key==null&&b.key==null)return a.index-b.index;
        if(a.key==null)return 1;
        if(b.key==null)return -1;
        return a.key-b.key||a.index-b.index;
      }).map(function(item){return item.entry});
  }
  function normalise(history){
    history = history && typeof history === 'object' ? history : {};
    var entries = Array.isArray(history.entries) ? history.entries : [];
    entries=entries.map(normaliseEntry).filter(function(e){
      return hasName(e.from) || hasName(e.to) || e.notes;
    });
    return {version:VERSION,entries:sortEntries(entries)};
  }
  function current(character){
    character = character || {};
    return parts({first:character.firstName,middle:character.middleName,last:character.lastName,
      display:character.displayName || character.name,nickname:character.nickname,alias:character.alias});
  }
  function migrate(character){
    character = character || {};
    if (character.nameHistory && Array.isArray(character.nameHistory.entries)) return normalise(character.nameHistory);
    var entries = [], surname = character.surnameHistory;
    if (surname && Array.isArray(surname.entries)){
      var prior = clean(surname.birthSurname);
      surname.entries.forEach(function(item,i){
        var next = clean(item && item.surname);
        entries.push(normaliseEntry({id:'legacy-surname-'+(i+1),
          from:{last:clean(item && item.previousSurname)||prior},to:{last:next},
          year:item && item.year,reason:item && item.reason || 'surname-change',
          notes:item && item.notes,kind:'surname-change'},i));
        prior = next;
      });
    }
    var previous = Array.isArray(character.previousNames) ? character.previousNames : [];
    previous.forEach(function(value,i){
      var item=value&&typeof value==='object'?value:{name:value};
      var label=clean(item.name||item.display||item.fullName||item.surname);
      if(!label)return;
      entries.push(normaliseEntry({id:item.id||'legacy-previous-name-'+(i+1),
        from:{display:label},to:{},year:item.year,date:item.date,
        reason:item.reason||'legacy-record',notes:item.notes,
        kind:item.kind||'former-name'},entries.length));
    });
    return {version:VERSION,entries:entries};
  }
  function append(history,entry){var next=normalise(history);next.entries.push(normaliseEntry(entry,next.entries.length));return next;}
  function update(history,id,patch){
    var next=normalise(history);
    next.entries=next.entries.map(function(entry){
      if(entry.id!==id)return entry;
      var merged=Object.assign({},entry,patch||{});
      if(patch&&patch.from)merged.from=Object.assign({},entry.from,patch.from);
      if(patch&&patch.to)merged.to=Object.assign({},entry.to,patch.to);
      return normaliseEntry(merged,0);
    });return next;
  }
  function remove(history,id){var next=normalise(history);next.entries=next.entries.filter(function(e){return e.id!==id;});return next;}
  root.CharacterNameHistory={version:VERSION,parts:parts,current:current,normalise:normalise,
    migrate:migrate,append:append,update:update,remove:remove};
})(typeof window!=='undefined'?window:globalThis);
