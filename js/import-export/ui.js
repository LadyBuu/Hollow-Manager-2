/**
 * js/import-export/ui.js - Import/Export UI Wiring
 * UI binding for import/export operations - no business logic
 *
 * Path: js/import-export/ui.js
 *
 * ACTIVE SURFACE (this revision):
 *   The controls wired here are:
 *
 *     export-json-btn              download JSON backup
 *     import-json-btn              open the JSON file picker
 *     json-file-input              the picker itself
 *     export-graduates-json-btn    open the graduates export picker
 *     import-characters-csv-btn    open the characters CSV picker
 *     characters-csv-file-input    the picker itself
 *
 *   The character CSV EXPORT button and TEMPLATE button are no
 *   longer bound here. They are gone from the character page
 *   header, replaced by a single Export button that opens
 *   CharacterExportPicker. character-events.js owns that button
 *   because it lives inside the character page's re-rendered
 *   header.
 *
 *   Import stays here because it is plain file plumbing and its
 *   button is mounted by characters/index.js, then never
 *   re-rendered.
 *
 * ONE BINDING PER CONTROL:
 *   Each header button is bound exactly once, by this module's
 *   init() (for its three), or by character-events.js's init()
 *   (for the two character-page buttons that are NOT bound here).
 *
 * IMPORT SAFETY:
 *   Every import path routes through an owning domain entry point:
 *
 *     JSON backup   -> ImportPipeline.importFromEnvelope (or
 *                      importFromObject when the file is raw)
 *     Character CSV -> CharacterCRUD.save, one row at a time
 *     Mission CSV   -> MissionCore.importMissions
 *
 *   The previous version had fallback branches that called
 *   MutationPipeline.performMutation directly, bypassing envelope
 *   validation, format migration, cross-domain validation, the
 *   empty-required-sections guard, ID uniquification, and
 *   reference updating. Those branches are gone. When the owning
 *   domain entry point is unavailable, the import refuses to run
 *   and notifies the user, rather than proceeding through a
 *   reduced-safety path.
 *
 * CHARACTER CSV IMPORT:
 *   The character CSV flow is:
 *
 *     1. CharacterCSV.importFromFile(file) parses the CSV and
 *        returns an ImportResult of candidate DTOs.
 *     2. Each candidate DTO is passed to CharacterCRUD.save.
 *     3. Per-row failures are aggregated; a failed row does NOT
 *        abort the batch.
 *
 *   CharacterCRUD is the canonical character mutation API. It
 *   validates and normalises each DTO through the same pipeline
 *   any single-character save uses. There is no separate
 *   "CharacterCore" module any more; that responsibility lives
 *   inside CharacterCRUD, and the batch loop is small enough
 *   that keeping it in the UI layer is simpler than a wrapper
 *   module around a one-line pipeline call.
 *
 *   importCharactersBatch checks the live store BEFORE the batch
 *   starts. If window.data is not yet loaded (the user opened the
 *   CSV modal before DataLoader.whenReady fired), every save
 *   would fail with a misleading "Dependencies not loaded"
 *   message per row. The pre-flight guard converts that into a
 *   single clear message: "Application data is not loaded yet.
 *   Reload the page and try again."
 *
 * JSON IMPORT CONFIRM:
 *   The file-content summary shown before a JSON import is
 *   rendered as a native browser dialog (window.confirm). The
 *   wording is deliberately front-loaded: filename and total on
 *   the first line, "will replace" warning on the second, record
 *   breakdown below.
 *
 * DEPENDENCIES:
 *   - window.ExportUtils (from export-utils.js) - MANDATORY
 *   - window.NotificationSystem (from notification.js) - MANDATORY
 *   - window.TabManager (from tab-manager.js) - MANDATORY
 *   - window.CharacterCSV (from csv/character-csv.js) - MANDATORY
 *   - window.MissionCSV (from csv/mission-csv.js) - MANDATORY
 *   - window.ImportPipeline (from import-pipeline.js) - MANDATORY
 *   - window.JSONIO (from json-io.js) - MANDATORY
 *   - window.MutationPipeline (from mutation-pipeline.js) - MANDATORY
 *   - window.ActivityLog (from activity-log.js) - MANDATORY
 *
 * DEPENDENCIES (LAZY, resolved at click time):
 *   - window.GraduatesExportPicker
 *   - window.TeamExportPicker
 *   - window.CharacterCRUD
 *   - window.MissionCore
 */

(function() {
    'use strict';

    if (window.__importExportUILoaded) return;
    window.__importExportUILoaded = true;

    // ============================================================
    // DEPENDENCY CHECK - NO FALLBACKS
    // ============================================================

    var deps = {
        ExportUtils: window.ExportUtils,
        NotificationSystem: window.NotificationSystem,
        TabManager: window.TabManager,
        CharacterCSV: window.CharacterCSV,
        MissionCSV: window.MissionCSV,
        ImportPipeline: window.ImportPipeline,
        JSONIO: window.JSONIO,
        MutationPipeline: window.MutationPipeline,
        ActivityLog: window.ActivityLog
    };

    var missing = [];
    for (var name in deps) {
        if (!deps[name]) {
            missing.push(name);
        }
    }

    if (missing.length > 0) {
        console.warn(
            '[ImportExportUI] Missing dependencies (will use fallbacks):',
            missing.join(', ')
        );
    }

    // ============================================================
    // STATE
    // ============================================================

    var _initialized = false;
    var _handlers = {};

    // ============================================================
    // ERROR NORMALISATION
    // ============================================================

    function errorToDisplayString(e) {
        if (typeof e === 'string') {
            return e;
        }

        if (e && typeof e === 'object') {
            var where = [];
            if (e.section) { where.push(e.section); }
            if (e.entityId) { where.push('entity ' + e.entityId); }
            if (e.field) { where.push('field ' + e.field); }
            if (e.targetId) { where.push('target ' + e.targetId); }

            var msg = e.message || 'Validation error';
            if (where.length > 0) {
                msg += ' [' + where.join(', ') + ']';
            }
            return msg;
        }

        return String(e);
    }

    function logErrors(label, errors) {
        if (!errors || errors.length === 0) {
            return;
        }
        console.error(
            '[ImportExportUI] ' + label + ' (' +
            errors.length + '):'
        );
        for (var i = 0; i < errors.length; i++) {
            console.error('  ' + (i + 1) + '.', errors[i]);
        }
    }

    function logWarnings(label, warnings) {
        if (!warnings || warnings.length === 0) {
            return;
        }
        console.warn(
            '[ImportExportUI] ' + label + ' (' +
            warnings.length + '):'
        );
        for (var i = 0; i < warnings.length; i++) {
            console.warn('  ' + (i + 1) + '.', warnings[i]);
        }
    }

    // ============================================================
    // NOTIFICATION HELPERS
    // ============================================================

    function notify(message, type) {
        var notifier = deps.NotificationSystem;

        if (notifier) {
            if (type === 'error' &&
                typeof notifier.notifyError === 'function') {
                notifier.notifyError(message);
            } else if (type === 'warning' &&
                typeof notifier.notifyWarning === 'function') {
                notifier.notifyWarning(message);
            } else if (type === 'success' &&
                typeof notifier.notifySuccess === 'function') {
                notifier.notifySuccess(message);
            } else if (typeof notifier.notify === 'function') {
                notifier.notify(message, type || 'info');
            } else if (typeof notifier.notifyInfo === 'function') {
                notifier.notifyInfo(message);
            } else {
                console.log('[ImportExportUI]', message);
            }
        } else {
            console.log('[ImportExportUI]', message);
        }
    }

    function notifySuccess(message) {
        notify(message, 'success');
    }

    function notifyError(message) {
        notify(message, 'error');
    }

    function notifyWarning(message) {
        notify(message, 'warning');
    }

    // ============================================================
    // UI REFRESH
    // ============================================================

    function refreshUI() {
        try {
            if (deps.TabManager &&
                typeof deps.TabManager.refreshCurrent === 'function') {
                deps.TabManager.refreshCurrent();
            } else if (typeof window.renderAll === 'function') {
                window.renderAll();
            } else if (typeof window.renderAllFeatures === 'function') {
                window.renderAllFeatures();
            }
        } catch (e) {
            console.warn(
                '[ImportExportUI] UI refresh failed:', e.message
            );
        }
    }

    // ============================================================
    // BUTTON BINDING
    // ============================================================

    function bindButton(id, handler) {
        if (_handlers[id]) return;
        _handlers[id] = handler;

        var btn = document.getElementById(id);
        if (!btn) {
            return;
        }

        var newBtn = btn.cloneNode(true);
        btn.parentNode.replaceChild(newBtn, btn);

        newBtn.addEventListener('click', function(e) {
            e.preventDefault();
            try {
                handler(e);
            } catch (err) {
                notifyError('Operation failed: ' + err.message);
                console.error('[ImportExportUI] Error:', err);
            }
        });
    }

    function bindFileInput(id, handler) {
        if (_handlers[id]) return;
        _handlers[id] = handler;

        var input = document.getElementById(id);
        if (!input) {
            return;
        }

        var newInput = input.cloneNode(true);
        input.parentNode.replaceChild(newInput, input);

        newInput.addEventListener('change', function() {
            if (this.files && this.files.length > 0) {
                try {
                    handler(this.files[0]);
                } catch (err) {
                    notifyError(
                        'File operation failed: ' + err.message
                    );
                    console.error(
                        '[ImportExportUI] File error:', err
                    );
                }
                this.value = '';
            }
        });
    }

    function triggerFileInput(id) {
        var input = document.getElementById(id);
        if (input) {
            input.click();
        } else {
            notifyError('File input not found');
        }
    }

    // ============================================================
    // HANDLERS - JSON
    // ============================================================

    function handleJSONExport() {
        var JSONIO = deps.JSONIO;
        if (!JSONIO) {
            notifyError('JSON export not available');
            return;
        }

        if (typeof JSONIO.exportJSON !== 'function') {
            notifyError('JSON export not available');
            return;
        }

        var data = window.data || {};
        var result = JSONIO.exportJSON(data, { pretty: true });

        if (result.exported) {
            notifySuccess(
                'JSON backup exported: ' + result.filename
            );
            try {
                if (deps.ActivityLog &&
                    typeof deps.ActivityLog.record ===
                        'function') {
                    deps.ActivityLog.record(
                        'Exported JSON backup: ' +
                        result.filename,
                        'export'
                    );
                }
            } catch (e) {
                // Non-fatal
            }
        } else {
            notifyError(
                'Export failed: ' +
                (result.error || 'Unknown error')
            );
        }
    }

    /**
     * Build the human-readable summary shown before a JSON import.
     *
     * Front-loaded for the native confirm dialog: filename and
     * total on the first line, "will replace" warning next, then a
     * compact breakdown of the top record counts.
     */
    function buildJSONImportConfirmMessage(filename, summary) {
        var lines = [];

        lines.push('Import "' + filename + '"?');
        lines.push('');
        lines.push('This will REPLACE all current application data.');
        lines.push('');

        // Show up to 5 top-level collections to keep the dialog
        // readable. Anything beyond that is summarised as "and N
        // more".
        var collectionNames = Object.keys(summary.collections);
        var shown = 0;
        var shownNames = [];

        for (var i = 0;
             i < collectionNames.length && shown < 5;
             i++) {
            var key = collectionNames[i];
            var val = summary.collections[key];

            if (typeof val === 'number') {
                if (val === 0) {
                    continue;
                }
                shownNames.push(key + ': ' + val);
                shown++;
            } else if (typeof val === 'object' && val !== null) {
                var subParts = [];
                var subKeys = Object.keys(val);
                for (var j = 0; j < subKeys.length; j++) {
                    var subKey = subKeys[j];
                    if (typeof val[subKey] === 'number' &&
                        val[subKey] > 0) {
                        subParts.push(
                            subKey + ': ' + val[subKey]
                        );
                    }
                }
                if (subParts.length > 0) {
                    shownNames.push(
                        key + ' (' + subParts.join(', ') + ')'
                    );
                    shown++;
                }
            }
        }

        if (shownNames.length > 0) {
            lines.push('Contents: ' + shownNames.join(', '));
        }

        var remaining = 0;
        for (var k = 0; k < collectionNames.length; k++) {
            var v = summary.collections[collectionNames[k]];
            if (typeof v === 'number' && v > 0) {
                remaining++;
            }
        }
        if (remaining > shown) {
            lines.push(
                '  (and ' + (remaining - shown) +
                ' more sections)'
            );
        }

        lines.push('');
        lines.push('Total: ' + summary.total + ' records');
        lines.push('');
        lines.push('Continue?');

        return lines.join('\n');
    }

    function handleJSONImport(file) {
        var JSONIO = deps.JSONIO;
        var Pipeline = deps.ImportPipeline;

        if (!JSONIO ||
            typeof JSONIO.importJSONFromFile !== 'function') {
            notifyError('JSON import not available');
            return;
        }

        // Import safety: when the pipeline is unavailable, refuse
        // to import rather than proceeding through a reduced path.
        // A JSON import that does not go through the pipeline can
        // wipe the store.
        if (!Pipeline) {
            notifyError(
                'Import pipeline not available. Reload the page ' +
                'and try again.'
            );
            return;
        }

        JSONIO.importJSONFromFile(file)
            .then(function(result) {
                if (!result.valid) {
                    console.error(
                        '[JSON import] parse/validation failed. ' +
                        'Full result:', result
                    );
                    notifyError(
                        'JSON import failed: ' +
                        (result.error || 'Unknown error')
                    );
                    return;
                }

                // Story Organiser exports use the shared hollow-blades
                // envelope name, but they contain only character/family data.
                // Never send them through the full-dataset replacement pipeline.
                if (result.data && result.data.format === 'hollow-blades' &&
                    result.data.application &&
                    result.data.application.name === 'Story Organiser') {
                    var StoryImport = window.StoryCharacterImport || null;
                    if (!StoryImport ||
                        typeof StoryImport.isStoryPayload !== 'function' ||
                        typeof StoryImport.open !== 'function' ||
                        !StoryImport.isStoryPayload(result.data)) {
                        notifyError(
                            'Story character import is unavailable or the file is incomplete. ' +
                            'No Hollow data was changed.'
                        );
                        return;
                    }
                    StoryImport.open(result.data);
                    return;
                }

                if (!JSONIO.hasData(result.data)) {
                    notifyWarning(
                        'No application data found in JSON file.'
                    );
                    return;
                }

                var summary = JSONIO.getDataSummary(result.data);
                var confirmMsg = buildJSONImportConfirmMessage(
                    file.name,
                    summary
                );

                if (!confirm(confirmMsg)) {
                    return;
                }

                if (result.data.format &&
                    result.data.format === 'hollow-blades') {
                    return Pipeline.importFromEnvelope(
                        result.data,
                        {
                            sourceName: file.name,
                            preserveExistingIds: true,
                            autoFixIds: true,
                            skipValidation: false
                        }
                    );
                }

                // Raw data (no envelope). Route through
                // importFromJSON, which builds an envelope from the
                // raw object and delegates to importFromEnvelope.
                return Pipeline.importFromJSON(
                    JSON.stringify(result.data),
                    {
                        sourceName: file.name,
                        preserveExistingIds: true,
                        autoFixIds: true,
                        skipValidation: false
                    }
                );
            })
            .then(function(importResult) {
                if (importResult && importResult.success) {
                    var details = importResult.details || {};
                    var summary = details.summary || {};
                    var message =
                        'JSON import completed successfully';
                    if (summary.totalRecords !== undefined) {
                        message += ': ' +
                            summary.totalRecords + ' records';
                    }
                    notifySuccess(message);
                    refreshUI();
                    return;
                }

                if (importResult && !importResult.success) {
                    var errors = importResult.errors || [];
                    var warnings = importResult.warnings || [];

                    console.error(
                        '[JSON import] failed. Full result:',
                        importResult
                    );
                    logErrors('errors', errors);
                    logWarnings('warnings', warnings);

                    var first = errors[0];
                    var errorMsg = errorToDisplayString(first) ||
                        'Unknown error';

                    if (errors.length > 1) {
                        errorMsg += ' \u2014 ' +
                            (errors.length - 1) +
                            ' more error(s), see console';
                    }

                    notifyError(
                        'JSON import failed: ' + errorMsg
                    );
                    return;
                }

                // The parse path returned nothing (user cancelled
                // the confirm dialog). Silent return.
            })
            .catch(function(err) {
                console.error('[JSON import] threw:', err);
                notifyError(
                    'JSON import failed: ' +
                    (err && err.message
                        ? err.message
                        : String(err))
                );
            });
    }

    // ============================================================
    // HANDLERS - Character CSV
    // ============================================================
    //
    // IMPORT ONLY. Export and template go through
    // CharacterExportPicker, which is bound by character-events.js
    // because its trigger button lives inside the character page's
    // re-rendered header.
    //
    // The flow is:
    //
    //   1. CharacterCSV.importFromFile(file) parses the CSV and
    //      returns an ImportResult of candidate DTOs.
    //   2. Each candidate DTO is passed to CharacterCRUD.save.
    //   3. Per-row failures are aggregated; a failed row does NOT
    //      abort the batch.
    //
    // CharacterCRUD is the canonical character mutation API. It
    // validates and normalises each DTO through the same pipeline
    // a single-character save uses.

    function importCharactersBatch(candidates) {
        var CharacterCRUD = window.CharacterCRUD || null;

        if (!CharacterCRUD ||
            typeof CharacterCRUD.save !== 'function') {
            return Promise.resolve({
                success: false,
                added: 0,
                failed: candidates.length,
                errors: [{
                    index: -1,
                    message: 'CharacterCRUD.save is not available.'
                }],
                message: 'Character save API is not available.'
            });
        }

        // Pre-flight: the store must be loaded. Without it, every
        // save fails with a misleading "Dependencies not loaded"
        // message, once per row. Guarding here converts the whole
        // batch into one clear error.
        if (!window.data ||
            !Array.isArray(window.data.characters)) {
            return Promise.resolve({
                success: false,
                added: 0,
                failed: 0,
                errors: [{
                    index: -1,
                    message: 'Application data is not loaded yet.'
                }],
                message: 'Application data is not loaded yet. ' +
                    'Reload the page and try again.'
            });
        }

        if (!Array.isArray(candidates) || candidates.length === 0) {
            return Promise.resolve({
                success: true,
                added: 0,
                failed: 0,
                errors: []
            });
        }

        var added = 0;
        var failed = 0;
        var errors = [];

        // Sequential. One save at a time so the mutation pipeline
        // is never contended, and row order is preserved in the
        // error report.
        var chain = Promise.resolve();

        candidates.forEach(function(dto, index) {
            chain = chain.then(function() {
                return CharacterCRUD.save(dto)
                    .then(function(result) {
                        if (result && result.success) {
                            added++;
                        } else {
                            failed++;
                            errors.push({
                                index: index,
                                message:
                                    (result && result.message) ||
                                    'Save failed.'
                            });
                        }
                    })
                    .catch(function(err) {
                        failed++;
                        errors.push({
                            index: index,
                            message: (err && err.message)
                                ? err.message
                                : String(err)
                        });
                    });
            });
        });

        return chain.then(function() {
            return {
                success: failed === 0,
                added: added,
                failed: failed,
                errors: errors
            };
        });
    }

    function handleCharacterImport(file) {
        var CharacterCSV = deps.CharacterCSV;
        if (!CharacterCSV ||
            typeof CharacterCSV.importFromFile !== 'function') {
            notifyError('Character import not available');
            return;
        }

        // Import safety: without CharacterCRUD, there is no
        // entry point that validates the candidate list before it
        // reaches the store. Refuse rather than mutating the store
        // directly.
        var CharacterCRUD = window.CharacterCRUD || null;
        if (!CharacterCRUD ||
            typeof CharacterCRUD.save !== 'function') {
            notifyError(
                'Character import is not available. Reload the ' +
                'page and try again.'
            );
            return;
        }

        CharacterCSV.importFromFile(file)
            .then(function(result) {
                if (result.hasErrors()) {
                    var summary = result.getSummary();
                    var msg = 'Found ' + summary.errors +
                        ' error(s) in the file.\n\n';
                    var errors = result.getErrors(true);
                    for (var i = 0;
                         i < Math.min(errors.length, 5);
                         i++) {
                        var err = errors[i];
                        var rowInfo =
                            err.metadata && err.metadata.row
                                ? 'Row ' + err.metadata.row + ': '
                                : '';
                        msg += rowInfo + err.message + '\n';
                    }
                    if (errors.length > 5) {
                        msg += '\n... and ' + (errors.length - 5) +
                            ' more errors.';
                    }
                    if (!confirm(
                        msg + '\n\nContinue with valid rows?'
                    )) {
                        return;
                    }
                }

                if (!result.hasValid()) {
                    notifyWarning(
                        'No valid characters found to import.'
                    );
                    return;
                }

                var candidates = result.getValid();
                var summary = result.getSummary();

                var confirmMsg = 'Import ' + candidates.length +
                    ' character(s)?\n\n';
                confirmMsg += 'Valid rows: ' + summary.valid + '\n';
                if (summary.errors > 0) {
                    confirmMsg += 'Errors: ' + summary.errors +
                        ' (skipped)\n';
                }
                if (summary.warnings > 0) {
                    confirmMsg += 'Warnings: ' + summary.warnings;
                }

                if (!confirm(confirmMsg)) return;

                return importCharactersBatch(candidates);
            })
            .then(function(importResult) {
                if (!importResult) { return; }

                if (importResult.success) {
                    notifySuccess(
                        'Character import completed: ' +
                        importResult.added +
                        ' character' +
                        (importResult.added === 1 ? '' : 's') +
                        ' processed'
                    );
                    refreshUI();
                    return;
                }

                // Partial success. Report both the added count and
                // a pointer to the console for per-row failures.
                if (importResult.added > 0) {
                    console.warn(
                        '[Character import] ' +
                        importResult.failed +
                        ' row(s) failed. Errors:',
                        importResult.errors
                    );
                    notifyWarning(
                        'Imported ' + importResult.added +
                        ' character' +
                        (importResult.added === 1 ? '' : 's') +
                        '. ' + importResult.failed + ' row' +
                        (importResult.failed === 1 ? '' : 's') +
                        ' failed (see console).'
                    );
                    refreshUI();
                    return;
                }

                // Total failure.
                var firstMessage =
                    importResult.errors.length > 0
                        ? importResult.errors[0].message
                        : 'Unknown error';
                console.error(
                    '[Character import] All rows failed. Errors:',
                    importResult.errors
                );
                notifyError(
                    'Character import failed: ' + firstMessage
                );
            })
            .catch(function(err) {
                console.error('[Character import] threw:', err);
                notifyError('Import failed: ' + err.message);
            });
    }

    // ============================================================
    // HANDLERS - Mission CSV
    // ============================================================
    //
    // No bound controls today. Kept as public exports for a future
    // restore of the mission CSV buttons.

    function handleMissionExport() {
        var MissionCSV = deps.MissionCSV;
        if (!MissionCSV ||
            typeof MissionCSV.exportFromData !== 'function') {
            notifyError('Mission export not available');
            return;
        }

        try {
            var result = MissionCSV.exportFromData();
            if (result && result.message) {
                if (result.message === 'No missions to export.') {
                    notifyWarning(result.message);
                } else {
                    notifySuccess(result.message);
                    try {
                        if (deps.ActivityLog &&
                            typeof deps.ActivityLog.record ===
                                'function') {
                            deps.ActivityLog.record(
                                'Exported ' + result.count +
                                ' missions to CSV',
                                'export'
                            );
                        }
                    } catch (e) {
                        // Non-fatal
                    }
                }
            } else if (result && result.count !== undefined) {
                notifySuccess(
                    'Exported ' + result.count + ' missions'
                );
            } else {
                notifySuccess('Missions exported');
            }
        } catch (err) {
            notifyError('Export failed: ' + err.message);
        }
    }

    function handleMissionImport(file) {
        var MissionCSV = deps.MissionCSV;
        if (!MissionCSV ||
            typeof MissionCSV.importFromFile !== 'function') {
            notifyError('Mission import not available');
            return;
        }

        var MissionCore = window.MissionCore || null;
        if (!MissionCore ||
            typeof MissionCore.importMissions !== 'function') {
            // Import safety: see handleCharacterImport.
            notifyError(
                'Mission import is not available. Reload the ' +
                'page and try again.'
            );
            return;
        }

        MissionCSV.importFromFile(file)
            .then(function(result) {
                if (result.hasErrors()) {
                    var summary = result.getSummary();
                    var msg = 'Found ' + summary.errors +
                        ' error(s) in the file.\n\n';
                    var errors = result.getErrors(true);
                    for (var i = 0;
                         i < Math.min(errors.length, 5);
                         i++) {
                        var err = errors[i];
                        var rowInfo =
                            err.metadata && err.metadata.row
                                ? 'Row ' + err.metadata.row + ': '
                                : '';
                        msg += rowInfo + err.message + '\n';
                    }
                    if (errors.length > 5) {
                        msg += '\n... and ' + (errors.length - 5) +
                            ' more errors.';
                    }
                    if (!confirm(
                        msg + '\n\nContinue with valid rows?'
                    )) {
                        return;
                    }
                }

                if (!result.hasValid()) {
                    notifyWarning(
                        'No valid missions found to import.'
                    );
                    return;
                }

                var candidates = result.getValid();
                var summary = result.getSummary();

                var confirmMsg = 'Import ' + candidates.length +
                    ' mission(s)?\n\n';
                confirmMsg += 'Valid rows: ' + summary.valid + '\n';
                if (summary.errors > 0) {
                    confirmMsg += 'Errors: ' + summary.errors +
                        ' (skipped)\n';
                }
                if (summary.warnings > 0) {
                    confirmMsg += 'Warnings: ' + summary.warnings;
                }

                if (!confirm(confirmMsg)) return;

                return MissionCore.importMissions(candidates);
            })
            .then(function(importResult) {
                if (importResult &&
                    importResult.success !== false) {
                    var added = importResult.added ||
                        importResult.count || 0;
                    notifySuccess(
                        'Mission import completed: ' + added +
                        ' missions processed'
                    );
                    refreshUI();
                }
            })
            .catch(function(err) {
                notifyError('Import failed: ' + err.message);
            });
    }

    function handleMissionTemplate() {
        var MissionCSV = deps.MissionCSV;
        if (!MissionCSV ||
            typeof MissionCSV.exportTemplate !== 'function') {
            notifyError('Mission template not available');
            return;
        }

        try {
            var result = MissionCSV.exportTemplate();
            if (result && result.exported) {
                notifySuccess(
                    'Mission template downloaded: ' +
                    result.filename
                );
            } else {
                notifySuccess('Mission template downloaded');
            }
        } catch (err) {
            notifyError(
                'Template generation failed: ' + err.message
            );
        }
    }

    // ============================================================
    // HANDLERS - Graduates Export
    // ============================================================

    function getGraduatesExportPicker() {
        return window.GraduatesExportPicker || null;
    }

    function handleGraduatesJSONExport() {
        var Picker = getGraduatesExportPicker();
        if (!Picker || typeof Picker.openModal !== 'function') {
            notifyError('Graduates export not available');
            return;
        }
        try {
            Picker.openModal();
        } catch (err) {
            notifyError(
                'Graduates export failed: ' + err.message
            );
        }
    }

    function handleGraduatesCSVExport() {
        var Picker = getGraduatesExportPicker();
        if (!Picker || typeof Picker.openModal !== 'function') {
            notifyError('Graduates export not available');
            return;
        }
        try {
            Picker.openModal();
        } catch (err) {
            notifyError(
                'Graduates export failed: ' + err.message
            );
        }
    }

    // ============================================================
    // HANDLERS - Teams Export
    // ============================================================

    function getTeamExportPicker() {
        return window.TeamExportPicker || null;
    }

    function handleTeamsJSONExport() {
        var Picker = getTeamExportPicker();
        if (!Picker || typeof Picker.openModal !== 'function') {
            notifyError('Team export not available');
            return;
        }
        try {
            Picker.openModal();
        } catch (err) {
            notifyError('Team export failed: ' + err.message);
        }
    }

    function handleTeamsCSVExport() {
        var Picker = getTeamExportPicker();
        if (!Picker || typeof Picker.openModal !== 'function') {
            notifyError('Team export not available');
            return;
        }
        try {
            Picker.openModal();
        } catch (err) {
            notifyError('Team export failed: ' + err.message);
        }
    }

    // ============================================================
    // LOCAL DATABASE BACKUPS
    // ============================================================

    function openBackupsModal() {
        var db = window.db;
        var Modal = window.Modal;
        if (!db || typeof db.listBackups !== 'function' ||
            typeof db.createBackup !== 'function' ||
            typeof db.restoreBackup !== 'function' ||
            !Modal || typeof Modal.createModal !== 'function') {
            notifyError('Backup and recovery tools are not available. Reload the page and try again.');
            return;
        }

        var modal = Modal.createModal('backups-modal');
        var content = document.createElement('section');
        content.className = 'modal-content wide';
        content.setAttribute('aria-labelledby', 'backups-modal-title');

        var header = document.createElement('div');
        header.className = 'modal-header';
        var title = document.createElement('h3');
        title.id = 'backups-modal-title';
        title.textContent = 'Database backups';
        var close = document.createElement('button');
        close.type = 'button';
        close.className = 'close-modal';
        close.textContent = '×';
        close.setAttribute('aria-label', 'Close backups');
        header.appendChild(title);
        header.appendChild(close);

        var body = document.createElement('div');
        body.className = 'modal-body backups-body';
        var description = document.createElement('p');
        description.className = 'text-dim';
        description.textContent = 'Snapshots are stored in this browser on this device. They are not uploaded or synced. Export a JSON file as an additional off-device copy.';
        var actions = document.createElement('div');
        actions.className = 'form-actions';
        var create = document.createElement('button');
        create.type = 'button';
        create.className = 'primary';
        create.textContent = 'Create backup now';
        actions.appendChild(create);
        var status = document.createElement('p');
        status.className = 'backups-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        var list = document.createElement('div');
        list.className = 'backups-list';
        body.appendChild(description);
        body.appendChild(actions);
        body.appendChild(status);
        body.appendChild(list);
        content.appendChild(header);
        content.appendChild(body);
        modal.appendChild(content);
        document.body.appendChild(modal);

        function closeModal() { Modal.closeModal(modal); }
        close.addEventListener('click', closeModal);
        Modal.modalSetup(modal, closeModal);

        function renderBackups(backups) {
            while (list.firstChild) list.removeChild(list.firstChild);
            if (!backups.length) {
                var empty = document.createElement('p');
                empty.className = 'empty-state';
                empty.textContent = 'No local backups yet. Create one before making major changes.';
                list.appendChild(empty);
                return;
            }
            backups.forEach(function(backup) {
                var item = document.createElement('article');
                item.className = 'backup-item';
                var info = document.createElement('div');
                var date = document.createElement('strong');
                var parsed = backup.createdAt ? new Date(backup.createdAt) : null;
                date.textContent = parsed && !isNaN(parsed.getTime())
                    ? parsed.toLocaleString()
                    : 'Date unavailable';
                var meta = document.createElement('small');
                meta.textContent = 'Data version: ' + (backup.dataVersion || 'unknown');
                info.appendChild(date);
                info.appendChild(meta);
                var restore = document.createElement('button');
                restore.type = 'button';
                restore.className = 'small';
                restore.textContent = 'Restore';
                restore.addEventListener('click', function() {
                    var when = date.textContent;
                    if (!confirm('Restore the database snapshot from ' + when + '?\n\nYour current database will first be saved as a pre-restore backup. The application will reload after restoration.')) return;
                    restore.disabled = true;
                    status.textContent = 'Restoring backup…';
                    db.restoreBackup(backup.id).then(function() {
                        status.textContent = 'Backup restored. Reloading…';
                        window.location.reload();
                    }).catch(function(err) {
                        restore.disabled = false;
                        status.textContent = 'Restore failed: ' + err.message;
                        notifyError('Backup restore failed: ' + err.message);
                    });
                });
                item.appendChild(info);
                item.appendChild(restore);
                list.appendChild(item);
            });
        }

        function loadBackups() {
            status.textContent = 'Loading backups…';
            db.listBackups().then(function(backups) {
                renderBackups(backups);
                status.textContent = backups.length + ' local backup(s) found.';
            }).catch(function(err) {
                status.textContent = 'Could not load backups: ' + err.message;
            });
        }

        create.addEventListener('click', function() {
            create.disabled = true;
            status.textContent = 'Saving current data and creating backup…';
            db.createBackup().then(function(result) {
                status.textContent = 'Backup created successfully.';
                notifySuccess('Local database backup created.');
                loadBackups();
            }).catch(function(err) {
                status.textContent = 'Backup failed: ' + err.message;
                notifyError('Could not create backup: ' + err.message);
            }).then(function() {
                create.disabled = false;
            });
        });

        Modal.showModal(modal);
        loadBackups();
    }

    // ============================================================
    // INITIALIZATION
    // ============================================================
    //
    // ONLY the JSON controls and the character CSV IMPORT control
    // are bound here. The character EXPORT and FILLERS controls
    // are bound by character-events.js because they live in the
    // character page's re-rendered header.
    //
    // See the ACTIVE SURFACE note in the file header.

    function init() {
        if (_initialized) return;
        _initialized = true;

        if (!deps.ExportUtils) {
            console.warn(
                '[ImportExportUI] ExportUtils not available - ' +
                'exports will not work'
            );
        }
        if (!deps.NotificationSystem) {
            console.warn(
                '[ImportExportUI] NotificationSystem not ' +
                'available - notifications will fallback to ' +
                'console'
            );
        }

        // ---- JSON Backup ----
        bindButton('export-json-btn', handleJSONExport);
        bindButton('manage-backups-btn', openBackupsModal);
        bindButton('import-json-btn', function() {
            triggerFileInput('json-file-input');
        });
        bindFileInput('json-file-input', handleJSONImport);

        // ---- Graduates Export ----
        bindButton(
            'export-graduates-json-btn',
            handleGraduatesJSONExport
        );

        // ---- Character CSV import ----
        //
        // The import button lives in the character page header.
        // It is mounted by characters/index.js and never
        // re-rendered, so binding it here is safe.
        bindButton('import-characters-csv-btn', function() {
            triggerFileInput('characters-csv-file-input');
        });
        bindFileInput(
            'characters-csv-file-input',
            handleCharacterImport
        );
    }

    // ============================================================
    // DESTROY / CLEANUP
    // ============================================================

    function destroy() {
        _initialized = false;
        _handlers = {};
    }

    // ============================================================
    // LIFECYCLE
    // ============================================================

    function tryInit() {
        if (document.readyState === 'complete' ||
            document.readyState === 'interactive') {
            init();
        } else {
            document.addEventListener('DOMContentLoaded', init);
        }
    }

    // ============================================================
    // EXPOSE
    // ============================================================

    window.ImportExportUI = {
        init: init,
        destroy: destroy,

        // Handlers (exposed for testing and programmatic use)
        handleJSONExport: handleJSONExport,
        openBackupsModal: openBackupsModal,
        handleJSONImport: handleJSONImport,
        handleCharacterImport: handleCharacterImport,
        importCharactersBatch: importCharactersBatch,
        handleMissionExport: handleMissionExport,
        handleMissionImport: handleMissionImport,
        handleMissionTemplate: handleMissionTemplate,
        handleGraduatesJSONExport: handleGraduatesJSONExport,
        handleGraduatesCSVExport: handleGraduatesCSVExport,
        handleTeamsJSONExport: handleTeamsJSONExport,
        handleTeamsCSVExport: handleTeamsCSVExport,

        // Utilities
        bindButton: bindButton,
        bindFileInput: bindFileInput,
        triggerFileInput: triggerFileInput,
        refreshUI: refreshUI,
        notify: notify
    };

    // ============================================================
    // AUTO-INIT
    // ============================================================

    tryInit();

    document.addEventListener('dataReady', function() {
        if (!_initialized) {
            init();
        }
    });

})();
