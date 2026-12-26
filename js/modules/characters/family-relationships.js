/**
 * js/modules/characters/family-relationships.js
 *
 * Family relationships are stored as directional parent -> child
 * edges in data.parentChildEdges. This is deliberately separate
 * from data.social.relationships, which remains the general social
 * graph (friendships, rivalries, professional ties, etc.).
 *
 * Legacy character.parentIds arrays are read as a compatibility
 * fallback only. Database migration v36 copies them into edges.
 */
(function() {
    'use strict';

    if (window.__familyRelationshipsLoaded) { return; }
    window.__familyRelationshipsLoaded = true;

    function getData(data) {
        return data && typeof data === 'object'
            ? data
            : (window.data || {});
    }

    function getEdges(data) {
        var store = getData(data);
        if (!Array.isArray(store.parentChildEdges)) {
            store.parentChildEdges = [];
        }
        return store.parentChildEdges;
    }

    function cleanId(value) {
        if (value === undefined || value === null) { return ''; }
        return String(value).trim();
    }

    function makeId() {
        var ids = window.IdUtils;
        if (ids && typeof ids.generateId === 'function') {
            return ids.generateId('family');
        }
        return 'family_' + Date.now().toString(36) + '_' +
            Math.random().toString(36).slice(2, 10);
    }

    function normaliseEdge(input) {
        if (!input || typeof input !== 'object' || Array.isArray(input)) {
            return null;
        }

        var parentId = cleanId(input.parentId);
        var childId = cleanId(input.childId);
        if (!parentId || !childId || parentId === childId) {
            return null;
        }

        var edge = {};
        Object.keys(input).forEach(function(key) {
            edge[key] = input[key];
        });

        edge.id = cleanId(input.id) || makeId();
        edge.parentId = parentId;
        edge.childId = childId;
        edge.parentType = cleanId(input.parentType) || 'unknown';
        edge.parentRole = cleanId(input.parentRole) || 'parent';
        edge.startYear = input.startYear === undefined
            ? null : input.startYear;
        edge.endYear = input.endYear === undefined
            ? null : input.endYear;
        edge.status = cleanId(input.status) || 'ongoing';
        edge.notes = input.notes === undefined || input.notes === null
            ? '' : String(input.notes);
        return edge;
    }

    function addEdge(data, input) {
        var edge = normaliseEdge(input);
        if (!edge) {
            return { success: false, error: 'Invalid parent-child edge.' };
        }

        var edges = getEdges(data);
        for (var i = 0; i < edges.length; i++) {
            var current = edges[i];
            if (!current || typeof current !== 'object') { continue; }

            if (String(current.id || '') === edge.id) {
                return { success: true, added: false, edge: current };
            }

            // One parent-child pair represents one family edge. If
            // metadata needs changing, callers should update that edge
            // rather than create a duplicate record.
            if (String(current.parentId) === edge.parentId &&
                String(current.childId) === edge.childId) {
                return { success: true, added: false, edge: current };
            }
        }

        edges.push(edge);
        return { success: true, added: true, edge: edge };
    }

    function upsertEdge(data, input) {
        var edge = normaliseEdge(input);
        if (!edge) {
            return { success: false, error: 'Invalid parent-child edge.' };
        }

        var edges = getEdges(data);
        for (var i = 0; i < edges.length; i++) {
            var current = edges[i];
            if (!current || typeof current !== 'object') { continue; }
            var sameId = String(current.id || '') === edge.id;
            var samePair = String(current.parentId) === edge.parentId &&
                String(current.childId) === edge.childId;
            if (sameId || samePair) {
                edge = Object.assign({}, current, edge);
                edges[i] = edge;
                return { success: true, added: false, updated: true, edge: edge };
            }
        }

        edges.push(edge);
        return { success: true, added: true, updated: false, edge: edge };
    }

    function removeEdge(data, edgeId) {
        var key = cleanId(edgeId);
        if (!key) { return false; }
        var edges = getEdges(data);
        for (var i = edges.length - 1; i >= 0; i--) {
            if (edges[i] && String(edges[i].id) === key) {
                edges.splice(i, 1);
                return true;
            }
        }
        return false;
    }

    function getParents(data, childId) {
        var key = cleanId(childId);
        if (!key) { return []; }
        var edges = getEdges(data);
        var result = [];
        var seen = Object.create(null);

        for (var i = 0; i < edges.length; i++) {
            var edge = edges[i];
            if (!edge || String(edge.childId) !== key) { continue; }
            var parentId = cleanId(edge.parentId);
            if (!parentId || seen[parentId]) { continue; }
            seen[parentId] = true;
            result.push(parentId);
        }

        // Compatibility union for records not yet migrated by an
        // older client or a hand-edited/partial backup. The set
        // prevents duplicates where an edge and legacy ref coexist.
        var chars = getData(data).characters;
        if (Array.isArray(chars)) {
            for (var c = 0; c < chars.length; c++) {
                var child = chars[c];
                if (!child || String(child.id) !== key ||
                    !Array.isArray(child.parentIds)) { continue; }
                child.parentIds.forEach(function(id) {
                    var parentId = cleanId(id);
                    if (parentId && !seen[parentId]) {
                        seen[parentId] = true;
                        result.push(parentId);
                    }
                });
                break;
            }
        }
        return result;
    }

    function getChildren(data, parentId) {
        var key = cleanId(parentId);
        if (!key) { return []; }
        var edges = getEdges(data);
        var result = [];
        var seen = Object.create(null);

        for (var i = 0; i < edges.length; i++) {
            var edge = edges[i];
            if (!edge || String(edge.parentId) !== key) { continue; }
            var childId = cleanId(edge.childId);
            if (!childId || seen[childId]) { continue; }
            seen[childId] = true;
            result.push(childId);
        }

        // Legacy fallback for an unmigrated child record.
        var chars = getData(data).characters;
        if (Array.isArray(chars)) {
            for (var c = 0; c < chars.length; c++) {
                var child = chars[c];
                if (!child || !Array.isArray(child.parentIds)) { continue; }
                if (child.parentIds.some(function(id) {
                    return String(id) === key;
                })) {
                    var id = cleanId(child.id);
                    if (id && !seen[id]) {
                        seen[id] = true;
                        result.push(id);
                    }
                }
            }
        }
        return result;
    }

    function getEdgesForCharacter(data, characterId) {
        var key = cleanId(characterId);
        if (!key) { return []; }
        return getEdges(data).filter(function(edge) {
            return edge &&
                (String(edge.parentId) === key ||
                 String(edge.childId) === key);
        }).slice();
    }

    function getSiblings(data, characterId) {
        var key = cleanId(characterId);
        if (!key) { return []; }
        var parents = getParents(data, key);
        var parentSet = Object.create(null);
        parents.forEach(function(id) { parentSet[id] = true; });

        var siblingIds = Object.create(null);
        var edges = getEdges(data);
        for (var i = 0; i < edges.length; i++) {
            var edge = edges[i];
            if (!edge || !parentSet[String(edge.parentId)]) { continue; }
            var childId = cleanId(edge.childId);
            if (childId && childId !== key) { siblingIds[childId] = true; }
        }

        // Legacy fallback.
        var chars = getData(data).characters;
        if (Array.isArray(chars)) {
            for (var c = 0; c < chars.length; c++) {
                var candidate = chars[c];
                if (!candidate || !candidate.id ||
                    String(candidate.id) === key ||
                    !Array.isArray(candidate.parentIds)) { continue; }
                for (var p = 0; p < candidate.parentIds.length; p++) {
                    if (parentSet[String(candidate.parentIds[p])]) {
                        siblingIds[String(candidate.id)] = true;
                        break;
                    }
                }
            }
        }
        return Object.keys(siblingIds);
    }

    function removeCharacterEdges(data, characterId) {
        var key = cleanId(characterId);
        if (!key) { return 0; }
        var edges = getEdges(data);
        var before = edges.length;
        var kept = edges.filter(function(edge) {
            return edge &&
                String(edge.parentId) !== key &&
                String(edge.childId) !== key;
        });
        getData(data).parentChildEdges = kept;
        return before - kept.length;
    }

    function getFamilySummary(data, characterId) {
        var edges = getEdgesForCharacter(data, characterId);
        return {
            parents: getParents(data, characterId),
            children: getChildren(data, characterId),
            siblings: getSiblings(data, characterId),
            edges: edges
        };
    }

    window.FamilyRelationships = Object.freeze({
        getEdges: getEdges,
        normaliseEdge: normaliseEdge,
        addEdge: addEdge,
        upsertEdge: upsertEdge,
        removeEdge: removeEdge,
        getParents: getParents,
        getChildren: getChildren,
        getSiblings: getSiblings,
        getEdgesForCharacter: getEdgesForCharacter,
        getFamilySummary: getFamilySummary,
        removeCharacterEdges: removeCharacterEdges
    });
})();
