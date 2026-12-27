'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = path.join(__dirname, '..', 'js', 'import-export', 'story-character-import.js');

function load(overrides) {
    const window = Object.assign({
        CharacterQueries: {
            getDisplayName: character => [character.firstName, character.middleName, character.lastName]
                .filter(Boolean).join(' ')
        },
        CharacterNameHistory: {
            version: 1,
            normalise: history => ({
                version: 1,
                entries: Array.isArray(history && history.entries) ? history.entries.slice() : []
            }),
            migrate: character => ({
                version: 1,
                entries: Array.isArray(character && character.nameHistory && character.nameHistory.entries)
                    ? character.nameHistory.entries.slice() : []
            })
        }
    }, overrides || {});
    const context = vm.createContext({
        window,
        console,
        JSON,
        Object,
        Array,
        String,
        Number,
        Date,
        Math,
        Promise
    });
    vm.runInContext(fs.readFileSync(SOURCE, 'utf8'), context, {
        filename: 'story-character-import.js',
        timeout: 5000
    });
    return window.StoryCharacterImport;
}

function payload(characters, edges) {
    return {
        format: 'hollow-blades',
        formatVersion: 1,
        application: { name: 'Story Organiser', version: '1' },
        data: {
            characters: characters,
            parentChildEdges: edges || [],
            teams: []
        }
    };
}

test('recognises only Story Organiser character/family envelopes', function() {
    const Importer = load();
    assert.equal(Importer.isStoryPayload(payload([], [])), true);
    assert.equal(Importer.isStoryPayload({
        format: 'hollow-blades',
        application: { name: 'Hollow Manager 2' },
        data: { characters: [], parentChildEdges: [] }
    }), false);
    const incomplete = payload([], []);
    delete incomplete.data.parentChildEdges;
    assert.equal(Importer.isStoryPayload(incomplete), false);
});

test('matches Hollow source IDs before names and avoids duplicate index hits', function() {
    const Importer = load();
    const existing = [{
        id: 'h-1',
        firstName: 'Renamed',
        lastName: 'Person',
        externalIds: { hollow: 'h-1' }
    }];
    const plan = Importer.prepare(payload([{
        id: 'story-1',
        firstName: 'Original',
        lastName: 'Name',
        externalIds: { hollow: 'h-1' }
    }]), existing);

    assert.equal(plan.valid, true);
    assert.equal(plan.rows[0].status, 'matched-hollow-id');
    assert.equal(plan.rows[0].existing.id, 'h-1');
    assert.equal(plan.rows[0].selected, false);
});

test('ambiguous name matches are not selected automatically', function() {
    const Importer = load();
    const existing = [
        { id: 'h-1', firstName: 'Alex', lastName: 'Smith' },
        { id: 'h-2', firstName: 'Alex', lastName: 'Smith' }
    ];
    const plan = Importer.prepare(payload([{
        id: 'story-1',
        firstName: 'Alex',
        lastName: 'Smith'
    }]), existing);

    assert.equal(plan.rows[0].status, 'ambiguous');
    assert.equal(plan.rows[0].selected, false);
    assert.equal(plan.rows[0].existing, null);
});

test('new characters are selected by default and source identity is namespaced', function() {
    const Importer = load();
    const plan = Importer.prepare(payload([{
        id: 'story-1',
        firstName: 'Ada',
        lastName: 'Lovelace',
        notes: 'Imported note',
        externalIds: { currents: 'c-1' }
    }]), []);

    assert.equal(plan.rows[0].status, 'new');
    assert.equal(plan.rows[0].selected, true);

    const dto = Importer.toCharacterDTO(plan.rows[0].source, null);
    assert.equal(dto.firstName, 'Ada');
    assert.equal(dto.notes, 'Imported note');
    assert.deepEqual(JSON.parse(JSON.stringify(dto.externalIds)), {
        currents: 'c-1',
        story: 'story-1'
    });
    assert.equal(Object.prototype.hasOwnProperty.call(dto, 'stats'), false);
});

test('Story name history is combined with existing Hollow history without dropping either', function() {
    const Importer = load();
    const existing = {
        id: 'h-1',
        firstName: 'Old',
        lastName: 'Name',
        nameHistory: { version: 1, entries: [{ id: 'hollow-entry', from: {}, to: { display: 'Old Name' } }] }
    };
    const source = {
        id: 'story-1',
        firstName: 'New',
        lastName: 'Name',
        nameHistory: { version: 1, entries: [{ id: 'story-entry', from: { display: 'Old Name' }, to: { display: 'New Name' } }] }
    };
    const dto = Importer.toCharacterDTO(source, existing);
    const ids = dto.nameHistory.entries.map(entry => entry.id);

    assert.ok(ids.includes('hollow-entry'));
    assert.ok(ids.includes('story-entry'));
});

test('JSON import routes Story envelopes to the additive adapter before the backup pipeline', function() {
    const ui = fs.readFileSync(path.join(__dirname, '..', 'js', 'import-export', 'ui.js'), 'utf8');
    const storyGuard = ui.indexOf("result.data.application.name === 'Story Organiser'");
    const fullImport = ui.indexOf('Pipeline.importFromEnvelope(');

    assert.ok(storyGuard !== -1, 'Story envelope guard must exist');
    assert.ok(fullImport !== -1, 'full backup pipeline must remain available');
    assert.ok(storyGuard < fullImport, 'Story payload must be intercepted before full backup restore');
    assert.match(ui.slice(storyGuard, fullImport), /StoryImport\.open\(result\.data\)/);
});


test('imports selected characters first and remaps family edge endpoints to Hollow IDs', async function() {
    const data = { characters: [], parentChildEdges: [] };
    let nextId = 0;
    const window = {
        data: data,
        CharacterQueries: {
            getDisplayName: character => [character.firstName, character.lastName].filter(Boolean).join(' ')
        },
        CharacterCRUD: {
            save: dto => {
                const id = 'hollow-' + (++nextId);
                data.characters.push(Object.assign({}, dto, { id: id }));
                return Promise.resolve({ success: true, data: { id: id } });
            }
        },
        FamilyRelationships: {
            upsertEdge: function(store, edge) {
                const existing = store.parentChildEdges.find(item =>
                    item.parentId === edge.parentId && item.childId === edge.childId
                );
                if (existing) {
                    Object.assign(existing, edge, { id: existing.id });
                    return { success: true, added: false, updated: true, edge: existing };
                }
                const created = Object.assign({}, edge, { id: edge.id || 'local-edge-' + store.parentChildEdges.length });
                store.parentChildEdges.push(created);
                return { success: true, added: true, updated: false, edge: created };
            }
        },
        MutationPipeline: {
            performMutation: function(config) {
                const validation = config.validate(data);
                if (!validation.valid) {
                    return Promise.resolve({ success: false, message: validation.message });
                }
                return Promise.resolve({ success: true, data: config.mutate(data) });
            }
        }
    };
    const Importer = load(window);
    const plan = Importer.prepare(payload([
        { id: 'story-parent', firstName: 'Parent', lastName: 'One' },
        { id: 'story-child', firstName: 'Child', lastName: 'One' }
    ], [{
        id: 'story-edge-1',
        parentId: 'story-parent',
        childId: 'story-child',
        parentType: 'biological',
        parentRole: 'mother',
        status: 'ongoing'
    }]), []);
    plan.rows.forEach(row => { row.selected = true; });

    const result = await Importer.importSelected(plan, true);
    assert.equal(result.added, 2);
    assert.equal(result.failed, 0);
    assert.equal(result.edgesAdded, 1);
    assert.equal(data.parentChildEdges[0].parentId, 'hollow-1');
    assert.equal(data.parentChildEdges[0].childId, 'hollow-2');
    assert.equal(data.parentChildEdges[0].externalIds.story, 'story-edge-1');
});
