/**
 * js/modules/characters/family-relationship-editor.js
 *
 * Small editor for the dedicated parentChildEdges collection.
 * This module deliberately does not read or write social.relationships.
 */
(function() {
    'use strict';

    if (window.__familyRelationshipEditorLoaded) { return; }
    window.__familyRelationshipEditorLoaded = true;

    var _modal = null;
    var _content = null;
    var _characterId = null;
    var _editingEdgeId = null;
    var _onChanged = null;
    var _clickBound = false;

    function escapeHtml(value) {
        var DU = window.DomUtils;
        if (DU && typeof DU.escapeHtml === 'function') {
            return DU.escapeHtml(value);
        }
        if (value === undefined || value === null) { return ''; }
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function notify(message, type) {
        var NS = window.NotificationSystem;
        if (NS && typeof NS.notify === 'function') {
            NS.notify(message, type || 'info');
        } else if (window.console && console.warn) {
            console.warn('[FamilyRelationshipEditor]', message);
        }
    }

    function getCharacters() {
        var CQ = window.CharacterQueries;
        if (CQ && typeof CQ.getCharacters === 'function') {
            return CQ.getCharacters();
        }
        return window.data && Array.isArray(window.data.characters)
            ? window.data.characters.slice() : [];
    }

    function getName(character) {
        var CQ = window.CharacterQueries;
        if (CQ && typeof CQ.getDisplayName === 'function') {
            return CQ.getDisplayName(character);
        }
        return [character.firstName, character.lastName]
            .filter(function(part) { return !!part; }).join(' ') ||
            'Unnamed character';
    }

    function findCharacter(id) {
        var chars = getCharacters();
        for (var i = 0; i < chars.length; i++) {
            if (chars[i] && String(chars[i].id) === String(id)) {
                return chars[i];
            }
        }
        return null;
    }

    function close() {
        var modal = _modal;
        _modal = null;
        _content = null;
        _characterId = null;
        _editingEdgeId = null;
        _onChanged = null;
        _clickBound = false;
        if (modal && window.Modal &&
            typeof window.Modal.closeModal === 'function') {
            window.Modal.closeModal(modal);
        }
    }

    function optionList(values, selected, labelFor) {
        var html = '';
        var found = false;
        values.forEach(function(value) {
            if (String(value) === String(selected)) { found = true; }
            html += '<option value="' + escapeHtml(value) + '"' +
                (String(value) === String(selected) ? ' selected' : '') +
                '>' + escapeHtml(labelFor ? labelFor(value) : value) +
                '</option>';
        });
        if (selected && !found) {
            html += '<option value="' + escapeHtml(selected) +
                '" selected>' + escapeHtml(selected) +
                ' (custom)</option>';
        }
        return html;
    }

    function renderRelationshipList() {
        var Family = window.FamilyRelationships;
        var character = findCharacter(_characterId);
        if (!Family || !character) { return ''; }

        var edges = Family.getEdgesForCharacter(window.data, _characterId);
        if (!edges.length) {
            return '<p class="empty-state" style="font-size:0.72rem;">' +
                'No family relationships recorded.</p>';
        }

        var html = '<div style="display:flex;flex-direction:column;gap:5px;">';
        for (var i = 0; i < edges.length; i++) {
            var edge = edges[i];
            var isParent = String(edge.parentId) === String(_characterId);
            var otherId = isParent ? edge.childId : edge.parentId;
            var other = findCharacter(otherId);
            var otherName = other ? getName(other) : 'Missing character';
            var direction = isParent ? 'Parent of' : 'Child of';
            var details = [edge.parentType, edge.parentRole, edge.status]
                .filter(function(value) {
                    return value && value !== 'unknown' && value !== 'ongoing';
                }).join(' · ');
            html += '<div style="display:flex;align-items:center;' +
                'justify-content:space-between;gap:8px;padding:7px;' +
                'background:var(--bg);border:1px solid var(--border-soft);' +
                'border-radius:5px;">' +
                '<div style="min-width:0;font-size:0.72rem;">' +
                '<strong>' + escapeHtml(direction) + ' ' +
                escapeHtml(otherName) + '</strong>' +
                (details ? '<div style="color:var(--text-dim);">' +
                    escapeHtml(details) + '</div>' : '') +
                '</div><div style="display:flex;gap:4px;flex-shrink:0;">' +
                '<button type="button" class="secondary small" ' +
                'data-family-action="edit" data-edge-id="' +
                escapeHtml(edge.id) + '">Edit</button>' +
                '<button type="button" class="secondary small" ' +
                'data-family-action="remove" data-edge-id="' +
                escapeHtml(edge.id) + '">Remove</button>' +
                '</div></div>';
        }
        return html + '</div>';
    }

    function render() {
        if (!_content) { return; }
        var Family = window.FamilyRelationships;
        var character = findCharacter(_characterId);
        if (!Family || !character) { return; }

        var edges = Family.getEdgesForCharacter(window.data, _characterId);
        var html = '<div class="modal-header">' +
            '<h3>Family Relationships: ' + escapeHtml(getName(character)) +
            '</h3><button type="button" class="close-modal" ' +
            'data-family-action="close" aria-label="Close">&times;</button>' +
            '</div><div class="modal-body">';

        html += '<div style="margin-bottom:14px;">' +
            '<h4 style="font-size:0.8rem;margin:0 0 7px;">Existing family links</h4>' +
            renderRelationshipList() + '</div>';

        html += '<div style="border-top:1px solid var(--border);padding-top:12px;">' +
            '<h4 id="family-edge-form-title" style="font-size:0.8rem;margin:0 0 8px;">' +
            'Add family relationship</h4>' +
            '<form id="family-edge-form">' +
            '<label class="field-label" for="family-edge-direction">This character is</label>' +
            '<select id="family-edge-direction" class="form-control">' +
            '<option value="parent">The parent</option>' +
            '<option value="child">The child</option></select>' +
            '<label class="field-label" for="family-edge-other">Related character</label>' +
            '<select id="family-edge-other" class="form-control">';
        var chars = getCharacters();
        for (var i = 0; i < chars.length; i++) {
            var c = chars[i];
            if (!c || String(c.id) === String(_characterId)) { continue; }
            html += '<option value="' + escapeHtml(c.id) + '">' +
                escapeHtml(getName(c)) + '</option>';
        }
        html += '</select>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">' +
            '<div><label class="field-label" for="family-edge-type">Parent type</label>' +
            '<select id="family-edge-type" class="form-control">' +
            optionList(['unknown','biological','adoptive','step','foster','guardian','other'], 'unknown') +
            '</select></div>' +
            '<div><label class="field-label" for="family-edge-role">Parent role</label>' +
            '<select id="family-edge-role" class="form-control">' +
            optionList(['parent','mother','father','guardian','other'], 'parent') +
            '</select></div>' +
            '<div><label class="field-label" for="family-edge-start">Start year</label>' +
            '<input id="family-edge-start" type="number" class="form-control" /></div>' +
            '<div><label class="field-label" for="family-edge-end">End year</label>' +
            '<input id="family-edge-end" type="number" class="form-control" /></div>' +
            '</div>' +
            '<label class="field-label" for="family-edge-status">Status</label>' +
            '<select id="family-edge-status" class="form-control">' +
            optionList(['ongoing','ended'], 'ongoing') + '</select>' +
            '<label class="field-label" for="family-edge-notes">Notes</label>' +
            '<textarea id="family-edge-notes" class="form-control" rows="3"></textarea>' +
            '<div style="display:flex;justify-content:flex-end;gap:7px;margin-top:10px;">' +
            '<button type="button" class="secondary" data-family-action="reset">Clear</button>' +
            '<button type="submit" class="primary">Save relationship</button>' +
            '</div></form></div></div>';

        _content.innerHTML = html;
        bindForm();
    }

    function field(id) {
        return _content ? _content.querySelector('#' + id) : null;
    }

    function setValue(id, value) {
        var el = field(id);
        if (el) { el.value = value === null || value === undefined ? '' : String(value); }
    }

    function resetForm() {
        _editingEdgeId = null;
        setValue('family-edge-direction', 'parent');
        var other = field('family-edge-other');
        if (other && other.options.length) { other.selectedIndex = 0; }
        setValue('family-edge-type', 'unknown');
        setValue('family-edge-role', 'parent');
        setValue('family-edge-start', '');
        setValue('family-edge-end', '');
        setValue('family-edge-status', 'ongoing');
        setValue('family-edge-notes', '');
        var title = field('family-edge-form-title');
        if (title) { title.textContent = 'Add family relationship'; }
    }

    function editEdge(edgeId) {
        var Family = window.FamilyRelationships;
        var edges = Family.getEdgesForCharacter(window.data, _characterId);
        var edge = null;
        for (var i = 0; i < edges.length; i++) {
            if (String(edges[i].id) === String(edgeId)) {
                edge = edges[i];
                break;
            }
        }
        if (!edge) { return; }

        _editingEdgeId = edge.id;
        var isParent = String(edge.parentId) === String(_characterId);
        setValue('family-edge-direction', isParent ? 'parent' : 'child');
        setValue('family-edge-other', isParent ? edge.childId : edge.parentId);
        setValue('family-edge-type', edge.parentType || 'unknown');
        setValue('family-edge-role', edge.parentRole || 'parent');
        setValue('family-edge-start', edge.startYear);
        setValue('family-edge-end', edge.endYear);
        setValue('family-edge-status', edge.status || 'ongoing');
        setValue('family-edge-notes', edge.notes || '');
        var title = field('family-edge-form-title');
        if (title) { title.textContent = 'Edit family relationship'; }
    }

    function readYear(id) {
        var el = field(id);
        if (!el || el.value === '') { return null; }
        var value = Number(el.value);
        return isFinite(value) && Math.floor(value) === value
            ? value : undefined;
    }

    function saveForm(event) {
        if (event) { event.preventDefault(); }
        var Family = window.FamilyRelationships;
        var Pipeline = window.MutationPipeline;
        if (!Family || !Pipeline ||
            typeof Pipeline.performMutation !== 'function') {
            notify('Family relationship saving is unavailable.', 'error');
            return;
        }

        var direction = field('family-edge-direction').value;
        var otherId = field('family-edge-other').value;
        var startYear = readYear('family-edge-start');
        var endYear = readYear('family-edge-end');
        if (startYear === undefined || endYear === undefined) {
            notify('Start and end years must be whole numbers.', 'error');
            return;
        }

        var parentId = direction === 'parent' ? _characterId : otherId;
        var childId = direction === 'parent' ? otherId : _characterId;
        var payload = {
            id: _editingEdgeId || undefined,
            parentId: parentId,
            childId: childId,
            parentType: field('family-edge-type').value,
            parentRole: field('family-edge-role').value,
            startYear: startYear,
            endYear: endYear,
            status: field('family-edge-status').value,
            notes: field('family-edge-notes').value
        };
        if (!_editingEdgeId) { payload.source = 'hollow'; }

        Pipeline.performMutation({
            validate: function(data) {
                if (!otherId || String(otherId) === String(_characterId)) {
                    return { valid: false, message: 'Choose another character.' };
                }
                var exists = Array.isArray(data.characters) &&
                    data.characters.some(function(c) {
                        return c && String(c.id) === String(otherId);
                    });
                if (!exists) {
                    return { valid: false, message: 'Related character no longer exists.' };
                }
                var edges = Array.isArray(data.parentChildEdges)
                    ? data.parentChildEdges : [];
                var conflict = edges.some(function(edge) {
                    return edge &&
                        String(edge.id) !== String(_editingEdgeId || '') &&
                        String(edge.parentId) === String(parentId) &&
                        String(edge.childId) === String(childId);
                });
                if (conflict) {
                    return {
                        valid: false,
                        message: 'That parent-child link already exists. Edit the existing relationship instead.'
                    };
                }
                return { valid: true };
            },
            mutate: function(data) {
                var result = Family.upsertEdge(data, payload);
                if (!result.success) { throw new Error(result.error); }
                return result;
            },
            logMessage: 'Updated family relationship for ' + _characterId,
            successMessage: 'Family relationship saved.',
            failureMessage: 'Could not save family relationship.'
        }).then(function(result) {
            if (!result || !result.success) { return; }
            render();
            if (typeof _onChanged === 'function') { _onChanged(); }
        }).catch(function(error) {
            notify(error && error.message ? error.message : 'Save failed.', 'error');
        });
    }

    function removeEdge(edgeId) {
        var Family = window.FamilyRelationships;
        var Pipeline = window.MutationPipeline;
        if (!Family || !Pipeline) { return; }
        if (!confirm('Remove this family relationship?')) { return; }

        Pipeline.performMutation({
            validate: function(data) {
                return {
                    valid: Family.getEdgesForCharacter(data, _characterId)
                        .some(function(edge) {
                            return String(edge.id) === String(edgeId);
                        }),
                    message: 'Family relationship no longer exists.'
                };
            },
            mutate: function(data) {
                return Family.removeEdge(data, edgeId);
            },
            logMessage: 'Removed family relationship for ' + _characterId,
            successMessage: 'Family relationship removed.',
            failureMessage: 'Could not remove family relationship.'
        }).then(function(result) {
            if (!result || !result.success) { return; }
            render();
            if (typeof _onChanged === 'function') { _onChanged(); }
        }).catch(function(error) {
            notify(error && error.message ? error.message : 'Remove failed.', 'error');
        });
    }

    function bindForm() {
        if (!_content) { return; }
        var form = field('family-edge-form');
        if (form) {
            form.addEventListener('submit', saveForm);
        }

        if (!_clickBound) {
            _content.addEventListener('click', function(event) {
                var target = event.target;
                if (!target || typeof target.closest !== 'function') { return; }
                var action = target.closest('[data-family-action]');
                if (!action) { return; }
                var type = action.getAttribute('data-family-action');
                if (type === 'close') { close(); }
                else if (type === 'reset') { resetForm(); }
                else if (type === 'edit') { editEdge(action.getAttribute('data-edge-id')); }
                else if (type === 'remove') { removeEdge(action.getAttribute('data-edge-id')); }
            });
            _clickBound = true;
        }
    }

    function open(characterId, onChanged) {
        var character = findCharacter(characterId);
        if (!character) {
            notify('Character not found.', 'error');
            return null;
        }
        if (!window.Modal || typeof window.Modal.createModal !== 'function') {
            notify('Modal service is unavailable.', 'error');
            return null;
        }

        close();
        _characterId = String(characterId);
        _onChanged = typeof onChanged === 'function' ? onChanged : null;

        var shell = window.Modal.createModal('family-relationship-editor-modal');
        if (!shell) {
            notify('Could not open family relationship editor.', 'error');
            return null;
        }
        shell.id = 'family-relationship-editor-modal';
        _modal = shell;
        _content = document.createElement('div');
        _content.className = 'modal-content wide';
        shell.appendChild(_content);
        document.body.appendChild(shell);

        render();
        window.Modal.modalSetup(shell, close);
        window.Modal.showModal(shell);
        return shell;
    }

    window.FamilyRelationshipEditor = Object.freeze({
        open: open,
        close: close
    });
})();
