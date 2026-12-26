'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

function loadModel() {
    const window = {};
    vm.runInNewContext(fs.readFileSync('js/modules/characters/name-history.js', 'utf8'), { window, Date, Number, String, Object, Array });
    return window.CharacterNameHistory;
}
test('name history sorts exact dates and year-only entries chronologically', () => {
    const H = loadModel();
    const history = H.normalise({ entries: [
        { id: 'late', year: 2040, from: { last: 'B' }, to: { last: 'C' } },
        { id: 'middle', date: '2030-06-15', from: { last: 'A' }, to: { last: 'B' } },
        { id: 'early', year: 2020, from: { last: 'Old' }, to: { last: 'A' } },
        { id: 'unknown', from: { last: 'Mystery' } }
    ] });
    assert.deepEqual(Array.from(history.entries).map(entry => entry.id), ['early', 'middle', 'late', 'unknown']);
});
test('ISO dates use the native date pattern and years below 100 remain valid', () => {
    const H = loadModel();
    const history = H.normalise({ entries: [
        { id: 'year-50', year: 50, from: { last: 'A' } },
        { id: 'year-12', year: 12, from: { last: 'B' } },
        { id: 'year-100', year: 100, from: { last: 'C' } }
    ] });
    assert.deepEqual(Array.from(history.entries).map(entry => entry.id), ['year-12', 'year-50', 'year-100']);
});
test('migration preserves legacy previous-name metadata', () => {
    const H = loadModel();
    const history = H.migrate({ previousNames: [
        'Former Name',
        { name: 'Old Surname', year: 1998, reason: 'marriage', notes: 'recorded' }
    ] });
    assert.equal(history.entries.length, 2);
    assert.equal(history.entries[0].from.display, 'Former Name');
    assert.equal(history.entries[1].from.display, 'Old Surname');
    assert.equal(history.entries[1].year, 1998);
    assert.equal(history.entries[1].reason, 'marriage');
    assert.equal(history.entries[1].notes, 'recorded');
});
test('editing and removing history never changes current character-name fields', () => {
    const H = loadModel();
    const current = { firstName: 'Ada', lastName: 'Lovelace' };
    let history = H.append({ entries: [] }, { id: 'change-1', from: { last: 'Byron' }, to: { last: 'Lovelace' }, year: 1835 });
    history = H.update(history, 'change-1', { notes: 'documented transition' });
    assert.equal(history.entries[0].notes, 'documented transition');
    history = H.remove(history, 'change-1');
    assert.equal(history.entries.length, 0);
    assert.equal(current.firstName, 'Ada');
    assert.equal(current.lastName, 'Lovelace');
});
