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
  function normalise(history){
    history = history && typeof history === 'object' ? history : {};
    var entries = Array.isArray(history.entries) ? history.entries : [];
    return {version:VERSION,entries:entries.map(normaliseEntry).filter(function(e){
      return hasName(e.from) || hasName(e.to) || e.notes;
    })};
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
      var label=clean(value); if(!label)return;
      entries.push(normaliseEntry({id:'legacy-previous-name-'+(i+1),
        from:{display:label},to:{},reason:'legacy-record',kind:'former-name'},entries.length));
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
