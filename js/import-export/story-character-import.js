/**
 * Story Organiser character/family import adapter.
 *
 * This is deliberately separate from ImportPipeline: a Story payload is a
 * partial character/family transfer, never a Hollow application backup.
 * Imports are additive/merge-only and do not touch Hollow's other domains.
 */
(function(root) {
    'use strict';

    if (root.__storyCharacterImportLoaded) { return; }
    root.__storyCharacterImportLoaded = true;

    var CHARACTER_FIELDS = [
        'firstName', 'middleName', 'lastName', 'nickname', 'alias',
        'previousNames', 'nameHistory', 'displayParts', 'nameFormat',
        'birthYear', 'gender', 'attraction', 'deathYear', 'deathAge',
        'deathCause', 'eyes', 'hair', 'skin', 'height', 'weight', 'build',
        'appearanceNotes', 'personality', 'specialty', 'careerStatus',
        'stats', 'magic', 'hp', 'mp', 'weapons', 'specialMoves',
        'combatNotes', 'notes', 'isMagical'
    ];

    var _modal = null;
    var _content = null;
    var _plan = null;
    var _busy = false;

    function clone(value) {
        return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    }

    function clean(value) {
        return value === undefined || value === null ? '' : String(value).trim();
    }

    function nameOf(character) {
        var CQ = root.CharacterQueries;
        if (CQ && typeof CQ.getDisplayName === 'function') {
            try { return clean(CQ.getDisplayName(character)); } catch (e) {}
        }
        return [character && character.firstName, character && character.middleName,
            character && character.lastName].filter(Boolean).join(' ').trim();
    }

    function normalName(value) {
        return clean(value).toLocaleLowerCase().replace(/\s+/g, ' ');
    }

    function sourceKey(character) {
        return clean(character && character.id);
    }

    function isStoryPayload(payload) {
        return !!(payload && payload.format === 'hollow-blades' &&
            payload.application && payload.application.name === 'Story Organiser' &&
            payload.data && Array.isArray(payload.data.characters) &&
            Array.isArray(payload.data.parentChildEdges));
    }

    function prepare(payload, existingCharacters) {
        if (!isStoryPayload(payload)) {
            return { valid: false, error: 'This is not a supported Story Organiser character/family export.' };
        }

        var existing = Array.isArray(existingCharacters) ? existingCharacters : [];
        var byHollowId = Object.create(null);
        var byStoryId = Object.create(null);
        var byName = Object.create(null);
        var incomingNames = Object.create(null);
        var incomingIds = Object.create(null);
        var rows = [];

        function addIndex(index, key, character) {
            if (!key) { return; }
            var list = index[key] || (index[key] = []);
            if (list.indexOf(character) === -1) { list.push(character); }
        }

        existing.forEach(function(character) {
            if (!character) { return; }
            var hollowId = clean(character.id);
            var externalHollow = clean(character.externalIds && character.externalIds.hollow);
            addIndex(byHollowId, hollowId, character);
            addIndex(byHollowId, externalHollow, character);
            var storyId = clean(character.externalIds && character.externalIds.story);
            addIndex(byStoryId, storyId, character);
            var name = normalName(nameOf(character));
            addIndex(byName, name, character);
        });

        payload.data.characters.forEach(function(character) {
            if (!character || typeof character !== 'object') { return; }
            var key = sourceKey(character);
            var name = normalName(nameOf(character) || character.name);
            if (key) { incomingIds[key] = (incomingIds[key] || 0) + 1; }
            if (name) { incomingNames[name] = (incomingNames[name] || 0) + 1; }
        });

        payload.data.characters.forEach(function(character) {
            if (!character || typeof character !== 'object') { return; }
            var key = sourceKey(character);
            var name = normalName(nameOf(character) || character.name);
            var hollowId = clean(character.externalIds && character.externalIds.hollow);
            var storyMatches = key ? (byStoryId[key] || []) : [];
            var hollowMatches = hollowId ? (byHollowId[hollowId] || []) : [];
            var nameMatches = name ? (byName[name] || []) : [];
            var match = null;
            var ambiguous = false;
            var status = 'new';

            if (key && incomingIds[key] > 1) {
                status = 'duplicate';
            } else if (hollowMatches.length === 1) {
                match = hollowMatches[0]; status = 'matched-hollow-id';
            } else if (hollowMatches.length > 1) {
                ambiguous = true; status = 'ambiguous';
            } else if (storyMatches.length === 1) {
                match = storyMatches[0]; status = 'matched-story-id';
            } else if (storyMatches.length > 1) {
                ambiguous = true; status = 'ambiguous';
            } else if (name && (incomingNames[name] > 1 || nameMatches.length > 1)) {
                ambiguous = true; status = 'ambiguous';
            } else if (nameMatches.length === 1) {
                match = nameMatches[0]; status = 'matched-name';
            }

            rows.push({
                source: character,
                sourceId: key,
                name: nameOf(character) || clean(character.name) || 'Unnamed character',
                existing: match,
                status: status,
                ambiguous: ambiguous,
                selected: status === 'new'
            });
        });

        return {
            valid: true,
            payload: payload,
            rows: rows,
            edgeCount: payload.data.parentChildEdges.length,
            selectedEdges: true
        };
    }

    function mergeNameHistory(existing, incoming) {
        var NH = root.CharacterNameHistory;
        if (!NH) { return incoming && incoming.nameHistory ? clone(incoming.nameHistory) : undefined; }
        var current = existing
            ? NH.normalise(existing.nameHistory || NH.migrate(existing))
            : { version: NH.version, entries: [] };
        var incomingHistory = NH.normalise(incoming.nameHistory || NH.migrate(incoming));
        var seen = Object.create(null);
        current.entries.forEach(function(entry) { seen[clean(entry.id)] = true; });
        incomingHistory.entries.forEach(function(entry) {
            var next = clone(entry);
            var id = clean(next.id);
            if (seen[id]) { next.id = 'story:' + id; }
            if (!seen[clean(next.id)]) {
                current.entries.push(next);
                seen[clean(next.id)] = true;
            }
        });
        return NH.normalise(current);
    }

    function toCharacterDTO(source, existing) {
        var dto = {};
        CHARACTER_FIELDS.forEach(function(key) {
            if (Object.prototype.hasOwnProperty.call(source, key)) {
                dto[key] = clone(source[key]);
            }
        });

        if (!dto.firstName && !dto.lastName && source.name) {
            var parts = clean(source.name).split(/\s+/);
            dto.firstName = parts.shift() || '';
            dto.lastName = parts.join(' ');
        }
        if (existing) {
            if (!Object.prototype.hasOwnProperty.call(source, 'firstName') &&
                !Object.prototype.hasOwnProperty.call(source, 'name')) {
                dto.firstName = existing.firstName || '';
            }
            if (!Object.prototype.hasOwnProperty.call(source, 'lastName') &&
                !Object.prototype.hasOwnProperty.call(source, 'name')) {
                dto.lastName = existing.lastName || '';
            }
        }
        if (source.id !== undefined && source.id !== null) {
            dto.externalIds = Object.assign({}, clone(source.externalIds || {}), {
                story: clean(source.id)
            });
        } else if (source.externalIds) {
            dto.externalIds = clone(source.externalIds);
        }

        var history = mergeNameHistory(existing, source);
        if (history) { dto.nameHistory = history; }
        if (existing) { dto._editId = existing.id; }
        return dto;
    }

    function escapeHtml(value) {
        var DU = root.DomUtils;
        if (DU && typeof DU.escapeHtml === 'function') { return DU.escapeHtml(value); }
        return clean(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function notify(message, type) {
        var NS = root.NotificationSystem;
        if (NS && typeof NS.notify === 'function') { NS.notify(message, type || 'info'); }
        else if (root.console && console.warn) { console.warn('[StoryCharacterImport]', message); }
    }

    function render() {
        if (!_content || !_plan) { return; }
        var counts = { added: 0, matched: 0, ambiguous: 0, duplicate: 0 };
        _plan.rows.forEach(function(row) {
            if (row.status === 'new') { counts.added++; }
            else if (row.existing) { counts.matched++; }
            else if (row.status === 'ambiguous') { counts.ambiguous++; }
            else if (row.status === 'duplicate') { counts.duplicate++; }
        });

        var html = '<div class="modal-header"><h3>Import from Story Organiser</h3>' +
            '<button type="button" class="close-modal" data-story-action="close" aria-label="Close">&times;</button></div>' +
            '<div class="modal-body"><p>Only character profiles and family links will be imported. ' +
            'Existing Hollow academy, teams, classes, missions, tournaments and other data will remain untouched.</p>' +
            '<p><strong>' + counts.added + '</strong> new · <strong>' + counts.matched +
            '</strong> possible matches · <strong>' + counts.ambiguous +
            '</strong> ambiguous · <strong>' + counts.duplicate + ' duplicate source IDs</strong></p>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;">' +
            '<button type="button" class="secondary small" data-story-action="new">Select new</button>' +
            '<button type="button" class="secondary small" data-story-action="all">Select all safe</button>' +
            '<button type="button" class="secondary small" data-story-action="none">Select none</button></div>' +
            '<div style="max-height:42vh;overflow:auto;border:1px solid var(--border-soft);border-radius:6px;">';

        _plan.rows.forEach(function(row, index) {
            var detail = row.status === 'new' ? 'New character' :
                row.status === 'matched-hollow-id' ? 'Matched by Hollow ID' :
                row.status === 'matched-story-id' ? 'Matched by saved Story ID' :
                row.status === 'matched-name' ? 'Matched by unique exact name' :
                row.status === 'ambiguous' ? 'Ambiguous match. Not selected automatically.' :
                row.status === 'duplicate' ? 'Duplicate source ID. Skipped.' : 'Invalid record.';
            html += '<label style="display:flex;gap:9px;align-items:flex-start;padding:8px;border-bottom:1px solid var(--border-soft);">' +
                '<input type="checkbox" data-story-row="' + index + '"' +
                (row.selected ? ' checked' : '') +
                (row.status === 'duplicate' ? ' disabled' : '') +
                ' style="margin-top:3px;">' +
                '<span style="min-width:0;"><strong>' + escapeHtml(row.name) + '</strong>' +
                '<small style="display:block;color:var(--text-dim);">' + escapeHtml(detail) +
                (row.existing ? ' · Hollow: ' + escapeHtml(nameOf(row.existing)) : '') +
                '</small></span></label>';
        });

        html += '</div><label style="display:flex;gap:8px;align-items:center;margin-top:12px;">' +
            '<input type="checkbox" data-story-edges' + (_plan.selectedEdges ? ' checked' : '') +
            '> Import family links between selected characters (' + _plan.edgeCount + ' in file)</label>' +
            '<p class="field-hint">Missing fields never clear existing values. Missing family links never delete existing relationships. ' +
            'Ambiguous matches must be resolved by renaming or importing them separately.</p>' +
            '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">' +
            '<button type="button" class="secondary" data-story-action="close">Cancel</button>' +
            '<button type="button" class="primary" data-story-action="import"' +
            (_busy ? ' disabled' : '') + '>Import selected</button></div></div>';
        _content.innerHTML = html;
    }

    function close() {
        var modal = _modal;
        _modal = null; _content = null; _plan = null; _busy = false;
        if (modal && root.Modal && typeof root.Modal.closeModal === 'function') {
            root.Modal.closeModal(modal);
        }
    }

    function refresh() {
        var list = root.CharacterList;
        if (list && typeof list.refresh === 'function') {
            try { list.refresh(); } catch (e) {}
        }
        if (typeof root.renderAllFeatures === 'function') {
            try { root.renderAllFeatures(); } catch (e) {}
        }
    }

    function importSelected(plan, includeEdges) {
        var CRUD = root.CharacterCRUD;
        if (!CRUD || typeof CRUD.save !== 'function') {
            return Promise.reject(new Error('Character saving is unavailable.'));
        }
        var idMap = Object.create(null);
        var counts = { added: 0, updated: 0, edgesAdded: 0, edgesUpdated: 0, edgesSkipped: 0, failed: 0 };
        var selectedRows = plan.rows.filter(function(row) {
            return row.selected && row.status !== 'duplicate';
        });
        var chain = Promise.resolve();

        selectedRows.forEach(function(row) {
            chain = chain.then(function() {
                var dto = toCharacterDTO(row.source, row.existing);
                return CRUD.save(dto).then(function(result) {
                    if (!result || !result.success) {
                        counts.failed++;
                        return;
                    }
                    var localId = result.data && result.data.id
                        ? result.data.id
                        : (row.existing && row.existing.id);
                    if (!localId) { counts.failed++; return; }
                    if (row.existing) { counts.updated++; } else { counts.added++; }
                    if (row.sourceId) { idMap[row.sourceId] = localId; }
                    var hollowId = clean(row.source.externalIds && row.source.externalIds.hollow);
                    if (hollowId) { idMap[hollowId] = localId; }
                }).catch(function(error) {
                    counts.failed++;
                    console.error('[StoryCharacterImport] Character import failed:', error);
                });
            });
        });

        return chain.then(function() {
            if (!includeEdges) { return; }
            var edges = plan.payload.data.parentChildEdges || [];
            var resolved = [];
            edges.forEach(function(edge) {
                var parentId = idMap[clean(edge && edge.parentId)];
                var childId = idMap[clean(edge && edge.childId)];
                if (!parentId || !childId || parentId === childId) {
                    counts.edgesSkipped++;
                    return;
                }
                resolved.push({ source: edge, parentId: parentId, childId: childId });
            });
            if (!resolved.length) { return; }

            var Family = root.FamilyRelationships;
            var Pipeline = root.MutationPipeline;
            if (!Family || !Pipeline || typeof Pipeline.performMutation !== 'function') {
                counts.edgesSkipped += resolved.length;
                return;
            }

            return Pipeline.performMutation({
                validate: function(data) {
                    if (!Array.isArray(data.characters) || !Array.isArray(data.parentChildEdges)) {
                        return { valid: false, message: 'Hollow character/family data is unavailable.' };
                    }
                    var ids = Object.create(null);
                    data.characters.forEach(function(character) { if (character) { ids[String(character.id)] = true; } });
                    var invalid = resolved.some(function(item) {
                        return !ids[String(item.parentId)] || !ids[String(item.childId)];
                    });
                    return { valid: !invalid, message: 'One or more imported family links reference missing characters.' };
                },
                mutate: function(data) {
                    resolved.forEach(function(item) {
                        var source = item.source || {};
                        var sourceEdgeId = clean(source.id);
                        var existing = data.parentChildEdges.find(function(edge) {
                            return edge && (
                                (sourceEdgeId && edge.externalIds &&
                                    clean(edge.externalIds.story) === sourceEdgeId) ||
                                (String(edge.parentId) === String(item.parentId) &&
                                    String(edge.childId) === String(item.childId))
                            );
                        });
                        var payload = {};
                        Object.keys(source).forEach(function(key) {
                            if (key !== 'id' && key !== 'pid' && key !== 'parentId' &&
                                key !== 'childId' && key !== 'externalIds') {
                                payload[key] = clone(source[key]);
                            }
                        });
                        payload.id = existing ? existing.id : undefined;
                        payload.parentId = item.parentId;
                        payload.childId = item.childId;
                        payload.source = 'story';
                        payload.externalIds = Object.assign({}, clone(existing && existing.externalIds || {}),
                            clone(source.externalIds || {}));
                        if (sourceEdgeId) { payload.externalIds.story = sourceEdgeId; }
                        var result = Family.upsertEdge(data, payload);
                        if (!result || !result.success) {
                            throw new Error(result && result.error || 'Could not import a family link.');
                        }
                        if (result.added) { counts.edgesAdded++; }
                        else if (result.updated) { counts.edgesUpdated++; }
                    });
                    return counts;
                },
                logMessage: 'Imported Story Organiser character family links',
                successMessage: false,
                failureMessage: 'Could not import Story Organiser family links.'
            }).then(function(result) {
                if (!result || !result.success) {
                    counts.edgesSkipped += resolved.length;
                }
            });
        }).then(function() {
            return counts;
        });
    }

    function run(includeEdges) {
        if (_busy || !_plan) { return; }
        _busy = true;
        render();
        importSelected(_plan, includeEdges).then(function(counts) {
            close();
            refresh();
            notify('Story import: ' + counts.added + ' added, ' + counts.updated +
                ' updated, ' + counts.failed + ' failed; family links: ' +
                counts.edgesAdded + ' added, ' + counts.edgesUpdated +
                ' updated, ' + counts.edgesSkipped + ' skipped.', counts.failed ? 'warning' : 'success');
        }).catch(function(error) {
            _busy = false;
            render();
            notify('Story import failed: ' + (error && error.message || error), 'error');
        });
    }

    function bind() {
        if (!_content || _content.__storyImportBound) { return; }
        _content.__storyImportBound = true;
        _content.addEventListener('change', function(event) {
            var target = event.target;
            if (!target) { return; }
            if (target.hasAttribute('data-story-row')) {
                var index = Number(target.getAttribute('data-story-row'));
                if (_plan.rows[index]) { _plan.rows[index].selected = target.checked; }
            } else if (target.hasAttribute('data-story-edges')) {
                _plan.selectedEdges = target.checked;
            }
        });
        _content.addEventListener('click', function(event) {
            var target = event.target;
            if (!target || typeof target.closest !== 'function') { return; }
            var action = target.closest('[data-story-action]');
            if (!action) { return; }
            var type = action.getAttribute('data-story-action');
            if (type === 'close') { close(); return; }
            if (type === 'import') { run(_plan.selectedEdges); return; }
            if (_busy) { return; }
            if (type === 'new') {
                _plan.rows.forEach(function(row) { row.selected = row.status === 'new'; });
            } else if (type === 'all') {
                _plan.rows.forEach(function(row) { row.selected = row.status !== 'duplicate' && row.status !== 'ambiguous'; });
            } else if (type === 'none') {
                _plan.rows.forEach(function(row) { row.selected = false; });
            }
            render();
        });
    }

    function open(payload) {
        var chars = root.data && Array.isArray(root.data.characters) ? root.data.characters : [];
        var plan = prepare(payload, chars);
        if (!plan.valid) { notify(plan.error, 'error'); return null; }
        if (!root.Modal || typeof root.Modal.createModal !== 'function') {
            notify('Import preview is unavailable. Reload the page and try again.', 'error');
            return null;
        }
        close();
        _plan = plan;
        _modal = root.Modal.createModal('story-character-import-modal');
        if (!_modal) { _plan = null; notify('Could not open Story import preview.', 'error'); return null; }
        _modal.id = 'story-character-import-modal';
        _content = document.createElement('div');
        _content.className = 'modal-content wide';
        _modal.appendChild(_content);
        document.body.appendChild(_modal);
        render();
        bind();
        root.Modal.modalSetup(_modal, close);
        root.Modal.showModal(_modal);
        return _modal;
    }

    root.StoryCharacterImport = Object.freeze({
        isStoryPayload: isStoryPayload,
        prepare: prepare,
        toCharacterDTO: toCharacterDTO,
        importSelected: importSelected,
        open: open,
        close: close
    });
})(typeof window !== 'undefined' ? window : globalThis);
