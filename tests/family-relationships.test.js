'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const SOURCE = path.join(
    __dirname, '..', 'js', 'modules', 'characters', 'family-relationships.js'
);

function createFamilyHarness(data) {
    const window = {
        data: data || { characters: [], parentChildEdges: [] },
        IdUtils: {
            generateId: (prefix => {
                let next = 0;
                return value => String(value || prefix) + '-test-' + (++next);
            })('family')
        }
    };
    const context = vm.createContext({ window, Object, Array, String, Date, Math });
    vm.runInContext(fs.readFileSync(SOURCE, 'utf8'), context, {
        filename: 'family-relationships.js',
        timeout: 5000
    });
    return window.FamilyRelationships;
}

test('family edges are directional, normalised and deduplicated', function() {
    const data = { characters: [], parentChildEdges: [] };
    const Family = createFamilyHarness(data);

    const first = Family.addEdge(data, {
        parentId: 'parent-a',
        childId: 'child-a',
        parentType: 'adoptive',
        parentRole: 'mother'
    });
    const duplicate = Family.addEdge(data, {
        parentId: 'parent-a',
        childId: 'child-a',
        parentType: 'biological'
    });

    assert.equal(first.success, true);
    assert.equal(first.added, true);
    assert.equal(duplicate.added, false);
    assert.equal(data.parentChildEdges.length, 1);
    assert.equal(data.parentChildEdges[0].parentType, 'adoptive');
    assert.equal(data.parentChildEdges[0].parentRole, 'mother');
    assert.deepEqual(Array.from(Family.getParents(data, 'child-a')), ['parent-a']);
    assert.deepEqual(Array.from(Family.getChildren(data, 'parent-a')), ['child-a']);
});

test('family queries derive siblings from shared parent edges', function() {
    const data = {
        characters: [],
        parentChildEdges: [
            { id: 'e1', parentId: 'parent-a', childId: 'child-a' },
            { id: 'e2', parentId: 'parent-b', childId: 'child-a' },
            { id: 'e3', parentId: 'parent-a', childId: 'child-b' },
            { id: 'e4', parentId: 'parent-c', childId: 'child-c' }
        ]
    };
    const Family = createFamilyHarness(data);

    const summary = Family.getFamilySummary(data, 'child-a');
    assert.deepEqual(Array.from(summary.parents).sort(), ['parent-a', 'parent-b']);
    assert.deepEqual(Array.from(summary.siblings), ['child-b']);
    assert.equal(summary.edges.length, 2);
});

test('upsert updates the existing edge without creating a duplicate', function() {
    const data = {
        characters: [],
        parentChildEdges: [{
            id: 'edge-1',
            parentId: 'parent-a',
            childId: 'child-a',
            parentType: 'unknown',
            notes: 'old note',
            importedField: 'preserve me'
        }]
    };
    const Family = createFamilyHarness(data);

    const result = Family.upsertEdge(data, {
        id: 'edge-1',
        parentId: 'parent-a',
        childId: 'child-a',
        parentType: 'foster',
        notes: 'updated note'
    });

    assert.equal(result.success, true);
    assert.equal(result.updated, true);
    assert.equal(data.parentChildEdges.length, 1);
    assert.equal(data.parentChildEdges[0].parentType, 'foster');
    assert.equal(data.parentChildEdges[0].notes, 'updated note');
    assert.equal(data.parentChildEdges[0].importedField, 'preserve me');
});

test('removing a character removes only incident family edges', function() {
    const data = {
        characters: [],
        parentChildEdges: [
            { id: 'e1', parentId: 'parent-a', childId: 'child-a' },
            { id: 'e2', parentId: 'parent-b', childId: 'child-a' },
            { id: 'e3', parentId: 'parent-c', childId: 'child-c' }
        ]
    };
    const Family = createFamilyHarness(data);

    assert.equal(Family.removeCharacterEdges(data, 'child-a'), 2);
    assert.deepEqual(data.parentChildEdges.map(edge => edge.id), ['e3']);
});

test('legacy parentIds remain readable when the migration has not yet run', function() {
    const data = {
        characters: [
            { id: 'parent-a' },
            { id: 'child-a', parentIds: ['parent-a'] }
        ]
    };
    const Family = createFamilyHarness(data);

    assert.deepEqual(Array.from(Family.getParents(data, 'child-a')), ['parent-a']);
    assert.deepEqual(Array.from(Family.getChildren(data, 'parent-a')), ['child-a']);
    assert.deepEqual(Array.from(Family.getSiblings(data, 'child-a')), []);
});
