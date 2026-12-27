'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const normalise = value => value.replace(/^\.\//, '').replace(/\/$/, '');
const html = read('index.html');
const serviceWorker = read('service-worker.js');
const bootstrap = read('js/core/bootstrap.js');
const scripts = [...html.matchAll(/<script\b([^>]*)src=["']([^"']+)["']([^>]*)>/gi)]
    .filter(match => !/^https?:|^\/\//i.test(match[2]));
const scriptPaths = scripts.map(match => match[2]);
const stylesheetPaths = [...html.matchAll(/<link\b([^>]*)href=["']([^"']+\.css(?:\?[^"']*)?)["'][^>]*>/gi)]
    .map(match => match[2]).filter(value => !/^https?:|^\/\//i.test(value));
const shellBlock = serviceWorker.match(/var SHELL_FILES\s*=\s*\[([\s\S]*?)\];/);
assert.ok(shellBlock, 'service worker must declare SHELL_FILES');
const cachedPaths = [...shellBlock[1].matchAll(/["']\.\/([^"']+)["']/g)].map(match => match[1]);
const treeFiles = new Set((function walk(directory, prefix = '') {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const relative = path.posix.join(prefix, entry.name);
        return entry.isDirectory() ? [relative, ...walk(path.join(directory, entry.name), relative)] : [relative];
    });
})(ROOT));

test('all local scripts and stylesheets referenced by the main entry point exist', () => {
    const missing = [...scriptPaths, ...stylesheetPaths].filter(asset => !treeFiles.has(normalise(asset)));
    assert.deepEqual(missing, []);
});

test('main entry point has no duplicate local script or stylesheet references', () => {
    assert.equal(new Set(scriptPaths).size, scriptPaths.length, 'duplicate script tag');
    assert.equal(new Set(stylesheetPaths).size, stylesheetPaths.length, 'duplicate stylesheet link');
});

test('all main-app local scripts and stylesheets are included in the service-worker shell', () => {
    const cached = new Set(cachedPaths);
    const missing = [...scriptPaths, ...stylesheetPaths].filter(asset => !cached.has(normalise(asset)));
    assert.deepEqual(missing, []);
});

test('service-worker shell paths exist and standalone utilities are available offline', () => {
    const missing = cachedPaths.filter(asset => !treeFiles.has(normalise(asset)));
    assert.deepEqual(missing, []);
    for (const asset of [
        'discipline-timetable/index.html', 'discipline-timetable/style.css',
        'discipline-timetable/domain.js', 'discipline-timetable/persistence.js',
        'discipline-timetable/app.js', 'word-hoard/index.html',
        'word-hoard/style.css', 'word-hoard/word-hoard.js'
    ]) assert.ok(cachedPaths.includes(asset), asset + ' must be cached');
    assert.match(serviceWorker, /hollow-manager-shell-v15/);
});

test('Story import adapter loads before the JSON import UI', () => {
    const adapter = scriptPaths.indexOf('js/import-export/story-character-import.js');
    const ui = scriptPaths.indexOf('js/import-export/ui.js');
    assert.ok(adapter >= 0, 'Story import adapter is loaded');
    assert.ok(ui > adapter, 'Story import adapter must load before its UI consumer');
});

test('main-app critical script dependencies retain their required order', () => {
    const indexOf = file => scriptPaths.indexOf(file);
    const pairs = [
        ['js/core/activity-log.js', 'js/core/mutation-pipeline.js'],
        ['js/core/mutation-pipeline.js', 'js/core/database.js'],
        ['js/core/database.js', 'js/core/loader.js'],
        ['js/core/loader.js', 'js/core/bootstrap.js'],
        ['js/core/tab-manager.js', 'js/core/bootstrap.js'],
        ['js/core/bootstrap.js', 'js/app.js']
    ];
    for (const [before, after] of pairs) {
        assert.ok(indexOf(before) >= 0, before + ' is loaded');
        assert.ok(indexOf(after) > indexOf(before), before + ' must load before ' + after);
    }
    assert.ok(scripts.every(match => !/\b(?:async|defer)\b/i.test(match[1] + match[3])),
        'classic dependency scripts must remain synchronous');
});

test('every bootstrap-required module is loaded before bootstrap', () => {
    const required = [...bootstrap.matchAll(/name:\s*['"]([^'"]+)['"][\s\S]*?file:\s*['"]([^'"]+)['"]/g)];
    assert.ok(required.length >= 7, 'bootstrap dependency contract should be discoverable');
    const beforeBootstrap = scriptPaths.slice(0, scriptPaths.indexOf('js/core/bootstrap.js'));
    for (const match of required) {
        const file = match[2];
        assert.ok(beforeBootstrap.some(asset => asset.endsWith('/' + file)),
            match[1] + ' (' + file + ') must load before bootstrap');
    }
    assert.match(bootstrap, /function checkLoadOrder\(\)/);
    assert.match(bootstrap, /dispatchFailure\(/);
});
