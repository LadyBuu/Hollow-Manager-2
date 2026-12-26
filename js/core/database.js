/**
 * js/core/database.js - IndexedDB Operations
 * Path: js/core/database.js
 *
 * DATA_VERSION: 36
 *
 * Migrations run in sequence from the stored `_dataVersion` up to
 * DATA_VERSION. Each migration function documents its own purpose,
 * retired fields, and any data loss it accepts. After migrations,
 * normaliseDataStructure() applies shape guards.
 *
 * STORES:
 *   appData (keyPath: id) — holds 'mainData' (the whole app state)
 *   and 'mainData_backup_pre_v<n>' (raw pre-migration snapshots).
 *
 * EXPOSES (window.db, frozen):
 *   openDatabase, ensureDatabaseReady, loadData, saveData,
 *   getEmptyData, getDefaultMagicProficiencies, autoLoadData,
 *   createSafeCopy, getDatabaseStatus, isDatabaseReady,
 *   getLoadError, deleteDatabase, forceReset
 *
 * ALSO EXPOSES:
 *   window.loadData, window.saveData,
 *   window.getEmptyData, window.getDefaultMagicProficiencies
 *
 * SIDE EFFECTS:
 *   - Assigns window.data once loadData resolves.
 *   - Auto-runs ensureDatabaseReady() then autoLoadData() on load.
 *   - Dispatches 'dataReady' (once) and 'dataSaveFailed' on window.
 *
 * VERSION MISMATCH POLICY:
 *   If IndexedDB reports a stored database at a higher DB_VERSION
 *   than this build requests, this module refuses to open and
 *   surfaces the failure. Call window.db.forceReset() from the
 *   console to delete the database and start fresh. Data is not
 *   wiped automatically.
 *
 * MIGRATION DEPENDENCIES:
 *   v17 (TournamentSchema), v18 (IdUtils), v23 (TournamentSchema +
 *   IdUtils + TeamConstants), v26 (CalendarValidation), v34
 *   (TeamConstants) require their module to be present. If missing,
 *   the migration throws and _dataVersion does not advance, so the
 *   migration runs on a later load once the module is available.
 *
 * CLONE DEPENDENCIES:
 *   deepClone delegates to ObjectUtils.deepClone. If ObjectUtils is
 *   unavailable, a local structuredClone wrapper is used, and a
 *   warning is emitted. There is NO JSON fallback. Data that
 *   structuredClone cannot handle fails loudly rather than being
 *   silently corrupted.
 *
 * SOFT DEPENDENCIES:
 *   structuredClone (required); ObjectUtils (preferred);
 *   ValidationUtils (preferred; used by v33).
 */

(function() {
    'use strict';

    var DB_NAME = 'HollowBladesDB';
    var DB_VERSION = 1;
    var DATA_VERSION = 36;
    var STORE_NAME = 'appData';
    var BACKUP_KEY_PREFIX = 'mainData_backup_pre_v';

    var _indexedDB = null;
    var _data = null;
    var _dbOpenPromise = null;
    var _dbInitPromise = null;
    var _loadPromise = null;
    var _dataReadyDispatched = false;
    var _dbStatus = 'uninitialized';
    var _loadError = null;

    var _isSaving = false;
    var _saveWaiters = [];

    // ============================================================
    // DEPENDENCY WARNINGS (non-fatal)
    // ============================================================

    var _warnedAboutObjectUtils = false;
    var _warnedAboutValidationUtils = false;

    function warnMissingObjectUtils() {
        if (_warnedAboutObjectUtils) return;
        _warnedAboutObjectUtils = true;
        if (typeof console !== 'undefined' && console.warn) {
            console.warn(
                '[Database] ObjectUtils.deepClone is not available. ' +
                'Using a local structuredClone wrapper. Load object-utils.js ' +
                'before database.js to remove this fallback.'
            );
        }
    }

    function warnMissingValidationUtils() {
        if (_warnedAboutValidationUtils) return;
        _warnedAboutValidationUtils = true;
        if (typeof console !== 'undefined' && console.warn) {
            console.warn(
                '[Database] ValidationUtils.parseStrictPositiveInteger is ' +
                'not available. v33 will use a local equivalent. Load ' +
                'validation-utils.js before database.js to remove this ' +
                'fallback.'
            );
        }
    }

    // ============================================================
    // DEFAULT FACTORIES
    // ============================================================

    function getDefaultMagicProficiencies() {
        var types = ['earth','water','fire','air','metal','wood',
                     'blood','bone','mind','morphic','life','death',
                     'space','time','dimension','void','reality','transference'];
        var proficiencies = {};
        types.forEach(function(key) { proficiencies[key] = 0; });
        return proficiencies;
    }

    function getDefaultSocialData() {
        return {
            relationships: [],
            relationshipTypes: [
                { id: 'familial', label: 'Familial', color: '#8cbb3a' },
                { id: 'professional', label: 'Professional', color: '#c9a24b' },
                { id: 'romantic', label: 'Romantic', color: '#c1453c' },
                { id: 'friendship', label: 'Friendship', color: '#4a9bc7' },
                { id: 'mentor', label: 'Mentor', color: '#9b59b6', directional: true },
                { id: 'rivalry', label: 'Rivalry', color: '#e67e22' },
                { id: 'alliance', label: 'Alliance', color: '#27ae60' },
                { id: 'other', label: 'Other', color: '#7f8c8d' }
            ],
            nextId: 1
        };
    }

    function getDefaultCurriculumData() {
        return {
            disciplines: [],
            restDays: {},
            examDays: {},
            grades: {},
            rankings: {},
            currentWeek: 1,
            classInstructors: {},
            classLabels: {},
            classGroupLabels: {},
            classDurations: {},
            classLocations: {},
            instructorClasses: {},
            instructorTemplates: {},
            instructorBlocks: {},
            instructorGroups: {},
            disciplineGroups: {},
            autoGroups: {}
        };
    }

    function getDefaultStatsConfig() {
        return {
            classes: [
                { id: 'warrior', label: 'Warrior', icon: '\u2020', primaryStats: ['str', 'con'], secondaryStats: ['dex'], statWeights: { str: 0.4, con: 0.3, dex: 0.2, wis: 0.1 }, minStats: { str: 13, con: 12 } },
                { id: 'skirmisher', label: 'Skirmisher', icon: '\u27b6', primaryStats: ['dex', 'wis'], secondaryStats: ['con', 'str'], statWeights: { dex: 0.35, wis: 0.25, con: 0.2, str: 0.15, int: 0.05 }, minStats: { dex: 13, wis: 12 } },
                { id: 'protector', label: 'Protector', icon: '\u25c8', primaryStats: ['str', 'con'], secondaryStats: ['wis', 'cha'], statWeights: { str: 0.3, con: 0.3, wis: 0.2, cha: 0.15, dex: 0.05 }, minStats: { str: 13, con: 12 } },
                { id: 'sage', label: 'Sage', icon: '\u25a4', primaryStats: ['int', 'wis'], secondaryStats: ['con', 'dex'], statWeights: { int: 0.35, wis: 0.25, con: 0.2, dex: 0.15, cha: 0.05 }, minStats: { int: 13, wis: 12 } },
                { id: 'mystic', label: 'Mystic', icon: '\u2727', primaryStats: ['wis', 'cha'], secondaryStats: ['con', 'int'], statWeights: { wis: 0.35, cha: 0.25, con: 0.2, int: 0.15, dex: 0.05 }, minStats: { wis: 13, cha: 12 } },
                { id: 'stalker', label: 'Stalker', icon: '\u2020', primaryStats: ['dex', 'int'], secondaryStats: ['cha', 'wis'], statWeights: { dex: 0.35, int: 0.25, cha: 0.2, wis: 0.15, str: 0.05 }, minStats: { dex: 13, int: 12 } },
                { id: 'spellblade', label: 'Spellblade', icon: '\u2301', primaryStats: ['str', 'int'], secondaryStats: ['dex', 'con'], statWeights: { str: 0.3, int: 0.3, dex: 0.2, con: 0.15, wis: 0.05 }, minStats: { str: 13, int: 12 } },
                { id: 'channeler', label: 'Channeler', icon: '\u2727', primaryStats: ['cha', 'con'], secondaryStats: ['dex', 'int'], statWeights: { cha: 0.35, con: 0.25, dex: 0.2, int: 0.15, wis: 0.05 }, minStats: { cha: 13, con: 12 } },
                { id: 'warden', label: 'Warden', icon: '\u2020', primaryStats: ['str', 'wis'], secondaryStats: ['con', 'dex'], statWeights: { str: 0.3, wis: 0.25, con: 0.2, dex: 0.2, cha: 0.05 }, minStats: { str: 13, wis: 12 } },
                { id: 'adept', label: 'Adept', icon: '\u2727', primaryStats: ['dex', 'wis'], secondaryStats: ['con', 'str'], statWeights: { dex: 0.3, wis: 0.3, con: 0.2, str: 0.15, int: 0.05 }, minStats: { dex: 13, wis: 13 } },
                { id: 'artificer', label: 'Artificer', icon: '\u2731', primaryStats: ['int', 'dex'], secondaryStats: ['con', 'wis'], statWeights: { int: 0.35, dex: 0.25, con: 0.2, wis: 0.15, cha: 0.05 }, minStats: { int: 13, dex: 12 } },
                { id: 'occultist', label: 'Occultist', icon: '\u2727', primaryStats: ['int', 'cha'], secondaryStats: ['con', 'dex'], statWeights: { int: 0.3, cha: 0.3, con: 0.2, dex: 0.15, wis: 0.05 }, minStats: { int: 13, cha: 13 } },
                { id: 'blade_dancer', label: 'Blade Dancer', icon: '\u2020', primaryStats: ['dex', 'cha'], secondaryStats: ['str', 'con'], statWeights: { dex: 0.35, cha: 0.25, str: 0.2, con: 0.15, wis: 0.05 }, minStats: { dex: 13, cha: 12 } },
                { id: 'elementalist', label: 'Elementalist', icon: '\u2727', primaryStats: ['int', 'wis'], secondaryStats: ['con', 'dex'], statWeights: { int: 0.35, wis: 0.25, con: 0.2, dex: 0.15, cha: 0.05 }, minStats: { int: 13, wis: 12 } },
                { id: 'sentinel', label: 'Sentinel', icon: '\u25c8', primaryStats: ['str', 'con'], secondaryStats: ['wis', 'dex'], statWeights: { str: 0.3, con: 0.3, wis: 0.2, dex: 0.15, cha: 0.05 }, minStats: { str: 13, con: 12 } }
            ]
        };
    }

    function getDefaultAcademyData() {
        return {
            graduatingClasses: {},
            grades: {},
            rankings: {},
            weeklyTeams: {},
            enrolments: {},
            socialScores: {},
            settings: {},
            classDisciplines: {},
            teachingGroups: {},
            teachingGroupSequences: {},
            teachingSessions: {}
        };
    }

    function getEmptyData() {
        return {
            _dataVersion: DATA_VERSION,
            characters: [],
            parentChildEdges: [],
            teams: [],
            departments: [],
            tournaments: [],
            missions: [],
            activities: [],
            classes: [],
            locations: [],
            currentYear: new Date().getFullYear(),
            currentWeek: 1,
            curriculum: getDefaultCurriculumData(),
            social: getDefaultSocialData(),
            statsConfig: getDefaultStatsConfig(),
            academy: getDefaultAcademyData()
        };
    }

    // ============================================================
    // DEEP MERGE HELPERS
    // ============================================================

    function deepMergeDefaults(target, defaults) {
        if (!target || typeof target !== 'object' || Array.isArray(target)) {
            if (target === undefined) {
                return { merged: defaults, changed: true };
            }
            return { merged: target, changed: false };
        }
        if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) {
            return { merged: target, changed: false };
        }

        var result = {};
        var changed = false;
        var keys = Object.keys(defaults);

        keys.forEach(function(key) {
            if (target[key] === undefined) {
                result[key] = deepClone(defaults[key]);
                changed = true;
            } else if (
                target[key] &&
                typeof target[key] === 'object' &&
                !Array.isArray(target[key]) &&
                defaults[key] &&
                typeof defaults[key] === 'object' &&
                !Array.isArray(defaults[key])
            ) {
                var nested = deepMergeDefaults(target[key], defaults[key]);
                result[key] = nested.merged;
                if (nested.changed) { changed = true; }
            } else {
                result[key] = target[key];
            }
        });

        Object.keys(target).forEach(function(key) {
            if (result[key] === undefined) {
                result[key] = target[key];
            }
        });

        return { merged: result, changed: changed };
    }

    // ============================================================
    // DEEP CLONE
    // ============================================================

    function deepClone(value) {
        if (value === null || typeof value !== 'object') {
            return value;
        }

        var ObjectUtils = window.ObjectUtils;
        if (ObjectUtils && typeof ObjectUtils.deepClone === 'function') {
            return ObjectUtils.deepClone(value);
        }

        warnMissingObjectUtils();

        if (typeof structuredClone !== 'function') {
            throw new Error(
                'Database: cannot clone value. structuredClone is not ' +
                'available and ObjectUtils.deepClone is missing.'
            );
        }

        var cloned = structuredClone(value);
        if (cloned === value) {
            throw new Error(
                'Database: structuredClone returned the input reference. ' +
                'This violates the read safety contract.'
            );
        }
        return cloned;
    }

    // ============================================================
    // IDEMPOTENT MIGRATION-INTERNAL HELPERS
    // ============================================================

    function parseStrictPositiveInteger(value) {
        var VU = window.ValidationUtils;
        if (VU && typeof VU.parseStrictPositiveInteger === 'function') {
            return VU.parseStrictPositiveInteger(value);
        }

        warnMissingValidationUtils();

        if (value === undefined || value === null || value === '') {
            return null;
        }

        if (typeof value === 'number') {
            if (Number.isSafeInteger(value) && value >= 1) {
                return value;
            }
            return null;
        }

        if (typeof value !== 'string') {
            return null;
        }

        var str = value.trim();
        if (str === '' || !/^\d+$/.test(str)) {
            return null;
        }

        var parsed = Number(str);
        if (!Number.isSafeInteger(parsed) || parsed < 1) {
            return null;
        }

        return parsed;
    }

    // ============================================================
    // DATABASE DELETION
    // ============================================================

    function deleteDatabase() {
        return new Promise(function(resolve, reject) {
            try {
                var request = indexedDB.deleteDatabase(DB_NAME);

                request.onsuccess = function() { resolve(); };

                request.onerror = function(event) {
                    var error = event.target.error || new Error('Delete failed');
                    console.error('[Database] Failed to delete database:', error);
                    reject(error);
                };

                request.onblocked = function() {
                    var error = new Error(
                        'Database deletion blocked. Another tab may have the database open. ' +
                        'Please close other tabs and retry.'
                    );
                    console.error('[Database]', error.message);
                    reject(error);
                };
            } catch (err) {
                reject(err);
            }
        });
    }

    /**
     * Persist the current state, then create a recoverable manual snapshot.
     * The backup is stored separately and does not replace mainData.
     */
    function createBackup() {
        return saveData().then(function() {
            return new Promise(function(resolve, reject) {
                if (!_indexedDB || _dbStatus !== 'ready') {
                    reject(new Error('Database not available'));
                    return;
                }
                var backupId = 'mainData_backup_manual_' + Date.now() + '_' +
                    Math.random().toString(36).slice(2, 8);
                try {
                    var tx = _indexedDB.transaction([STORE_NAME], 'readwrite');
                    var store = tx.objectStore(STORE_NAME);
                    var request = store.get('mainData');
                    var backupRecord = null;

                    request.onsuccess = function() {
                        if (!request.result || !request.result.data) {
                            try { tx.abort(); } catch (abortError) {}
                            return;
                        }
                        backupRecord = {
                            id: backupId,
                            data: createSafeCopy(request.result.data),
                            createdAt: new Date().toISOString(),
                            dataVersion: request.result.data._dataVersion || null
                        };
                        store.put(backupRecord);
                    };
                    request.onerror = function(event) {
                        reject(event.target.error || new Error('Could not read current data for backup'));
                        try { tx.abort(); } catch (abortError) {}
                    };
                    tx.oncomplete = function() {
                        if (backupRecord) {
                            resolve({
                                id: backupRecord.id,
                                createdAt: backupRecord.createdAt,
                                dataVersion: backupRecord.dataVersion
                            });
                        } else {
                            reject(new Error('Current database data was not available for backup'));
                        }
                    };
                    tx.onerror = function(event) {
                        reject(event.target.error || new Error('Backup transaction failed'));
                    };
                    tx.onabort = function(event) {
                        reject(event.target.error || new Error('Backup transaction aborted'));
                    };
                } catch (err) {
                    reject(err);
                }
            });
        });
    }

    /**
     * List recoverable database snapshots without exposing their data.
     * Includes pre-migration and pre-restore backups.
     */
    function listBackups() {
        return new Promise(function(resolve, reject) {
            if (!_indexedDB || _dbStatus !== 'ready') {
                reject(new Error('Database not available'));
                return;
            }
            try {
                var tx = _indexedDB.transaction([STORE_NAME], 'readonly');
                var store = tx.objectStore(STORE_NAME);
                var request = store.openCursor();
                var backups = [];

                request.onsuccess = function() {
                    var cursor = request.result;
                    if (!cursor) return;
                    var record = cursor.value;
                    if (record && typeof record.id === 'string' &&
                        record.id.indexOf('mainData_backup_') === 0) {
                        backups.push({
                            id: record.id,
                            createdAt: record.createdAt || null,
                            dataVersion: record.dataVersion ||
                                (record.data && record.data._dataVersion) || null
                        });
                    }
                    cursor.continue();
                };
                request.onerror = function(event) {
                    reject(event.target.error || new Error('Could not read database backups'));
                };
                tx.oncomplete = function() {
                    backups.sort(function(a, b) {
                        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
                    });
                    resolve(backups);
                };
                tx.onerror = function(event) {
                    reject(event.target.error || new Error('Could not list database backups'));
                };
                tx.onabort = function(event) {
                    reject(event.target.error || new Error('Backup listing transaction aborted'));
                };
            } catch (err) {
                reject(err);
            }
        });
    }

    /**
     * Restore a stored snapshot atomically. The current main record is
     * copied to a pre-restore backup in the same transaction before the
     * restored candidate replaces it. The source backup is never modified.
     */
    function restoreBackup(backupId) {
        return new Promise(function(resolve, reject) {
            if (!_indexedDB || _dbStatus !== 'ready') {
                reject(new Error('Database not available'));
                return;
            }
            if (typeof backupId !== 'string' ||
                backupId.indexOf('mainData_backup_') !== 0) {
                reject(new Error('Invalid backup identifier'));
                return;
            }

            var settled = false;
            var restoredData = null;
            var returnedData = null;
            function fail(error, tx) {
                if (settled) return;
                settled = true;
                try { if (tx) tx.abort(); } catch (abortError) {}
                reject(error instanceof Error ? error : new Error('Backup restoration failed'));
            }

            try {
                var tx = _indexedDB.transaction([STORE_NAME], 'readwrite');
                var store = tx.objectStore(STORE_NAME);
                var backupRequest = store.get(backupId);
                var currentRequest = store.get('mainData');
                var backupReady = false;
                var currentReady = false;
                var writesStarted = false;
                var backupRecord = null;
                var currentRecord = null;

                function prepareRestore() {
                    if (!backupReady || !currentReady || writesStarted) return;
                    writesStarted = true;

                    if (!backupRecord || !backupRecord.data ||
                        typeof backupRecord.data !== 'object' ||
                        Array.isArray(backupRecord.data)) {
                        fail(new Error('The selected backup is missing or contains invalid data.'), tx);
                        return;
                    }

                    try {
                        restoredData = createSafeCopy(backupRecord.data);
                        migrateData(restoredData);
                        normaliseDataStructure(restoredData);
                        restoredData._dataVersion = DATA_VERSION;
                        returnedData = createSafeCopy(restoredData);

                        if (currentRecord && currentRecord.data) {
                            var rollbackId = BACKUP_KEY_PREFIX + 'restore_' + Date.now();
                            store.put({
                                id: rollbackId,
                                data: currentRecord.data,
                                createdAt: new Date().toISOString(),
                                dataVersion: currentRecord.data._dataVersion || null
                            });
                        }

                        store.put({
                            id: 'mainData',
                            data: restoredData,
                            updatedAt: new Date().toISOString()
                        });
                    } catch (err) {
                        fail(err, tx);
                    }
                }

                backupRequest.onsuccess = function() {
                    backupRecord = backupRequest.result || null;
                    backupReady = true;
                    prepareRestore();
                };
                currentRequest.onsuccess = function() {
                    currentRecord = currentRequest.result || null;
                    currentReady = true;
                    prepareRestore();
                };
                backupRequest.onerror = function(event) {
                    fail(event.target.error || new Error('Could not read selected backup'), tx);
                };
                currentRequest.onerror = function(event) {
                    fail(event.target.error || new Error('Could not read current database data'), tx);
                };

                tx.oncomplete = function() {
                    if (settled) return;
                    settled = true;
                    _data = restoredData;
                    window.data = restoredData;
                    _loadPromise = null;
                    resolve(returnedData);
                };
                tx.onerror = function(event) {
                    fail(event.target.error || new Error('Backup restoration transaction failed'), null);
                };
                tx.onabort = function(event) {
                    fail(event.target.error || new Error('Backup restoration transaction aborted'), null);
                };
            } catch (err) {
                fail(err, null);
            }
        });
    }

    function forceReset() {
        console.warn(
            '[Database] forceReset() called. This deletes HollowBladesDB ' +
            'and all application data. A page reload is required afterward.'
        );

        _indexedDB = null;
        _dbOpenPromise = null;
        _dbInitPromise = null;
        _loadPromise = null;
        _dbStatus = 'uninitialized';

        return deleteDatabase();
    }

    // ============================================================
    // DATABASE OPENING
    // ============================================================

    function openDatabase() {
        if (_indexedDB && _dbStatus === 'ready') {
            return Promise.resolve(_indexedDB);
        }
        if (_dbOpenPromise) {
            return _dbOpenPromise;
        }

        _dbOpenPromise = new Promise(function(resolve, reject) {
            try {
                var request = indexedDB.open(DB_NAME, DB_VERSION);

                request.onerror = function(event) {
                    var error = event.target.error;
                    _dbOpenPromise = null;

                    if (error && error.name === 'VersionError') {
                        _dbStatus = 'version-mismatch';

                        var mismatchError = new Error(
                            'Database version mismatch: the stored database ' +
                            'is newer than this build expects. Data has NOT ' +
                            'been deleted. To reset manually, run ' +
                            'window.db.forceReset() from the console and ' +
                            'reload the page.'
                        );
                        mismatchError.name = 'VersionMismatchError';
                        mismatchError.original = error;

                        console.error('[Database]', mismatchError.message);
                        reject(mismatchError);
                        return;
                    }

                    _dbStatus = 'failed';
                    reject(error);
                };

                request.onblocked = function() {
                    console.warn(
                        '[Database] IndexedDB open blocked. ' +
                        'Another tab may have the database open with a different version. ' +
                        'Please close other tabs and retry.'
                    );
                };

                request.onsuccess = function(event) {
                    _indexedDB = event.target.result;
                    _dbOpenPromise = null;
                    _dbStatus = 'ready';

                    _indexedDB.onversionchange = function() {
                        if (_indexedDB) {
                            _indexedDB.close();
                            _indexedDB = null;
                        }
                        _dbInitPromise = null;
                        _dbOpenPromise = null;
                        _dbStatus = 'uninitialized';

                        console.warn(
                            '[Database] Connection closed by a version change ' +
                            'in another tab. Reload the page to continue.'
                        );
                    };

                    _indexedDB.onclose = function() {
                        _indexedDB = null;
                        _dbInitPromise = null;
                        _dbOpenPromise = null;
                        _dbStatus = 'uninitialized';
                    };

                    _indexedDB.onerror = function(event) {
                        console.error('IndexedDB connection error:', event.target.error);
                        _dispatchSaveFailure(event.target.error);
                    };

                    resolve(_indexedDB);
                };

                request.onupgradeneeded = function(event) {
                    var database = event.target.result;
                    if (!database.objectStoreNames.contains(STORE_NAME)) {
                        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
                    }
                };
            } catch (err) {
                _dbOpenPromise = null;
                _dbStatus = 'failed';
                reject(err);
            }
        });

        return _dbOpenPromise;
    }

    // ============================================================
    // DATABASE STATUS
    // ============================================================

    function getDatabaseStatus() { return _dbStatus; }
    function isDatabaseReady() { return _dbStatus === 'ready' && _indexedDB !== null; }
    function getLoadError() { return _loadError; }

    function ensureDatabaseReady() {
        if (_dbInitPromise) { return _dbInitPromise; }

        _dbStatus = 'initializing';
        _dbInitPromise = openDatabase()
            .then(function(result) {
                if (result) {
                    _indexedDB = result;
                    _dbStatus = 'ready';
                }
                return _indexedDB;
            })
            .catch(function(err) {
                _dbStatus = (err && err.name === 'VersionMismatchError')
                    ? 'version-mismatch'
                    : 'failed';
                _dbInitPromise = null;
                throw err;
            });

        return _dbInitPromise;
    }

    // ============================================================
    // MIGRATION DEPENDENCY GUARDS
    // ============================================================

    function requireModule(name, methods) {
        var mod = window[name];
        if (!mod) {
            throw new Error(
                '[Database] Migration requires window.' + name +
                ' but it is not loaded. Version was not advanced.'
            );
        }
        for (var i = 0; i < methods.length; i++) {
            if (typeof mod[methods[i]] !== 'function') {
                throw new Error(
                    '[Database] window.' + name + '.' + methods[i] +
                    ' is required but missing. Version was not advanced.'
                );
            }
        }
        return mod;
    }

    // ============================================================
    // PRE-MIGRATION BACKUP
    // ============================================================

    function writePreMigrationBackup(originalVersion, rawData) {
        return new Promise(function(resolve) {
            if (!_indexedDB || _dbStatus !== 'ready') {
                resolve(false);
                return;
            }

            var key = BACKUP_KEY_PREFIX + originalVersion;
            var settled = false;
            function finish(success) {
                if (settled) return;
                settled = true;
                resolve(success);
            }

            try {
                var tx = _indexedDB.transaction([STORE_NAME], 'readwrite');
                var store = tx.objectStore(STORE_NAME);

                tx.oncomplete = function() {
                    finish(true);
                };
                tx.onerror = function() {
                    finish(false);
                };
                tx.onabort = function() {
                    finish(false);
                };

                var getReq = store.get(key);
                getReq.onsuccess = function() {
                    if (getReq.result) {
                        // The existing backup is safe only once this
                        // transaction itself has completed successfully.
                        return;
                    }

                    try {
                        var putReq = store.put({
                            id: key,
                            data: rawData,
                            createdAt: new Date().toISOString(),
                            dataVersion: originalVersion
                        });
                        putReq.onerror = function() {
                            finish(false);
                        };
                        console.log(
                            '[Database] Pre-migration backup written: ' + key
                        );
                    } catch (e) {
                        console.warn(
                            '[Database] Pre-migration backup failed:', e
                        );
                        finish(false);
                        try { tx.abort(); } catch (abortErr) {}
                    }
                };
                getReq.onerror = function() {
                    finish(false);
                    try { tx.abort(); } catch (abortErr) {}
                };
            } catch (e) {
                console.warn('[Database] Pre-migration backup threw:', e);
                finish(false);
            }
        });
    }

    // ============================================================
    // DATA MIGRATION
    // ============================================================

    function migrateData(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('Invalid database data format');
        }

        if (!Array.isArray(data.characters)) data.characters = [];
        if (!Array.isArray(data.teams)) data.teams = [];
        if (!Array.isArray(data.departments)) data.departments = [];
        if (!Array.isArray(data.tournaments)) data.tournaments = [];
        if (!Array.isArray(data.missions)) data.missions = [];

        if (
            typeof data._dataVersion !== 'number' ||
            !Number.isFinite(data._dataVersion) ||
            !Number.isInteger(data._dataVersion) ||
            data._dataVersion < 1
        ) {
            data._dataVersion = 1;
        }

        if (data._dataVersion > DATA_VERSION) {
            throw new Error(
                'Data version ' + data._dataVersion +
                ' is newer than supported version ' + DATA_VERSION
            );
        }

        var originalVersion = data._dataVersion;

        while (data._dataVersion < DATA_VERSION) {
            var currentVersion = data._dataVersion;
            switch (currentVersion) {
                case 1: migrateToVersion2(data); break;
                case 2: migrateToVersion3(data); break;
                case 3: migrateToVersion4(data); break;
                case 4: migrateToVersion5(data); break;
                case 5: migrateToVersion6(data); break;
                case 6: migrateToVersion7(data); break;
                case 7: migrateToVersion8(data); break;
                case 8: migrateToVersion9(data); break;
                case 9: migrateToVersion10(data); break;
                case 10: migrateToVersion11(data); break;
                case 11: migrateToVersion12(data); break;
                case 12: migrateToVersion13(data); break;
                case 13: migrateToVersion14(data); break;
                case 14: migrateToVersion15(data); break;
                case 15: migrateToVersion16(data); break;
                case 16: migrateToVersion17(data); break;
                case 17: migrateToVersion18(data); break;
                case 18: migrateToVersion19(data); break;
                case 19: migrateToVersion20(data); break;
                case 20: migrateToVersion21(data); break;
                case 21: migrateToVersion22(data); break;
                case 22: migrateToVersion23(data); break;
                case 23: migrateToVersion24(data); break;
                case 24: migrateToVersion25(data); break;
                case 25: migrateToVersion26(data); break;
                case 26: migrateToVersion27(data); break;
                case 27: migrateToVersion28(data); break;
                case 28: migrateToVersion29(data); break;
                case 29: migrateToVersion30(data); break;
                case 30: migrateToVersion31(data); break;
                case 31: migrateToVersion32(data); break;
                case 32: migrateToVersion33(data); break;
                case 33: migrateToVersion34(data); break;
                case 34: migrateToVersion35(data); break;
                case 35: migrateToVersion36(data); break;
                default:
                    throw new Error(
                        '[Database] No migration is registered for data ' +
                        'version ' + currentVersion + '. Refusing to mark ' +
                        'the database as migrated to version ' + DATA_VERSION +
                        ' without applying the required migration.'
                    );
            }
        }

        return originalVersion;
    }

    /**
     * Migrate an imported candidate using the same internal data
     * migrations as the persistent database. This operates on a clone
     * and never writes to IndexedDB.
     *
     * @param {object} importedData - Canonical imported application data
     * @param {number} sourceVersion - Internal DATA_VERSION from export metadata
     * @returns {object} Fully migrated candidate at DATA_VERSION
     */
    function migrateImportedData(importedData, sourceVersion) {
        if (!importedData || typeof importedData !== 'object' || Array.isArray(importedData)) {
            throw new Error('Imported database data must be an object.');
        }
        if (!Number.isInteger(sourceVersion) || sourceVersion < 1) {
            throw new Error(
                'The export does not contain a valid internal data version. ' +
                'Import was refused because its migration path cannot be determined safely.'
            );
        }
        if (sourceVersion > DATA_VERSION) {
            throw new Error(
                'Export data version ' + sourceVersion +
                ' is newer than this application supports (' + DATA_VERSION + ').'
            );
        }

        var candidate = deepClone(importedData);
        candidate._dataVersion = sourceVersion;
        migrateData(candidate);
        normaliseDataStructure(candidate);
        candidate._dataVersion = DATA_VERSION;
        return candidate;
    }

    function migrateToVersion2(data) {
        data.characters.forEach(function(char) {
            if (char.deceased === undefined) char.deceased = false;
            if (!Array.isArray(char.careerStatus)) char.careerStatus = [];
            if (!Array.isArray(char.eliminatedWeeks)) char.eliminatedWeeks = [];
            if (!Array.isArray(char.eliminations)) char.eliminations = [];
            if (char.middleName === undefined) char.middleName = '';
            if (char.nickname === undefined) char.nickname = '';
            if (char.alias === undefined) char.alias = '';
            if (!Array.isArray(char.previousNames)) char.previousNames = [];
            if (char.nameFormat === undefined) char.nameFormat = 'firstlast';
            if (char.eyes === undefined) char.eyes = '';
            if (char.hair === undefined) char.hair = '';
            if (char.skin === undefined) char.skin = '';
            if (char.height === undefined) char.height = '';
            if (char.weight === undefined) char.weight = '';
            if (char.build === undefined) char.build = '';
            if (char.appearanceNotes === undefined) char.appearanceNotes = '';
            if (char.specialty === undefined) char.specialty = '';
            if (char.deathYear === undefined) char.deathYear = '';
            if (char.deathCause === undefined) char.deathCause = '';
            if (char.deathAge === undefined) char.deathAge = '';
            if (char.notes === undefined) char.notes = '';
            if (char.gender === undefined) char.gender = '';
            if (!Array.isArray(char.classIds)) char.classIds = [];
            if (!char.stats || typeof char.stats !== 'object' || Array.isArray(char.stats)) {
                char.stats = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
            }
        });
        data._dataVersion = 2;
    }

    function migrateToVersion3(data) {
        data.characters.forEach(function(char) {
            if (!char.stats || typeof char.stats !== 'object' || Array.isArray(char.stats)) {
                char.stats = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
            }
            ['str','dex','con','int','wis','cha'].forEach(function(key) {
                if (char.stats[key] === undefined || char.stats[key] === null) {
                    char.stats[key] = 10;
                }
            });
            if (!char.magic || typeof char.magic !== 'object' || Array.isArray(char.magic)) {
                char.magic = getDefaultMagicProficiencies();
            }
            var magicTypes = ['earth','water','fire','air','metal','wood',
                              'blood','bone','mind','morphic','life','death',
                              'space','time','dimension','void','reality','transference'];
            magicTypes.forEach(function(key) {
                if (char.magic[key] === undefined || char.magic[key] === null) {
                    char.magic[key] = 0;
                }
            });
        });
        data._dataVersion = 3;
    }

    function migrateToVersion4(data) {
        data.teams.forEach(function(team) {
            if (!Array.isArray(team.nameHistory)) team.nameHistory = [];
            if (!Array.isArray(team.rankingHistory)) team.rankingHistory = [];
            if (!Array.isArray(team.members)) team.members = [];
            if (team.status === undefined) team.status = 'active';
            if (team.currentRank === undefined) team.currentRank = '';
            if (team.startPeriod === undefined) team.startPeriod = '';
            if (team.endPeriod === undefined) team.endPeriod = '';
            if (team.type === undefined) team.type = 'academic';
            if (team.temporaryMission === undefined) team.temporaryMission = null;
            if (team.type === 'academic' && team.classId === undefined) team.classId = null;
            if (team.teamNumber === undefined) team.teamNumber = '';
        });
        data._dataVersion = 4;
    }

    function migrateToVersion5(data) {
        data.teams.forEach(function(team) {
            if (!Array.isArray(team.members)) team.members = [];
            team.members.forEach(function(member) {
                if (member.role === undefined) member.role = 'Member';
                if (member.joinPeriod === undefined) member.joinPeriod = '';
                if (member.leavePeriod === undefined) member.leavePeriod = '';
            });
        });
        data._dataVersion = 5;
    }

    function migrateToVersion6(data) {
        data.tournaments.forEach(function(tourn) {
            if (tourn.mode === undefined) tourn.mode = 'teams';
            if (tourn.status === undefined) tourn.status = 'draft';
            if (!Array.isArray(tourn.participants)) tourn.participants = [];
            if (!Array.isArray(tourn.rounds)) tourn.rounds = [];
            if (!Array.isArray(tourn.eliminations)) tourn.eliminations = [];
            if (!Array.isArray(tourn.winners)) tourn.winners = [];
            if (tourn.totalRounds === undefined) tourn.totalRounds = 1;
            if (tourn.startWeek === undefined) tourn.startWeek = 1;
            if (tourn.endWeek === undefined) tourn.endWeek = 52;
            if (tourn.winner === undefined) tourn.winner = null;
            if (tourn.currentRound === undefined) tourn.currentRound = 0;
            if (!Array.isArray(tourn.teams)) tourn.teams = [];
            if (!Array.isArray(tourn.matches)) tourn.matches = [];
            if (tourn.createdAt === undefined) tourn.createdAt = new Date().toISOString();
        });
        data._dataVersion = 6;
    }

    function migrateToVersion7(data) {
        data.missions.forEach(function(mission) {
            if (mission.status === undefined) mission.status = 'active';
            if (mission.createdAt === undefined) mission.createdAt = new Date().toISOString();
            if (mission.completedAt === undefined) mission.completedAt = null;
            if (mission.assignedTeamId === undefined) mission.assignedTeamId = null;
            if (mission.priority === undefined) mission.priority = 'medium';
            if (!Array.isArray(mission.tags)) mission.tags = [];
            if (!Array.isArray(mission.objectives)) mission.objectives = [];
            if (mission.progress === undefined) mission.progress = 0;
            if (!Array.isArray(mission.log)) mission.log = [];
            if (mission.notes === undefined) mission.notes = '';
            if (mission.location === undefined) mission.location = '';
            if (mission.duration === undefined) mission.duration = '';
            if (mission.difficulty === undefined) mission.difficulty = 'medium';
            if (mission.pay === undefined) mission.pay = '';
            if (mission.objective === undefined) mission.objective = '';
        });
        data._dataVersion = 7;
    }

    function migrateToVersion8(data) {
        if (!data.curriculum || typeof data.curriculum !== 'object' || Array.isArray(data.curriculum)) {
            data.curriculum = getDefaultCurriculumData();
        }
        data._dataVersion = 8;
    }

    function migrateToVersion9(data) {
        if (!data.social || typeof data.social !== 'object' || Array.isArray(data.social)) {
            data.social = getDefaultSocialData();
        }
        if (!Array.isArray(data.social.relationships)) data.social.relationships = [];
        if (data.social.nextId === undefined) data.social.nextId = 1;
        data._dataVersion = 9;
    }

    function migrateToVersion10(data) {
        if (!Array.isArray(data.classes)) data.classes = [];
        if (!Array.isArray(data.locations)) data.locations = [];
        if (!data.locationSchedules || typeof data.locationSchedules !== 'object') data.locationSchedules = {};
        if (data.curriculum) {
            if (!data.curriculum.classLocations || typeof data.curriculum.classLocations !== 'object' || Array.isArray(data.curriculum.classLocations)) {
                data.curriculum.classLocations = {};
            }
        }
        data._dataVersion = 10;
    }

    function migrateToVersion11(data) {
        if (!data.statsConfig || typeof data.statsConfig !== 'object' || Array.isArray(data.statsConfig)) {
            data.statsConfig = getDefaultStatsConfig();
        }
        data._dataVersion = 11;
    }

    function migrateToVersion12(data) {
        data.characters.forEach(function(char) {
            if (!char.personality || typeof char.personality !== 'object' || Array.isArray(char.personality)) {
                char.personality = {};
            }
            if (!char.specialMoves || typeof char.specialMoves !== 'object' || Array.isArray(char.specialMoves)) {
                char.specialMoves = { physical: [], magical: [] };
            } else {
                if (!Array.isArray(char.specialMoves.physical)) {
                    char.specialMoves.physical = [];
                }
                if (!Array.isArray(char.specialMoves.magical)) {
                    char.specialMoves.magical = [];
                }
            }
        });
        data._dataVersion = 12;
    }

    function migrateToVersion13(data) {
        data.characters.forEach(function(char) {
            if (char.attraction === undefined) char.attraction = '';
            if (char.sexuality === undefined) char.sexuality = '';
        });
        data._dataVersion = 13;
    }

    function migrateToVersion14(data) {
        data.characters.forEach(function(char) {
            if (typeof char.hp !== 'number' || isNaN(char.hp) || char.hp < 0) char.hp = 0;
            if (char.hp > 999) char.hp = 999;
            if (typeof char.mp !== 'number' || isNaN(char.mp) || char.mp < 0) char.mp = 0;
            if (char.mp > 999) char.mp = 999;
            if (typeof char.combatNotes !== 'string') char.combatNotes = '';
            if (!Array.isArray(char.weapons)) {
                char.weapons = [];
            } else {
                char.weapons = char.weapons.filter(function(w) {
                    return w && typeof w === 'object';
                }).map(function(w) {
                    return {
                        id:    typeof w.id === 'string' && w.id ? w.id : ('weapon_' + Math.random().toString(36).slice(2, 10)),
                        name:  typeof w.name === 'string' ? w.name : '',
                        type:  typeof w.type === 'string' ? w.type : 'sharp',
                        notes: typeof w.notes === 'string' ? w.notes : ''
                    };
                });
            }
        });
        data._dataVersion = 14;
    }

    function migrateToVersion15(data) {
        if (!data.academy || typeof data.academy !== 'object' || Array.isArray(data.academy)) {
            data.academy = {};
        }
        var academy = data.academy;

        if (!academy.graduatingClasses || typeof academy.graduatingClasses !== 'object' || Array.isArray(academy.graduatingClasses)) {
            academy.graduatingClasses = {};
        }
        if (!academy.grades || typeof academy.grades !== 'object' || Array.isArray(academy.grades)) {
            academy.grades = {};
        }
        if (!academy.rankings || typeof academy.rankings !== 'object' || Array.isArray(academy.rankings)) {
            academy.rankings = {};
        }
        if (!academy.weeklyTeams || typeof academy.weeklyTeams !== 'object' || Array.isArray(academy.weeklyTeams)) {
            academy.weeklyTeams = {};
        }

        var legacy = academy.classStudents;
        var legacyMergedCount = 0;

        if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
            Object.keys(legacy).forEach(function(classId) {
                var students = legacy[classId];
                if (!Array.isArray(students)) return;
                students.forEach(function(studentId) {
                    if (!studentId) return;
                    var targetId = String(studentId);
                    var char = data.characters.find(function(c) {
                        return c && String(c.id) === targetId;
                    });
                    if (!char) return;
                    if (!Array.isArray(char.classIds)) char.classIds = [];
                    var alreadyPresent = char.classIds.some(function(existingId) {
                        return String(existingId) === String(classId);
                    });
                    if (!alreadyPresent) {
                        char.classIds.push(classId);
                        legacyMergedCount++;
                    }
                });
            });
        }

        delete academy.classStudents;

        data.characters.forEach(function(char) {
            if (!Array.isArray(char.classIds)) char.classIds = [];
        });

        var validClassIds = Object.create(null);
        Object.keys(academy.graduatingClasses).forEach(function(id) {
            validClassIds[id] = true;
        });

        var prunedCount = 0;
        data.characters.forEach(function(char) {
            var before = char.classIds.length;
            char.classIds = char.classIds.filter(function(id) {
                return validClassIds[id] === true;
            });
            prunedCount += before - char.classIds.length;
        });

        if (prunedCount > 0) {
            console.warn('[Database] v15: pruned ' + prunedCount + ' classId references to non-existent classes.');
        }

        data._dataVersion = 15;
    }

    function migrateToVersion16(data) {
        if (!data.academy || typeof data.academy !== 'object' || Array.isArray(data.academy)) {
            data.academy = {};
        }
        var academy = data.academy;

        if (!academy.enrolments || typeof academy.enrolments !== 'object' || Array.isArray(academy.enrolments)) {
            academy.enrolments = {};
        }
        if (!academy.socialScores || typeof academy.socialScores !== 'object' || Array.isArray(academy.socialScores)) {
            academy.socialScores = {};
        }
        if (!academy.settings || typeof academy.settings !== 'object' || Array.isArray(academy.settings)) {
            academy.settings = {};
        }

        data._dataVersion = 16;
    }

    function migrateToVersion17(data) {
        if (!Array.isArray(data.tournaments)) {
            data.tournaments = [];
            data._dataVersion = 17;
            return;
        }

        var Schema = requireModule('TournamentSchema', ['normaliseTournament']);

        var normalisedCount = 0;
        var preservedCount = 0;

        for (var i = 0; i < data.tournaments.length; i++) {
            var t = data.tournaments[i];
            if (!t || typeof t !== 'object' || Array.isArray(t)) {
                preservedCount++;
                continue;
            }

            var normalised = null;
            try {
                normalised = Schema.normaliseTournament(t);
            } catch (err) {
                console.warn(
                    '[Database] v17: normaliseTournament threw for tournament ' +
                    (t.id ? '"' + t.id + '"' : 'at index ' + i) + ': ' +
                    (err && err.message ? err.message : 'unknown error')
                );
                preservedCount++;
                continue;
            }

            if (normalised === null) {
                preservedCount++;
                continue;
            }

            data.tournaments[i] = normalised;
            normalisedCount++;
        }

        console.log(
            '[Database] v17: tournaments normalised: ' + normalisedCount +
            '. Preserved: ' + preservedCount + '.'
        );

        data._dataVersion = 17;
    }

    function migrateToVersion18(data) {
        if (!Array.isArray(data.characters)) {
            data._dataVersion = 18;
            return;
        }

        var IdUtils = requireModule('IdUtils', ['generateId']);

        var seenIds = Object.create(null);
        for (var i = 0; i < data.characters.length; i++) {
            var existing = data.characters[i];
            if (existing && typeof existing.id === 'string' && existing.id !== '') {
                seenIds[existing.id] = true;
            }
        }

        var repairedCount = 0;
        var collisionCount = 0;

        for (var j = 0; j < data.characters.length; j++) {
            var c = data.characters[j];
            if (!c || typeof c !== 'object') continue;

            var id = c.id;
            if (id !== null && id !== undefined && id !== '') continue;

            var newId = IdUtils.generateId('char');
            while (seenIds[newId]) {
                collisionCount++;
                newId = IdUtils.generateId('char');
                if (collisionCount > 1000) {
                    throw new Error(
                        '[Database] v18: cannot generate a unique ID after 1000 attempts.'
                    );
                }
            }

            seenIds[newId] = true;
            c.id = newId;
            repairedCount++;
        }

        if (repairedCount > 0) {
            console.log('[Database] v18: assigned IDs to ' + repairedCount + ' character(s).');
        }
        if (collisionCount > 0) {
            console.warn('[Database] v18: resolved ' + collisionCount + ' ID collision(s).');
        }

        data._dataVersion = 18;
    }

    function migrateToVersion19(data) {
        if (!data.academy || typeof data.academy !== 'object') {
            data._dataVersion = 19;
            return;
        }

        var oldStore = data.academy.weeklyTeams;
        var classCount = 0;
        var keyCount = 0;

        if (oldStore && typeof oldStore === 'object' && !Array.isArray(oldStore)) {
            classCount = Object.keys(oldStore).length;
            Object.keys(oldStore).forEach(function(classId) {
                var byClass = oldStore[classId];
                if (byClass && typeof byClass === 'object') {
                    keyCount += Object.keys(byClass).length;
                }
            });
        }

        if (classCount > 0 || keyCount > 0) {
            console.warn(
                '[Database] v19: resetting academy.weeklyTeams. ' +
                classCount + ' class bucket(s), ' + keyCount + ' key(s) removed.'
            );
        }

        data.academy.weeklyTeams = {};
        data._dataVersion = 19;
    }

    function migrateToVersion20(data) {
        if (!data.academy || typeof data.academy !== 'object' || Array.isArray(data.academy)) {
            data.academy = {};
        }
        var academy = data.academy;

        if (!academy.classDisciplines || typeof academy.classDisciplines !== 'object' || Array.isArray(academy.classDisciplines)) {
            academy.classDisciplines = {};
        }
        if (!academy.teachingGroups || typeof academy.teachingGroups !== 'object' || Array.isArray(academy.teachingGroups)) {
            academy.teachingGroups = {};
        }
        if (!academy.teachingGroupSequences || typeof academy.teachingGroupSequences !== 'object' || Array.isArray(academy.teachingGroupSequences)) {
            academy.teachingGroupSequences = {};
        }
        if (!academy.teachingSessions || typeof academy.teachingSessions !== 'object' || Array.isArray(academy.teachingSessions)) {
            academy.teachingSessions = {};
        }

        data._dataVersion = 20;
    }

    function migrateToVersion21(data) {
        if (data.curriculum && typeof data.curriculum === 'object') {
            delete data.curriculum.schedules;
            delete data.curriculum.locationSchedules;
            delete data.curriculum.metadata;
        }
        delete data.locationSchedules;
        data._dataVersion = 21;
    }

    function migrateToVersion22(data) {
        if (!data.academy || typeof data.academy !== 'object' || Array.isArray(data.academy)) {
            data._dataVersion = 22;
            return;
        }

        var weeklyTeams = data.academy.weeklyTeams;
        if (!weeklyTeams || typeof weeklyTeams !== 'object' || Array.isArray(weeklyTeams)) {
            data._dataVersion = 22;
            return;
        }

        if (!Array.isArray(data.teams)) data.teams = [];

        var teamById = Object.create(null);
        for (var t = 0; t < data.teams.length; t++) {
            var team = data.teams[t];
            if (team && typeof team.id === 'string' && team.id) {
                teamById[team.id] = team;
            }
        }

        var membersMigrated = 0;
        var membersAlreadyPresent = 0;
        var teamsMissing = 0;
        var recordsProcessed = 0;

        var classIds = Object.keys(weeklyTeams);
        for (var c = 0; c < classIds.length; c++) {
            var classId = classIds[c];
            var byClass = weeklyTeams[classId];
            if (!byClass || typeof byClass !== 'object' || Array.isArray(byClass)) continue;

            var teamIds = Object.keys(byClass);
            for (var i = 0; i < teamIds.length; i++) {
                var teamId = teamIds[i];
                var record = byClass[teamId];
                if (!record || typeof record !== 'object' || Array.isArray(record)) continue;

                recordsProcessed++;

                var redundantMembers = Array.isArray(record.members) ? record.members : [];
                if (redundantMembers.length === 0) {
                    delete record.members;
                    continue;
                }

                var persistentTeam = teamById[teamId];
                if (!persistentTeam) {
                    teamsMissing++;
                    delete record.members;
                    continue;
                }

                if (!Array.isArray(persistentTeam.members)) persistentTeam.members = [];

                for (var m = 0; m < redundantMembers.length; m++) {
                    var redundant = redundantMembers[m];
                    if (!redundant || typeof redundant !== 'object') continue;
                    var charId = redundant.characterId;
                    if (charId === null || charId === undefined || charId === '') continue;
                    var charIdStr = String(charId);

                    var existing = null;
                    for (var p = 0; p < persistentTeam.members.length; p++) {
                        var candidate = persistentTeam.members[p];
                        if (candidate && String(candidate.characterId) === charIdStr) {
                            existing = candidate;
                            break;
                        }
                    }

                    var joinStr = (redundant.startWeek !== undefined && redundant.startWeek !== null)
                        ? String(redundant.startWeek) : '';
                    var leaveStr = (redundant.endWeek !== undefined && redundant.endWeek !== null)
                        ? String(redundant.endWeek) : '';

                    if (existing) {
                        if ((existing.joinPeriod === undefined || existing.joinPeriod === null || existing.joinPeriod === '') && joinStr !== '') {
                            existing.joinPeriod = joinStr;
                        }
                        if ((existing.leavePeriod === undefined || existing.leavePeriod === null || existing.leavePeriod === '') && leaveStr !== '') {
                            existing.leavePeriod = leaveStr;
                        }
                        membersAlreadyPresent++;
                    } else {
                        persistentTeam.members.push({
                            characterId: charIdStr,
                            role: (typeof redundant.role === 'string' && redundant.role) ? redundant.role : 'Member',
                            joinPeriod: joinStr,
                            leavePeriod: leaveStr
                        });
                        membersMigrated++;
                    }
                }

                delete record.members;
            }
        }

        console.log(
            '[Database] v22: collapsed weekly-team member arrays. ' +
            'Records processed: ' + recordsProcessed + '. ' +
            'Members merged: ' + membersMigrated + '. ' +
            'Already present: ' + membersAlreadyPresent + '. ' +
            'Dropped (missing team): ' + teamsMissing + '.'
        );

        data._dataVersion = 22;
    }

    function migrateToVersion23(data) {
        var Schema = requireModule('TournamentSchema', [
            'normaliseTournament', 'generateRoundId', 'generateMatchId'
        ]);
        var IdUtils = requireModule('IdUtils', ['generateId']);
        var TeamConstants = requireModule('TeamConstants', [
            'parsePeriod', 'normalizeTeamType'
        ]);

        if (Array.isArray(data.tournaments)) {
            var tRepaired = 0;
            var tPreserved = 0;

            for (var i = 0; i < data.tournaments.length; i++) {
                var t = data.tournaments[i];
                if (!t || typeof t !== 'object' || Array.isArray(t)) {
                    tPreserved++;
                    continue;
                }

                var tournamentId = (typeof t.id === 'string' && t.id)
                    ? t.id : null;
                if (!tournamentId) {
                    tPreserved++;
                    continue;
                }

                delete t.winner;
                delete t.currentRound;
                delete t.teams;
                delete t.matches;
                delete t.winners;

                var rounds = Array.isArray(t.rounds) ? t.rounds : [];
                var seenRoundIds = Object.create(null);
                var seenMatchIds = Object.create(null);

                for (var r = 0; r < rounds.length; r++) {
                    var round = rounds[r];
                    if (!round || typeof round !== 'object') continue;

                    if (typeof round.id !== 'string' || round.id === '') {
                        var newRoundId;
                        do {
                            newRoundId = Schema.generateRoundId();
                        } while (seenRoundIds[newRoundId]);
                        round.id = newRoundId;
                    }
                    seenRoundIds[round.id] = true;

                    round.roundNumber = r + 1;

                    if (!round.matchType) round.matchType = 'group_exam';
                    if (typeof round.matchSize !== 'number' || round.matchSize < 2) {
                        round.matchSize = 2;
                    }
                    if (!Array.isArray(round.matches)) round.matches = [];

                    for (var m = 0; m < round.matches.length; m++) {
                        var match = round.matches[m];
                        if (!match || typeof match !== 'object') continue;

                        if (typeof match.id !== 'string' || match.id === '') {
                            var newMatchId;
                            do {
                                newMatchId = Schema.generateMatchId();
                            } while (seenMatchIds[newMatchId]);
                            match.id = newMatchId;
                        }
                        seenMatchIds[match.id] = true;

                        delete match.winner;
                        delete match.loser;
                        delete match.advancing;

                        if (!match.type) match.type = round.matchType;

                        if (match.type === 'group_exam') {
                            if (!match.results || typeof match.results !== 'object' || Array.isArray(match.results)) {
                                match.results = {};
                            }
                            delete match.teamResults;
                            delete match.individualResults;
                        } else if (match.type === 'team_vs_team') {
                            if (!match.teamResults || typeof match.teamResults !== 'object' || Array.isArray(match.teamResults)) {
                                match.teamResults = {};
                            }
                            if (!match.individualResults || typeof match.individualResults !== 'object' || Array.isArray(match.individualResults)) {
                                match.individualResults = {};
                            }
                            delete match.results;
                        }
                    }
                }

                if (Array.isArray(t.eliminations)) {
                    for (var e = 0; e < t.eliminations.length; e++) {
                        var elim = t.eliminations[e];
                        if (!elim || typeof elim !== 'object') continue;
                        if (elim.tournamentId === undefined ||
                            elim.tournamentId === null ||
                            elim.tournamentId === '') {
                            elim.tournamentId = tournamentId;
                        }
                        if (elim.standalone === undefined) elim.standalone = false;
                    }
                }

                try {
                    var normalised = Schema.normaliseTournament(t);
                    if (normalised !== null) {
                        data.tournaments[i] = normalised;
                        tRepaired++;
                    } else {
                        tPreserved++;
                        console.warn(
                            '[Database] v23: tournament "' + tournamentId +
                            '" could not be normalised after repair. Preserved as-is.'
                        );
                    }
                } catch (err) {
                    tPreserved++;
                    console.warn(
                        '[Database] v23: normaliseTournament threw for "' +
                        tournamentId + '": ' +
                        (err && err.message ? err.message : 'unknown error')
                    );
                }
            }

            console.log(
                '[Database] v23: tournament repair. Repaired: ' + tRepaired +
                '. Preserved: ' + tPreserved + '.'
            );
        }

        if (!data.academy || typeof data.academy !== 'object' || Array.isArray(data.academy)) {
            data._dataVersion = 23;
            return;
        }

        if (!Array.isArray(data.teams)) data.teams = [];
        if (!data.academy.weeklyTeams || typeof data.academy.weeklyTeams !== 'object' || Array.isArray(data.academy.weeklyTeams)) {
            data.academy.weeklyTeams = {};
        }

        var parsePeriod = TeamConstants.parsePeriod;
        var normalizeTeamType = TeamConstants.normalizeTeamType;

        var weeklyTeams = data.academy.weeklyTeams;
        var windowsCreated = 0;
        var orphansSkipped = 0;
        var alreadyPresent = 0;
        var malformedSkipped = 0;

        function ensureClassBucket(classId) {
            if (!weeklyTeams[classId] || typeof weeklyTeams[classId] !== 'object' || Array.isArray(weeklyTeams[classId])) {
                weeklyTeams[classId] = {};
            }
            return weeklyTeams[classId];
        }

        for (var ti = 0; ti < data.teams.length; ti++) {
            var team = data.teams[ti];
            if (!team || typeof team !== 'object') continue;

            var normalizedType = normalizeTeamType(team.type);
            if (normalizedType !== 'academic') continue;

            var teamId = team.id;
            if (typeof teamId !== 'string' || teamId === '') {
                malformedSkipped++;
                continue;
            }

            var classId = team.classId;
            if (classId === null || classId === undefined || classId === '') {
                orphansSkipped++;
                continue;
            }

            classId = String(classId);

            var existingWindow = false;
            var bucketKeys = Object.keys(weeklyTeams);
            for (var bk = 0; bk < bucketKeys.length; bk++) {
                var bucket = weeklyTeams[bucketKeys[bk]];
                if (bucket && typeof bucket === 'object' && bucket[teamId]) {
                    existingWindow = true;
                    break;
                }
            }
            if (existingWindow) {
                alreadyPresent++;
                continue;
            }

            var startWeek = parsePeriod(team.startPeriod);
            var endWeek = parsePeriod(team.endPeriod);

            if (startWeek === null) {
                malformedSkipped++;
                continue;
            }

            var bucket2 = ensureClassBucket(classId);
            var now = new Date().toISOString();
            bucket2[teamId] = {
                id: teamId,
                classId: classId,
                teamId: teamId,
                startWeek: startWeek,
                endWeek: endWeek,
                createdAt: (typeof team.createdAt === 'string' && team.createdAt)
                    ? team.createdAt : now,
                updatedAt: now
            };
            windowsCreated++;
        }

        console.log(
            '[Database] v23: weekly-team window backfill. ' +
            'Created: ' + windowsCreated + '. ' +
            'Already present: ' + alreadyPresent + '. ' +
            'Orphan teams skipped: ' + orphansSkipped + '. ' +
            'Malformed skipped: ' + malformedSkipped + '.'
        );

        data._dataVersion = 23;
    }

    function migrateToVersion24(data) {
        if (!Array.isArray(data.teams)) {
            data._dataVersion = 24;
            return;
        }

        var teamsProcessed = 0;
        var membersSeen = 0;
        var membersMigrated = 0;
        var membersAlreadyIntervals = 0;
        var membersBecameEmpty = 0;
        var memberIdsGenerated = 0;
        var malformedMembersSkipped = 0;

        function generateMemberId() {
            return 'mem_' + Date.now() + '_' +
                Math.random().toString(36).slice(2, 8);
        }

        function hasFlatPeriodField(member) {
            var hasJoin = member.joinPeriod !== undefined &&
                          member.joinPeriod !== null &&
                          member.joinPeriod !== '';
            var hasLeave = member.leavePeriod !== undefined &&
                           member.leavePeriod !== null &&
                           member.leavePeriod !== '';
            return hasJoin || hasLeave;
        }

        function flatPeriodToString(value) {
            if (value === undefined || value === null) { return ''; }
            return String(value);
        }

        for (var i = 0; i < data.teams.length; i++) {
            var team = data.teams[i];
            if (!team || typeof team !== 'object' || Array.isArray(team)) continue;
            if (!Array.isArray(team.members)) continue;

            teamsProcessed++;

            for (var j = 0; j < team.members.length; j++) {
                var member = team.members[j];
                if (!member || typeof member !== 'object' || Array.isArray(member)) {
                    malformedMembersSkipped++;
                    continue;
                }

                membersSeen++;

                if (Array.isArray(member.intervals)) {
                    membersAlreadyIntervals++;
                } else if (hasFlatPeriodField(member)) {
                    var joinStr = flatPeriodToString(member.joinPeriod);
                    var leaveStr = flatPeriodToString(member.leavePeriod);
                    member.intervals = [
                        { joinPeriod: joinStr, leavePeriod: leaveStr }
                    ];
                    delete member.joinPeriod;
                    delete member.leavePeriod;
                    membersMigrated++;
                } else {
                    member.intervals = [];
                    delete member.joinPeriod;
                    delete member.leavePeriod;
                    membersBecameEmpty++;
                }

                var hasMemberId =
                    member.memberId !== undefined &&
                    member.memberId !== null &&
                    String(member.memberId).trim() !== '';

                if (!hasMemberId) {
                    member.memberId = generateMemberId();
                    memberIdsGenerated++;
                }
            }
        }

        console.log(
            '[Database] v24: member intervals refactor. ' +
            'Teams: ' + teamsProcessed + '. ' +
            'Members: ' + membersSeen + '. ' +
            'Reshaped: ' + membersMigrated + '. ' +
            'Already intervals: ' + membersAlreadyIntervals + '. ' +
            'Empty: ' + membersBecameEmpty + '. ' +
            'MemberIds generated: ' + memberIdsGenerated + '. ' +
            'Malformed skipped: ' + malformedMembersSkipped + '.'
        );

        data._dataVersion = 24;
    }

    function migrateToVersion25(data) {
        if (!Array.isArray(data.characters)) {
            data._dataVersion = 25;
            return;
        }

        var fallbackYear;
        if (typeof data.currentYear === 'number' &&
            isFinite(data.currentYear) && data.currentYear > 0) {
            fallbackYear = Math.floor(data.currentYear);
        } else {
            fallbackYear = new Date().getFullYear();
        }

        var classes = (data.academy && data.academy.graduatingClasses)
            ? data.academy.graduatingClasses : {};
        var tournaments = Array.isArray(data.tournaments) ? data.tournaments : [];

        function findClassYear(classId) {
            if (!classId) return null;
            var cls = classes[classId];
            if (!cls) return null;
            var y = parseInt(cls.year, 10);
            return isNaN(y) ? null : y;
        }

        function findTournamentYear(tournamentId) {
            if (!tournamentId) return null;
            for (var i = 0; i < tournaments.length; i++) {
                var t = tournaments[i];
                if (t && String(t.id) === String(tournamentId)) {
                    return findClassYear(t.graduatingClassId);
                }
            }
            return null;
        }

        function findSoleClassYearForCharacter(char) {
            var ids = Array.isArray(char.classIds) ? char.classIds : [];
            if (ids.length !== 1) return null;
            return findClassYear(ids[0]);
        }

        var resolvedFromTournament = 0;
        var resolvedFromSoleClass = 0;
        var resolvedFromFallback = 0;
        var alreadyPresent = 0;
        var recordsSeen = 0;

        for (var c = 0; c < data.characters.length; c++) {
            var char = data.characters[c];
            if (!char || !Array.isArray(char.eliminations)) continue;

            for (var e = 0; e < char.eliminations.length; e++) {
                var elim = char.eliminations[e];
                if (!elim || typeof elim !== 'object') continue;

                recordsSeen++;

                if (typeof elim.year === 'number' &&
                    isFinite(elim.year) && elim.year > 0) {
                    alreadyPresent++;
                    continue;
                }

                var resolved = null;
                var source = null;

                if (elim.tournamentId) {
                    resolved = findTournamentYear(elim.tournamentId);
                    if (resolved !== null) source = 'tournament';
                }

                if (resolved === null) {
                    resolved = findSoleClassYearForCharacter(char);
                    if (resolved !== null) source = 'sole-class';
                }

                if (resolved === null) {
                    resolved = fallbackYear;
                    source = 'fallback';
                }

                elim.year = resolved;

                if (source === 'tournament') resolvedFromTournament++;
                else if (source === 'sole-class') resolvedFromSoleClass++;
                else resolvedFromFallback++;
            }
        }

        console.log(
            '[Database] v25: year-scoped eliminations. ' +
            'Records: ' + recordsSeen + '. ' +
            'Already had year: ' + alreadyPresent + '. ' +
            'From tournament: ' + resolvedFromTournament + '. ' +
            'From sole class: ' + resolvedFromSoleClass + '. ' +
            'Fallback: ' + resolvedFromFallback + '.'
        );

        if (resolvedFromFallback > 0) {
            console.warn(
                '[Database] v25: ' + resolvedFromFallback +
                ' elimination record(s) stamped with fallback year (' +
                fallbackYear + ').'
            );
        }

        data._dataVersion = 25;
    }

    function migrateToVersion26(data) {
        if (!data.curriculum ||
            typeof data.curriculum !== 'object' ||
            Array.isArray(data.curriculum)) {
            data._dataVersion = 26;
            return;
        }

        var disciplines = data.curriculum.disciplines;
        if (!Array.isArray(disciplines)) {
            data._dataVersion = 26;
            return;
        }

        var CV = requireModule('CalendarValidation', ['parseWeek']);

        var recordsSeen = 0;
        var startWeeksCoerced = 0;
        var endWeeksCoerced = 0;
        var weekMalformed = 0;
        var instructorIdsPromoted = 0;
        var instructorIdsNormalised = 0;
        var retiredFieldRecordsTouched = 0;
        var retiredFieldsDeleted = 0;
        var typeDefaulted = 0;
        var typeUnknown = 0;
        var weeklyHoursCoerced = 0;
        var weeklyHoursMalformed = 0;
        var weightCoerced = 0;
        var weightMalformed = 0;
        var recordsUnchanged = 0;

        function coerceWeekField(record, fieldName) {
            var value = record[fieldName];
            if (value === undefined || value === null) return false;
            if (typeof value === 'number' && Number.isInteger(value)) return false;
            var parsed = CV.parseWeek(value);
            if (parsed === null) return false;
            record[fieldName] = parsed;
            return true;
        }

        function coerceNumericField(record, fieldName) {
            var value = record[fieldName];
            if (value === undefined || value === null) return 'absent';
            if (typeof value === 'number' && isFinite(value)) return 'ok';
            var num = Number(value);
            if (isFinite(num)) {
                record[fieldName] = num;
                return 'coerced';
            }
            return 'malformed';
        }

        for (var i = 0; i < disciplines.length; i++) {
            var record = disciplines[i];
            if (!record || typeof record !== 'object' || Array.isArray(record)) continue;

            recordsSeen++;
            var touched = false;

            if (coerceWeekField(record, 'startWeek')) {
                startWeeksCoerced++;
                touched = true;
            } else {
                var sw = record.startWeek;
                if (sw !== undefined && sw !== null &&
                    !(typeof sw === 'number' && Number.isInteger(sw))) {
                    if (CV.parseWeek(sw) === null) weekMalformed++;
                }
            }

            if (coerceWeekField(record, 'endWeek')) {
                endWeeksCoerced++;
                touched = true;
            } else {
                var ew = record.endWeek;
                if (ew !== undefined && ew !== null &&
                    !(typeof ew === 'number' && Number.isInteger(ew))) {
                    if (CV.parseWeek(ew) === null) weekMalformed++;
                }
            }

            var singularInstructorId = record.instructorId;
            var hasSingular =
                typeof singularInstructorId === 'string' &&
                singularInstructorId.trim() !== '';
            var hasArray =
                Array.isArray(record.instructorIds) &&
                record.instructorIds.length > 0;

            if (hasSingular && !hasArray) {
                record.instructorIds = [singularInstructorId.trim()];
                instructorIdsPromoted++;
                touched = true;
            } else if (!Array.isArray(record.instructorIds)) {
                record.instructorIds = [];
                touched = true;
            } else {
                var normalisedIds = [];
                var anyChanged = false;
                for (var idIdx = 0; idIdx < record.instructorIds.length; idIdx++) {
                    var raw = record.instructorIds[idIdx];
                    if (raw === undefined || raw === null) { anyChanged = true; continue; }
                    var str = String(raw).trim();
                    if (str === '') { anyChanged = true; continue; }
                    if (str !== raw) { anyChanged = true; }
                    normalisedIds.push(str);
                }
                if (anyChanged) {
                    record.instructorIds = normalisedIds;
                    instructorIdsNormalised++;
                    touched = true;
                }
            }

            var retiredFields = [
                'curriculum', 'maxStudents', 'gradingSystem', 'instructorId'
            ];
            var anyRetiredDeleted = false;
            for (var rf = 0; rf < retiredFields.length; rf++) {
                var fieldName = retiredFields[rf];
                if (Object.prototype.hasOwnProperty.call(record, fieldName)) {
                    delete record[fieldName];
                    retiredFieldsDeleted++;
                    anyRetiredDeleted = true;
                    touched = true;
                }
            }
            if (anyRetiredDeleted) retiredFieldRecordsTouched++;

            var t = record.type;
            if (t === undefined || t === null || t === '') {
                record.type = 'mandatory';
                typeDefaulted++;
                touched = true;
            } else if (t !== 'mandatory' && t !== 'optional') {
                typeUnknown++;
                console.warn(
                    '[Database] v26: discipline "' +
                    (record.id || 'at index ' + i) +
                    '" has unknown type "' + t + '". Preserved as-is.'
                );
            }

            var whResult = coerceNumericField(record, 'weeklyHours');
            if (whResult === 'coerced') { weeklyHoursCoerced++; touched = true; }
            else if (whResult === 'malformed') {
                weeklyHoursMalformed++;
                console.warn(
                    '[Database] v26: discipline "' +
                    (record.id || 'at index ' + i) +
                    '" has non-numeric weeklyHours "' + record.weeklyHours +
                    '". Left untouched.'
                );
            }

            var wResult = coerceNumericField(record, 'weight');
            if (wResult === 'coerced') { weightCoerced++; touched = true; }
            else if (wResult === 'malformed') {
                weightMalformed++;
                console.warn(
                    '[Database] v26: discipline "' +
                    (record.id || 'at index ' + i) +
                    '" has non-numeric weight "' + record.weight +
                    '". Left untouched.'
                );
            }

            if (!touched) recordsUnchanged++;
        }

        console.log(
            '[Database] v26: discipline canonicalisation. ' +
            'Records: ' + recordsSeen + '. Unchanged: ' + recordsUnchanged +
            '. startWeek coerced: ' + startWeeksCoerced +
            '. endWeek coerced: ' + endWeeksCoerced +
            '. Weeks malformed: ' + weekMalformed +
            '. instructorIds promoted: ' + instructorIdsPromoted +
            '. instructorIds normalised: ' + instructorIdsNormalised +
            '. Retired-field records: ' + retiredFieldRecordsTouched +
            '. Retired fields deleted: ' + retiredFieldsDeleted +
            '. type defaulted: ' + typeDefaulted +
            '. type unknown: ' + typeUnknown +
            '. weeklyHours coerced: ' + weeklyHoursCoerced +
            '. weeklyHours malformed: ' + weeklyHoursMalformed +
            '. weight coerced: ' + weightCoerced +
            '. weight malformed: ' + weightMalformed + '.'
        );

        if (weekMalformed > 0) {
            console.warn(
                '[Database] v26: ' + weekMalformed +
                ' week field(s) could not be parsed and were left untouched.'
            );
        }

        data._dataVersion = 26;
    }

    function migrateToVersion27(data) {
        var disciplineTypeById = Object.create(null);

        if (data.curriculum &&
            typeof data.curriculum === 'object' &&
            !Array.isArray(data.curriculum) &&
            Array.isArray(data.curriculum.disciplines)) {
            for (var di = 0; di < data.curriculum.disciplines.length; di++) {
                var disc = data.curriculum.disciplines[di];
                if (!disc || typeof disc !== 'object' || !disc.id) continue;
                var type = (typeof disc.type === 'string' && disc.type !== '')
                    ? disc.type : 'mandatory';
                disciplineTypeById[String(disc.id)] = type;
            }
        }

        var recordsSeen = 0;
        var recordsRewritten = 0;
        var recordsMalformedSkipped = 0;
        var instructorEntriesConverted = 0;
        var instructorEntriesAlreadyPresent = 0;
        var instructorEntriesWithoutWeeks = 0;
        var emptyBucketsPruned = 0;

        var academy = (data.academy && typeof data.academy === 'object' && !Array.isArray(data.academy))
            ? data.academy : null;

        if (academy &&
            academy.classDisciplines &&
            typeof academy.classDisciplines === 'object' &&
            !Array.isArray(academy.classDisciplines)) {

            if (!academy.enrolments ||
                typeof academy.enrolments !== 'object' ||
                Array.isArray(academy.enrolments)) {
                academy.enrolments = {};
            }

            var classIds = Object.keys(academy.classDisciplines);

            for (var ci = 0; ci < classIds.length; ci++) {
                var classId = classIds[ci];
                var byClass = academy.classDisciplines[classId];
                if (!byClass || typeof byClass !== 'object' || Array.isArray(byClass)) {
                    recordsMalformedSkipped++;
                    continue;
                }

                var disciplineIds = Object.keys(byClass);
                var keptRecords = 0;

                for (var di2 = 0; di2 < disciplineIds.length; di2++) {
                    var disciplineId = disciplineIds[di2];
                    var legacy = byClass[disciplineId];

                    if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) {
                        recordsMalformedSkipped++;
                        delete byClass[disciplineId];
                        continue;
                    }

                    recordsSeen++;

                    var legacyInstructors = Array.isArray(legacy.instructorIds)
                        ? legacy.instructorIds : [];

                    var legacyStartWeek = legacy.startWeek;
                    var legacyEndWeek = legacy.endWeek;

                    var hasWeeks =
                        typeof legacyStartWeek === 'number' &&
                        isFinite(legacyStartWeek);

                    if (legacyInstructors.length > 0) {
                        if (!hasWeeks) {
                            instructorEntriesWithoutWeeks += legacyInstructors.length;
                        } else {
                            for (var ii = 0; ii < legacyInstructors.length; ii++) {
                                var instructorId = legacyInstructors[ii];
                                if (instructorId === undefined ||
                                    instructorId === null ||
                                    String(instructorId).trim() === '') {
                                    continue;
                                }
                                var instructorIdStr = String(instructorId).trim();

                                var result = convertInstructorAssignment(
                                    academy, classId, instructorIdStr,
                                    disciplineId, legacyStartWeek, legacyEndWeek
                                );

                                if (result === 'converted') instructorEntriesConverted++;
                                else if (result === 'already-present') instructorEntriesAlreadyPresent++;
                            }
                        }
                    }

                    var derivedMandatory;
                    var knownType = disciplineTypeById[String(disciplineId)];
                    if (knownType !== undefined) {
                        derivedMandatory = (knownType === 'mandatory');
                    } else if (typeof legacy.mandatory === 'boolean') {
                        derivedMandatory = legacy.mandatory;
                    } else {
                        derivedMandatory = false;
                    }

                    var now = new Date().toISOString();
                    var createdAt = (typeof legacy.createdAt === 'string' && legacy.createdAt)
                        ? legacy.createdAt : now;
                    var updatedAt = (typeof legacy.updatedAt === 'string' && legacy.updatedAt)
                        ? legacy.updatedAt : now;

                    byClass[disciplineId] = {
                        classId: String(classId),
                        disciplineId: String(disciplineId),
                        mandatory: derivedMandatory,
                        createdAt: createdAt,
                        updatedAt: updatedAt
                    };

                    keptRecords++;
                    recordsRewritten++;
                }

                if (keptRecords === 0) {
                    delete academy.classDisciplines[classId];
                    emptyBucketsPruned++;
                }
            }
        }

        var charactersSeen = 0;
        var modesAdded = 0;

        if (Array.isArray(data.characters)) {
            for (var cc = 0; cc < data.characters.length; cc++) {
                var char = data.characters[cc];
                if (!char || typeof char !== 'object') continue;
                charactersSeen++;
                if (char.mode !== 'student' && char.mode !== 'instructor') {
                    char.mode = 'student';
                    modesAdded++;
                }
            }
        }

        var disciplinesSeen = 0;
        var disciplineInstructorFieldsDropped = 0;
        var disciplineInstructorEntriesDropped = 0;

        if (data.curriculum &&
            typeof data.curriculum === 'object' &&
            !Array.isArray(data.curriculum) &&
            Array.isArray(data.curriculum.disciplines)) {

            for (var d = 0; d < data.curriculum.disciplines.length; d++) {
                var record = data.curriculum.disciplines[d];
                if (!record || typeof record !== 'object') continue;
                disciplinesSeen++;

                if (Object.prototype.hasOwnProperty.call(record, 'instructorIds')) {
                    if (Array.isArray(record.instructorIds)) {
                        disciplineInstructorEntriesDropped += record.instructorIds.length;
                    }
                    delete record.instructorIds;
                    disciplineInstructorFieldsDropped++;
                }
            }
        }

        console.log(
            '[Database] v27: class-discipline rewrite. ' +
            'Records seen: ' + recordsSeen +
            '. Rewritten: ' + recordsRewritten +
            '. Malformed skipped: ' + recordsMalformedSkipped +
            '. Empty buckets pruned: ' + emptyBucketsPruned +
            '. Instructor assignments converted: ' + instructorEntriesConverted +
            '. Already present: ' + instructorEntriesAlreadyPresent +
            '. Lost (no weeks): ' + instructorEntriesWithoutWeeks +
            '. Characters seen: ' + charactersSeen +
            '. Modes added: ' + modesAdded +
            '. Disciplines seen: ' + disciplinesSeen +
            '. Discipline instructorIds dropped: ' + disciplineInstructorFieldsDropped +
            '. Entries dropped: ' + disciplineInstructorEntriesDropped + '.'
        );

        if (instructorEntriesWithoutWeeks > 0) {
            console.warn(
                '[Database] v27: ' + instructorEntriesWithoutWeeks +
                ' instructor assignment(s) lost (no valid startWeek). ' +
                'Re-assign them via the class-discipline picker.'
            );
        }
        if (disciplineInstructorEntriesDropped > 0) {
            console.warn(
                '[Database] v27: ' + disciplineInstructorEntriesDropped +
                ' global discipline.instructorIds entr(y/ies) dropped.'
            );
        }

        data._dataVersion = 27;
    }

    function convertInstructorAssignment(academy, classId, instructorId,
                                         disciplineId, startWeek, endWeek) {
        if (!academy || !academy.enrolments) return 'invalid';
        if (!classId || !instructorId || !disciplineId) return 'invalid';

        var classKey = String(classId);
        var charKey = String(instructorId);
        var discKey = String(disciplineId);

        var byClass = academy.enrolments[classKey];
        if (!byClass || typeof byClass !== 'object' || Array.isArray(byClass)) {
            byClass = {};
            academy.enrolments[classKey] = byClass;
        }

        var intervals = byClass[charKey];
        if (!Array.isArray(intervals)) {
            intervals = [];
            byClass[charKey] = intervals;
        }

        for (var i = 0; i < intervals.length; i++) {
            var iv = intervals[i];
            if (!iv || typeof iv !== 'object') continue;
            if (String(iv.disciplineId) !== discKey) continue;

            var ivStart = (typeof iv.startWeek === 'number') ? iv.startWeek : null;
            var ivEnd = (iv.endWeek === null || iv.endWeek === undefined)
                ? Infinity
                : (typeof iv.endWeek === 'number' ? iv.endWeek : null);

            if (ivStart === null || ivEnd === null) continue;

            if (ivStart <= startWeek && ivEnd >= endWeek) {
                return 'already-present';
            }
        }

        intervals.push({
            disciplineId: discKey,
            startWeek: startWeek,
            endWeek: (endWeek === null || endWeek === undefined) ? null : endWeek,
            role: 'instructor'
        });

        return 'converted';
    }

    function migrateToVersion28(data) {
        if (!data.statsConfig ||
            typeof data.statsConfig !== 'object' ||
            Array.isArray(data.statsConfig)) {
            data._dataVersion = 28;
            return;
        }

        var classes = data.statsConfig.classes;
        if (!Array.isArray(classes)) {
            data._dataVersion = 28;
            return;
        }

        var ICON_REPLACEMENTS = Object.create(null);
        ICON_REPLACEMENTS['\u2694'] = '\u2020';
        ICON_REPLACEMENTS['\uD83C\uDFF9'] = '\u27b6';
        ICON_REPLACEMENTS['\uD83D\uDEE1'] = '\u25c8';
        ICON_REPLACEMENTS['\uD83D\uDCDA'] = '\u25a4';
        ICON_REPLACEMENTS['\uD83D\uDDE1'] = '\u2020';
        ICON_REPLACEMENTS['\u26A1'] = '\u2301';
        ICON_REPLACEMENTS['\u2699'] = '\u2731';
        ICON_REPLACEMENTS['\u2726'] = '\u2727';
        ICON_REPLACEMENTS['\u2694\uFE0F'] = '\u2020';
        ICON_REPLACEMENTS['\u26A1\uFE0F'] = '\u2301';
        ICON_REPLACEMENTS['\u2699\uFE0F'] = '\u2731';

        var recordsSeen = 0;
        var iconsRewritten = 0;
        var iconsAlreadyMonochrome = 0;
        var iconsCustom = 0;
        var recordsMalformed = 0;

        var monoKeys = ['\u2020', '\u27b6', '\u25c8', '\u25a4',
                        '\u2301', '\u2731', '\u2727'];

        for (var i = 0; i < classes.length; i++) {
            var record = classes[i];
            if (!record || typeof record !== 'object' || Array.isArray(record)) {
                recordsMalformed++;
                continue;
            }
            recordsSeen++;

            if (typeof record.icon !== 'string' || record.icon === '') continue;

            if (ICON_REPLACEMENTS[record.icon] !== undefined) {
                record.icon = ICON_REPLACEMENTS[record.icon];
                iconsRewritten++;
                continue;
            }

            var alreadyMono = false;
            for (var mk = 0; mk < monoKeys.length; mk++) {
                if (record.icon === monoKeys[mk]) { alreadyMono = true; break; }
            }
            if (alreadyMono) iconsAlreadyMonochrome++;
            else iconsCustom++;
        }

        console.log(
            '[Database] v28: stats-config icon normalisation. ' +
            'Records: ' + recordsSeen + '. Rewritten: ' + iconsRewritten +
            '. Already monochrome: ' + iconsAlreadyMonochrome +
            '. Custom: ' + iconsCustom +
            '. Malformed skipped: ' + recordsMalformed + '.'
        );

        data._dataVersion = 28;
    }

    function migrateToVersion29(data) {
        var academy = data.academy;

        if (!academy ||
            typeof academy !== 'object' ||
            Array.isArray(academy) ||
            !academy.graduatingClasses ||
            typeof academy.graduatingClasses !== 'object' ||
            Array.isArray(academy.graduatingClasses)) {
            data._dataVersion = 29;
            return;
        }

        var recordsSeen = 0;
        var fieldsDropped = 0;

        var classIds = Object.keys(academy.graduatingClasses);
        for (var i = 0; i < classIds.length; i++) {
            var record = academy.graduatingClasses[classIds[i]];
            if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
            recordsSeen++;

            if (Object.prototype.hasOwnProperty.call(record, 'instructorId')) {
                delete record.instructorId;
                fieldsDropped++;
            }
        }

        console.log(
            '[Database] v29: class-level instructorId retirement. ' +
            'Records: ' + recordsSeen + '. Fields dropped: ' + fieldsDropped + '.'
        );

        data._dataVersion = 29;
    }

    function migrateToVersion30(data) {
        var academy = data.academy;

        if (!academy ||
            typeof academy !== 'object' ||
            Array.isArray(academy) ||
            !academy.graduatingClasses ||
            typeof academy.graduatingClasses !== 'object' ||
            Array.isArray(academy.graduatingClasses)) {
            data._dataVersion = 30;
            return;
        }

        var MIN_DAY = 1;
        var MAX_DAY = 7;

        function normaliseRestDays(raw) {
            if (!Array.isArray(raw)) return null;
            var seen = Object.create(null);
            var result = [];
            for (var i = 0; i < raw.length; i++) {
                var n = Number(raw[i]);
                if (!Number.isInteger(n)) continue;
                if (n < MIN_DAY || n > MAX_DAY) continue;
                var key = String(n);
                if (seen[key]) continue;
                seen[key] = true;
                result.push(n);
            }
            result.sort(function(a, b) { return a - b; });
            return result;
        }

        var recordsSeen = 0;
        var fieldsAdded = 0;
        var fieldsNormalised = 0;
        var fieldsMalformed = 0;

        var classIds = Object.keys(academy.graduatingClasses);
        for (var i = 0; i < classIds.length; i++) {
            var record = academy.graduatingClasses[classIds[i]];
            if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
            recordsSeen++;

            if (!Object.prototype.hasOwnProperty.call(record, 'restDays')) {
                record.restDays = [];
                fieldsAdded++;
                continue;
            }

            var normalised = normaliseRestDays(record.restDays);
            if (normalised === null) {
                fieldsMalformed++;
                record.restDays = [];
                continue;
            }

            var before = record.restDays;
            var changed = false;
            if (before.length !== normalised.length) changed = true;
            else {
                for (var j = 0; j < before.length; j++) {
                    if (Number(before[j]) !== normalised[j]) { changed = true; break; }
                }
            }
            if (changed) {
                record.restDays = normalised;
                fieldsNormalised++;
            }
        }

        console.log(
            '[Database] v30: per-class restDays field. ' +
            'Classes: ' + recordsSeen + '. Added: ' + fieldsAdded +
            '. Normalised: ' + fieldsNormalised +
            '. Malformed: ' + fieldsMalformed + '.'
        );

        data._dataVersion = 30;
    }

    function migrateToVersion31(data) {
        var ROLE_STUDENT = 'student';
        var ROLE_INSTRUCTOR = 'instructor';

        var instructorModeSet = Object.create(null);

        if (Array.isArray(data.characters)) {
            for (var c = 0; c < data.characters.length; c++) {
                var char = data.characters[c];
                if (!char || typeof char !== 'object') continue;
                if (!char.id) continue;
                if (char.mode === 'instructor') {
                    instructorModeSet[String(char.id)] = true;
                }
            }
        }

        var intervalsSeen = 0;
        var alreadyTagged = 0;
        var taggedStudent = 0;
        var taggedInstructor = 0;
        var malformedIntervals = 0;
        var characterClassesAffected = Object.create(null);

        var academy = data.academy;
        var enrolments = academy && academy.enrolments;

        if (enrolments && typeof enrolments === 'object' && !Array.isArray(enrolments)) {
            var classIds = Object.keys(enrolments);

            for (var ci = 0; ci < classIds.length; ci++) {
                var classId = classIds[ci];
                var byClass = enrolments[classId];

                if (!byClass || typeof byClass !== 'object' || Array.isArray(byClass)) {
                    continue;
                }

                var charIds = Object.keys(byClass);

                for (var chi = 0; chi < charIds.length; chi++) {
                    var charId = charIds[chi];
                    var intervals = byClass[charId];

                    if (!Array.isArray(intervals)) continue;

                    var isInstructorMode = instructorModeSet[String(charId)] === true;

                    for (var iv = 0; iv < intervals.length; iv++) {
                        var interval = intervals[iv];

                        if (!interval || typeof interval !== 'object' || Array.isArray(interval)) {
                            malformedIntervals++;
                            continue;
                        }

                        intervalsSeen++;

                        if (interval.role === ROLE_STUDENT ||
                            interval.role === ROLE_INSTRUCTOR) {
                            alreadyTagged++;
                            continue;
                        }

                        if (isInstructorMode) {
                            interval.role = ROLE_INSTRUCTOR;
                            taggedInstructor++;

                            var key = String(charId);
                            if (!characterClassesAffected[key]) {
                                characterClassesAffected[key] = [];
                            }
                            if (characterClassesAffected[key].indexOf(String(classId)) === -1) {
                                characterClassesAffected[key].push(String(classId));
                            }
                        } else {
                            interval.role = ROLE_STUDENT;
                            taggedStudent++;
                        }
                    }
                }
            }
        }

        var promotedCharacters = Object.keys(characterClassesAffected);

        console.log(
            '[Database] v31: enrolment role tagging. ' +
            'Intervals: ' + intervalsSeen + '. Already tagged: ' + alreadyTagged +
            '. Tagged student: ' + taggedStudent +
            '. Tagged instructor: ' + taggedInstructor +
            '. Malformed skipped: ' + malformedIntervals +
            '. Characters promoted to instructor: ' + promotedCharacters.length + '.'
        );

        for (var p = 0; p < promotedCharacters.length; p++) {
            var pcId = promotedCharacters[p];
            var pcClasses = characterClassesAffected[pcId];
            console.warn(
                '[Database] v31: character ' + pcId +
                ' marked as instructor for ' + pcClasses.length +
                ' class(es): ' + pcClasses.join(', ') +
                '. Use the instructor repair view to unmark if wrong.'
            );
        }

        data._dataVersion = 31;
    }

    function migrateToVersion32(data) {
        if (!Array.isArray(data.departments)) {
            data.departments = [];
        }
        data._dataVersion = 32;
    }

    function migrateToVersion33(data) {
        if (!Array.isArray(data.teams)) {
            data._dataVersion = 33;
            return;
        }

        var teamsSeen = 0;
        var alreadyPerioded = 0;
        var migratedFromHistory = 0;
        var migratedFromScalars = 0;
        var skippedNoName = 0;

        function readString(value) {
            if (value === undefined || value === null) return '';
            return String(value);
        }

        function readNonEmptyString(value) {
            var s = readString(value).trim();
            return s === '' ? '' : s;
        }

        function readTacticalStyle(team) {
            if (team.tacticalStyle !== undefined) return readString(team.tacticalStyle);
            if (team.style !== undefined) return readString(team.style);
            return '';
        }

        function readSpecialisations(team) {
            if (!Array.isArray(team.specialisations)) return [];
            var seen = Object.create(null);
            var out = [];
            for (var i = 0; i < team.specialisations.length; i++) {
                var id = readNonEmptyString(team.specialisations[i]);
                if (id === '') continue;
                if (seen[id] === true) continue;
                seen[id] = true;
                out.push(id);
            }
            return out;
        }

        function normalisePeriodForStorage(value) {
            var parsed = parseStrictPositiveInteger(value);
            if (parsed === null) return '';
            return String(parsed);
        }

        for (var i = 0; i < data.teams.length; i++) {
            var team = data.teams[i];
            if (!team || typeof team !== 'object' || Array.isArray(team)) continue;
            teamsSeen++;

            if (Array.isArray(team.periods) && team.periods.length > 0) {
                alreadyPerioded++;
                if (team.nameHistory !== undefined) delete team.nameHistory;
                if (team.style !== undefined) delete team.style;
                if (team.specialisations !== undefined) delete team.specialisations;
                continue;
            }

            var name = readNonEmptyString(team.name);
            if (name === '') {
                team.periods = Array.isArray(team.periods) ? team.periods : [];
                skippedNoName++;
                continue;
            }

            var style = readTacticalStyle(team);
            var specs = readSpecialisations(team);
            var topStart = normalisePeriodForStorage(team.startPeriod);
            var topEnd = normalisePeriodForStorage(team.endPeriod);

            var periods = [];

            var history = Array.isArray(team.nameHistory) ? team.nameHistory : [];

            if (history.length > 0) {
                for (var h = 0; h < history.length; h++) {
                    var entry = history[h];
                    if (!entry || typeof entry !== 'object') continue;

                    var histName = readNonEmptyString(entry.name);
                    if (histName === '') continue;

                    var histStart = normalisePeriodForStorage(entry.startPeriod);
                    var histEnd = normalisePeriodForStorage(entry.endPeriod);

                    if (histStart === '') continue;

                    periods.push({
                        startPeriod: histStart,
                        endPeriod: histEnd,
                        name: histName,
                        tacticalStyle: style,
                        specialisations: specs.slice()
                    });
                }
            }

            if (periods.length === 0) {
                var start = topStart;
                if (start === '') start = String(new Date().getFullYear());

                periods.push({
                    startPeriod: start,
                    endPeriod: topEnd,
                    name: name,
                    tacticalStyle: style,
                    specialisations: specs.slice()
                });

                migratedFromScalars++;
            } else {
                migratedFromHistory++;

                periods.sort(function(a, b) {
                    return parseInt(a.startPeriod, 10) -
                           parseInt(b.startPeriod, 10);
                });

                for (var p = 0; p < periods.length; p++) {
                    var isLast = (p === periods.length - 1);
                    if (isLast) continue;
                    if (periods[p].endPeriod === '') {
                        var nextStart = parseInt(periods[p + 1].startPeriod, 10);
                        if (isFinite(nextStart) && nextStart > 1) {
                            periods[p].endPeriod = String(nextStart - 1);
                        }
                    }
                }
            }

            team.periods = periods;

            var firstPeriod = periods[0];
            var lastPeriod = periods[periods.length - 1];
            team.name = lastPeriod.name;
            team.startPeriod = firstPeriod.startPeriod;
            team.endPeriod = lastPeriod.endPeriod;

            if (team.nameHistory !== undefined) delete team.nameHistory;
            if (team.style !== undefined) delete team.style;
            if (team.specialisations !== undefined) delete team.specialisations;
        }

        console.log(
            '[Database] v33: team periods model. ' +
            'Teams: ' + teamsSeen + '. Already perioded: ' + alreadyPerioded +
            '. From history: ' + migratedFromHistory +
            '. From scalars: ' + migratedFromScalars +
            '. Skipped (no name): ' + skippedNoName + '.'
        );

        if (skippedNoName > 0) {
            console.warn(
                '[Database] v33: ' + skippedNoName +
                ' team(s) had no name. Records preserved. Open each team ' +
                'to fix its name, or delete it.'
            );
        }

        data._dataVersion = 33;
    }

    function migrateToVersion34(data) {
        if (!Array.isArray(data.teams)) {
            data._dataVersion = 34;
            return;
        }

        var TeamConstants = requireModule('TeamConstants', [
            'normalizeTeamType'
        ]);

        var teamsSeen = 0;
        var normalised = 0;
        var alreadyCanonical = 0;
        var unparseable = 0;

        for (var i = 0; i < data.teams.length; i++) {
            var team = data.teams[i];
            if (!team || typeof team !== 'object' || Array.isArray(team)) {
                continue;
            }
            teamsSeen++;

            if (typeof team.type !== 'string') {
                unparseable++;
                continue;
            }

            var canonical = TeamConstants.normalizeTeamType(team.type);
            if (canonical === null) {
                unparseable++;
                continue;
            }
            if (canonical === team.type) {
                alreadyCanonical++;
                continue;
            }

            team.type = canonical;
            normalised++;
        }

        console.log(
            '[Database] v34: team type normalisation. ' +
            'Teams: ' + teamsSeen + '. ' +
            'Normalised: ' + normalised + '. ' +
            'Already canonical: ' + alreadyCanonical + '. ' +
            'Unparseable (left untouched): ' + unparseable + '.'
        );

        if (unparseable > 0) {
            console.warn(
                '[Database] v34: ' + unparseable + ' team(s) have a ' +
                'type that TeamConstants.normalizeTeamType could not ' +
                'resolve. Records preserved. Open each team to set a ' +
                'valid type, or delete it.'
            );
        }

        data._dataVersion = 34;
    }

    /**
     * v35 — Team `nameIsAuto` flag.
     *
     * Records whether a team's current display name was generated
     * by TeamNaming (auto) or typed by a user (manual). The flag
     * resolves the two-owners-of-name problem between the form's
     * top-of-form field and the periods editor.
     *
     * DEFAULT FOR EXISTING RECORDS: true.
     *
     *   Pre-v35 teams have no record of user-vs-generated
     *   provenance, so the migration cannot recover the true
     *   value. `true` means "treat the current name as generated":
     *   a subsequent editor rename wins over the top field. This
     *   is the safer default, because it lets a user retitle the
     *   last period in the editor and see the change preserved on
     *   save. A user who typed the name in the top field retypes
     *   it on the next save, which flips the flag to false via
     *   the writer in team-events.js. The alternative default
     *   (false) would re-open the corruption the flag exists to
     *   fix.
     *
     * CREATE-TIME DEFAULT: true (see TeamCore.createTeam). A newly
     * created team with no name input has an empty generated name
     * until the user types one.
     *
     * IDEMPOTENT: teams that already carry a boolean nameIsAuto
     * are not rewritten.
     */
    function migrateToVersion35(data) {
        if (!Array.isArray(data.teams)) {
            data._dataVersion = 35;
            return;
        }

        var teamsSeen = 0;
        var flagAdded = 0;
        var flagPreserved = 0;

        for (var i = 0; i < data.teams.length; i++) {
            var team = data.teams[i];
            if (!team || typeof team !== 'object' || Array.isArray(team)) {
                continue;
            }
            teamsSeen++;

            if (typeof team.nameIsAuto === 'boolean') {
                flagPreserved++;
                continue;
            }

            team.nameIsAuto = true;
            flagAdded++;
        }

        console.log(
            '[Database] v35: team nameIsAuto flag. ' +
            'Teams: ' + teamsSeen + '. ' +
            'Added (defaulted true): ' + flagAdded + '. ' +
            'Preserved (already boolean): ' + flagPreserved + '.'
        );

        data._dataVersion = 35;
    }


    /**
     * v36 — Move legacy character.parentIds links into the dedicated
     * parentChildEdges collection. The old arrays are intentionally
     * retained for one compatibility cycle; they are no longer the
     * source of truth for newly created family links.
     *
     * Legacy parentIds did not encode biological/adoptive status,
     * parental role, or dates. The migration therefore uses
     * parentType="unknown" and parentRole="parent" rather than
     * inventing facts. Existing social.relationships are untouched.
     *
     * Idempotency: an existing edge with the same parent/child pair
     * prevents a duplicate, even if the migration is re-run.
     */
    function migrateToVersion36(data) {
        if (!Array.isArray(data.parentChildEdges)) {
            data.parentChildEdges = [];
        }

        var edges = data.parentChildEdges;
        var seenPairs = Object.create(null);
        var existing = 0;
        var migrated = 0;
        var malformed = 0;

        function pairKey(parentId, childId) {
            return JSON.stringify([String(parentId), String(childId)]);
        }

        for (var e = 0; e < edges.length; e++) {
            var edge = edges[e];
            if (!edge || typeof edge !== 'object' || Array.isArray(edge)) {
                malformed++;
                continue;
            }
            if (edge.parentId === undefined || edge.childId === undefined) {
                continue;
            }
            seenPairs[pairKey(edge.parentId, edge.childId)] = true;
            existing++;
        }

        var characters = Array.isArray(data.characters)
            ? data.characters : [];

        for (var c = 0; c < characters.length; c++) {
            var child = characters[c];
            if (!child || typeof child !== 'object' ||
                !Array.isArray(child.parentIds)) {
                continue;
            }

            for (var p = 0; p < child.parentIds.length; p++) {
                var parentId = child.parentIds[p];
                if (parentId === undefined || parentId === null ||
                    String(parentId).trim() === '') {
                    malformed++;
                    continue;
                }

                var parentIdStr = String(parentId);
                var childIdStr = String(child.id || '');
                if (!childIdStr || parentIdStr === childIdStr) {
                    malformed++;
                    continue;
                }

                var key = pairKey(parentIdStr, childIdStr);
                if (seenPairs[key]) {
                    continue;
                }

                edges.push({
                    id: 'family_legacy_' + parentIdStr.length + '_' +
                        encodeURIComponent(parentIdStr) + '_' +
                        childIdStr.length + '_' + encodeURIComponent(childIdStr),
                    parentId: parentIdStr,
                    childId: childIdStr,
                    parentType: 'unknown',
                    parentRole: 'parent',
                    startYear: null,
                    endYear: null,
                    status: 'ongoing',
                    notes: '',
                    source: 'legacy-parentIds'
                });
                seenPairs[key] = true;
                migrated++;
            }
        }

        console.log(
            '[Database] v36: family edge migration. ' +
            'Existing edges: ' + existing + '. ' +
            'Migrated from parentIds: ' + migrated + '. ' +
            'Malformed references skipped: ' + malformed + '.'
        );

        data._dataVersion = 36;
    }

    // ============================================================
    // NORMALISE DATA STRUCTURE
    // ============================================================

    function normaliseDataStructure(data) {
        var repaired = false;

        if (!Array.isArray(data.tournaments)) { data.tournaments = []; repaired = true; }
        if (!Array.isArray(data.characters)) { data.characters = []; repaired = true; }
        if (!Array.isArray(data.parentChildEdges)) { data.parentChildEdges = []; repaired = true; }
        if (!Array.isArray(data.teams)) { data.teams = []; repaired = true; }
        if (!Array.isArray(data.departments)) { data.departments = []; repaired = true; }
        if (!Array.isArray(data.missions)) { data.missions = []; repaired = true; }
        if (!Array.isArray(data.activities)) { data.activities = []; repaired = true; }
        if (!Array.isArray(data.classes)) { data.classes = []; repaired = true; }
        if (!Array.isArray(data.locations)) { data.locations = []; repaired = true; }

        if (data.locationSchedules !== undefined) {
            delete data.locationSchedules;
            repaired = true;
        }

        if (data.currentYear === undefined || data.currentYear === null) {
            data.currentYear = new Date().getFullYear();
            repaired = true;
        }
        if (data.currentWeek === undefined || data.currentWeek === null) {
            data.currentWeek = 1;
            repaired = true;
        }

        data.characters.forEach(function(char) {
            if (!Array.isArray(char.classIds)) { char.classIds = []; repaired = true; }
            if (!char.personality || typeof char.personality !== 'object' || Array.isArray(char.personality)) {
                char.personality = {}; repaired = true;
            }
            if (!char.specialMoves || typeof char.specialMoves !== 'object' || Array.isArray(char.specialMoves)) {
                char.specialMoves = { physical: [], magical: [] };
                repaired = true;
            } else {
                if (!Array.isArray(char.specialMoves.physical)) {
                    char.specialMoves.physical = []; repaired = true;
                }
                if (!Array.isArray(char.specialMoves.magical)) {
                    char.specialMoves.magical = []; repaired = true;
                }
            }
            if (char.attraction === undefined) { char.attraction = ''; repaired = true; }
            if (char.sexuality === undefined) { char.sexuality = ''; repaired = true; }

            if (typeof char.hp !== 'number' || isNaN(char.hp) || char.hp < 0) {
                char.hp = 0; repaired = true;
            }
            if (typeof char.mp !== 'number' || isNaN(char.mp) || char.mp < 0) {
                char.mp = 0; repaired = true;
            }
            if (typeof char.combatNotes !== 'string') {
                char.combatNotes = ''; repaired = true;
            }
            if (!Array.isArray(char.weapons)) {
                char.weapons = []; repaired = true;
            } else {
                var needsWeaponRepair = false;
                char.weapons.forEach(function(w) {
                    if (!w || typeof w !== 'object') { needsWeaponRepair = true; return; }
                    if (typeof w.id !== 'string' || !w.id) { needsWeaponRepair = true; }
                    if (typeof w.name !== 'string') { needsWeaponRepair = true; }
                    if (typeof w.type !== 'string') { needsWeaponRepair = true; }
                    if (typeof w.notes !== 'string') { needsWeaponRepair = true; }
                });
                if (needsWeaponRepair) {
                    char.weapons = char.weapons.filter(function(w) {
                        return w && typeof w === 'object';
                    }).map(function(w) {
                        return {
                            id:    typeof w.id === 'string' && w.id ? w.id : ('weapon_' + Math.random().toString(36).slice(2, 10)),
                            name:  typeof w.name === 'string' ? w.name : '',
                            type:  typeof w.type === 'string' ? w.type : 'sharp',
                            notes: typeof w.notes === 'string' ? w.notes : ''
                        };
                    });
                    repaired = true;
                }
            }
        });

        data.teams.forEach(function(team) {
            if (team.type === 'academic' && team.classId === undefined) {
                team.classId = null; repaired = true;
            }
            if (team.teamNumber === undefined) {
                team.teamNumber = ''; repaired = true;
            }
            // v35 shape guard: every team must carry a boolean
            // nameIsAuto. The migration sets it; this catches a
            // record written by an older client between migration
            // and the first save.
            if (typeof team.nameIsAuto !== 'boolean') {
                team.nameIsAuto = true;
                repaired = true;
            }
        });

        (function ensureDepartmentShape() {
            if (!Array.isArray(data.departments)) return;
            var kept = [];
            for (var i = 0; i < data.departments.length; i++) {
                var dept = data.departments[i];
                if (!dept || typeof dept !== 'object' || Array.isArray(dept)) {
                    repaired = true;
                    continue;
                }
                if (typeof dept.id !== 'string' || dept.id === '') {
                    repaired = true;
                    continue;
                }
                if (!Array.isArray(dept.members)) { dept.members = []; repaired = true; }
                if (typeof dept.name !== 'string') { dept.name = ''; repaired = true; }
                if (dept.description === undefined || dept.description === null) {
                    dept.description = ''; repaired = true;
                }
                if (dept.headId === undefined) { dept.headId = null; repaired = true; }
                kept.push(dept);
            }
            if (kept.length !== data.departments.length) {
                data.departments = kept;
            }
        })();

        if (!data.curriculum || typeof data.curriculum !== 'object' || Array.isArray(data.curriculum)) {
            data.curriculum = getDefaultCurriculumData();
            repaired = true;
        } else {
            if (data.curriculum.schedules !== undefined) { delete data.curriculum.schedules; repaired = true; }
            if (data.curriculum.locationSchedules !== undefined) { delete data.curriculum.locationSchedules; repaired = true; }
            if (data.curriculum.metadata !== undefined) { delete data.curriculum.metadata; repaired = true; }
            var curriculumMerge = deepMergeDefaults(data.curriculum, getDefaultCurriculumData());
            data.curriculum = curriculumMerge.merged;
            if (curriculumMerge.changed) repaired = true;
        }

        if (!data.social || typeof data.social !== 'object' || Array.isArray(data.social)) {
            data.social = getDefaultSocialData();
            repaired = true;
        } else {
            var socialMerge = deepMergeDefaults(data.social, getDefaultSocialData());
            data.social = socialMerge.merged;
            if (socialMerge.changed) repaired = true;
        }

        if (!data.statsConfig || typeof data.statsConfig !== 'object' || Array.isArray(data.statsConfig)) {
            data.statsConfig = getDefaultStatsConfig();
            repaired = true;
        } else {
            var statsMerge = deepMergeDefaults(data.statsConfig, getDefaultStatsConfig());
            data.statsConfig = statsMerge.merged;
            if (statsMerge.changed) repaired = true;
        }

        if (!data.academy || typeof data.academy !== 'object' || Array.isArray(data.academy)) {
            data.academy = getDefaultAcademyData();
            repaired = true;
        } else {
            var academyMerge = deepMergeDefaults(data.academy, getDefaultAcademyData());
            data.academy = academyMerge.merged;
            if (academyMerge.changed) repaired = true;
            if (data.academy.classStudents !== undefined) {
                delete data.academy.classStudents;
                repaired = true;
            }
        }

        if (!data.academy.classDisciplines || typeof data.academy.classDisciplines !== 'object' || Array.isArray(data.academy.classDisciplines)) {
            data.academy.classDisciplines = {}; repaired = true;
        }
        if (!data.academy.teachingGroups || typeof data.academy.teachingGroups !== 'object' || Array.isArray(data.academy.teachingGroups)) {
            data.academy.teachingGroups = {}; repaired = true;
        }
        if (!data.academy.teachingGroupSequences || typeof data.academy.teachingGroupSequences !== 'object' || Array.isArray(data.academy.teachingGroupSequences)) {
            data.academy.teachingGroupSequences = {}; repaired = true;
        }
        if (!data.academy.teachingSessions || typeof data.academy.teachingSessions !== 'object' || Array.isArray(data.academy.teachingSessions)) {
            data.academy.teachingSessions = {}; repaired = true;
        }

        (function ensureEnrolmentRoleTags() {
            var ROLE_STUDENT = 'student';
            var ROLE_INSTRUCTOR = 'instructor';

            if (!data.academy ||
                !data.academy.enrolments ||
                typeof data.academy.enrolments !== 'object' ||
                Array.isArray(data.academy.enrolments)) {
                return;
            }

            var enrolments = data.academy.enrolments;
            var classIds = Object.keys(enrolments);

            for (var ci = 0; ci < classIds.length; ci++) {
                var byClass = enrolments[classIds[ci]];
                if (!byClass || typeof byClass !== 'object' || Array.isArray(byClass)) continue;

                var charIds = Object.keys(byClass);
                for (var chi = 0; chi < charIds.length; chi++) {
                    var intervals = byClass[charIds[chi]];
                    if (!Array.isArray(intervals)) continue;

                    for (var iv = 0; iv < intervals.length; iv++) {
                        var interval = intervals[iv];
                        if (!interval || typeof interval !== 'object' || Array.isArray(interval)) continue;
                        if (interval.role === ROLE_STUDENT ||
                            interval.role === ROLE_INSTRUCTOR) continue;
                        interval.role = ROLE_STUDENT;
                        repaired = true;
                    }
                }
            }
        })();

        if (data.academy.weeklyTeams &&
            typeof data.academy.weeklyTeams === 'object' &&
            !Array.isArray(data.academy.weeklyTeams)) {
            Object.keys(data.academy.weeklyTeams).forEach(function(classId) {
                var byClass = data.academy.weeklyTeams[classId];
                if (!byClass || typeof byClass !== 'object' || Array.isArray(byClass)) return;
                Object.keys(byClass).forEach(function(teamId) {
                    var record = byClass[teamId];
                    if (!record || typeof record !== 'object' || Array.isArray(record)) return;
                    if (record.members !== undefined) {
                        delete record.members;
                        repaired = true;
                    }
                });
            });
        }

        data.teams.forEach(function(team) {
            if (!team || typeof team !== 'object') return;
            if (!Array.isArray(team.members)) return;

            for (var i = 0; i < team.members.length; i++) {
                var member = team.members[i];
                if (!member || typeof member !== 'object' || Array.isArray(member)) continue;

                if (!Array.isArray(member.intervals)) {
                    var joinStr = (member.joinPeriod !== undefined && member.joinPeriod !== null)
                        ? String(member.joinPeriod) : '';
                    var leaveStr = (member.leavePeriod !== undefined && member.leavePeriod !== null)
                        ? String(member.leavePeriod) : '';
                    if (joinStr !== '' || leaveStr !== '') {
                        member.intervals = [{ joinPeriod: joinStr, leavePeriod: leaveStr }];
                    } else {
                        member.intervals = [];
                    }
                    delete member.joinPeriod;
                    delete member.leavePeriod;
                    repaired = true;
                }

                if (member.memberId === undefined ||
                    member.memberId === null ||
                    String(member.memberId).trim() === '') {
                    member.memberId = 'mem_' + Date.now() + '_' +
                        Math.random().toString(36).slice(2, 8);
                    repaired = true;
                }
            }
        });

        (function ensureEliminationYears() {
            var fallbackYear = (typeof data.currentYear === 'number' &&
                                isFinite(data.currentYear) &&
                                data.currentYear > 0)
                ? Math.floor(data.currentYear)
                : new Date().getFullYear();

            var classes = (data.academy && data.academy.graduatingClasses)
                ? data.academy.graduatingClasses : {};
            var tournaments = Array.isArray(data.tournaments) ? data.tournaments : [];

            function findClassYear(classId) {
                if (!classId) return null;
                var cls = classes[classId];
                if (!cls) return null;
                var y = parseInt(cls.year, 10);
                return isNaN(y) ? null : y;
            }

            function findTournamentYear(tournamentId) {
                if (!tournamentId) return null;
                for (var i = 0; i < tournaments.length; i++) {
                    var t = tournaments[i];
                    if (t && String(t.id) === String(tournamentId)) {
                        return findClassYear(t.graduatingClassId);
                    }
                }
                return null;
            }

            if (!Array.isArray(data.characters)) return;

            data.characters.forEach(function(char) {
                if (!char || !Array.isArray(char.eliminations)) return;

                char.eliminations.forEach(function(elim) {
                    if (!elim || typeof elim !== 'object') return;
                    if (typeof elim.year === 'number' &&
                        isFinite(elim.year) && elim.year > 0) return;

                    var resolved = null;
                    if (elim.tournamentId) {
                        resolved = findTournamentYear(elim.tournamentId);
                    }
                    if (resolved === null) {
                        var ids = Array.isArray(char.classIds) ? char.classIds : [];
                        if (ids.length === 1) {
                            resolved = findClassYear(ids[0]);
                        }
                    }
                    if (resolved === null) resolved = fallbackYear;

                    elim.year = resolved;
                    repaired = true;
                });
            });
        })();

        (function ensureDisciplineShape() {
            var CV = window.CalendarValidation;
            var hasParser = CV && typeof CV.parseWeek === 'function';

            if (!data.curriculum ||
                typeof data.curriculum !== 'object' ||
                Array.isArray(data.curriculum)) {
                return;
            }

            var disciplines = data.curriculum.disciplines;
            if (!Array.isArray(disciplines)) return;

            function coerceWeek(record, field) {
                var v = record[field];
                if (v === undefined || v === null) return false;
                if (typeof v === 'number' && Number.isInteger(v)) return false;
                if (!hasParser) return false;
                var parsed = CV.parseWeek(v);
                if (parsed === null) return false;
                record[field] = parsed;
                return true;
            }

            function coerceNumeric(record, field) {
                var v = record[field];
                if (v === undefined || v === null) return false;
                if (typeof v === 'number' && isFinite(v)) return false;
                var num = Number(v);
                if (!isFinite(num)) return false;
                record[field] = num;
                return true;
            }

            for (var i = 0; i < disciplines.length; i++) {
                var record = disciplines[i];
                if (!record || typeof record !== 'object' || Array.isArray(record)) continue;

                if (coerceWeek(record, 'startWeek')) repaired = true;
                if (coerceWeek(record, 'endWeek')) repaired = true;

                if (Object.prototype.hasOwnProperty.call(record, 'curriculum')) {
                    delete record.curriculum; repaired = true;
                }
                if (Object.prototype.hasOwnProperty.call(record, 'maxStudents')) {
                    delete record.maxStudents; repaired = true;
                }
                if (Object.prototype.hasOwnProperty.call(record, 'gradingSystem')) {
                    delete record.gradingSystem; repaired = true;
                }
                if (Object.prototype.hasOwnProperty.call(record, 'instructorId')) {
                    delete record.instructorId; repaired = true;
                }
                if (Object.prototype.hasOwnProperty.call(record, 'instructorIds')) {
                    delete record.instructorIds; repaired = true;
                }

                if (record.type === undefined || record.type === null || record.type === '') {
                    record.type = 'mandatory'; repaired = true;
                }

                if (coerceNumeric(record, 'weeklyHours')) repaired = true;
                if (coerceNumeric(record, 'weight')) repaired = true;
            }
        })();

        (function ensureClassDisciplineMarkerShape() {
            if (!data.academy ||
                !data.academy.classDisciplines ||
                typeof data.academy.classDisciplines !== 'object' ||
                Array.isArray(data.academy.classDisciplines)) {
                return;
            }

            var disciplineTypeById = Object.create(null);
            if (data.curriculum && Array.isArray(data.curriculum.disciplines)) {
                for (var di = 0; di < data.curriculum.disciplines.length; di++) {
                    var d = data.curriculum.disciplines[di];
                    if (!d || typeof d !== 'object' || !d.id) continue;
                    var t = (typeof d.type === 'string' && d.type !== '')
                        ? d.type : 'mandatory';
                    disciplineTypeById[String(d.id)] = t;
                }
            }

            var classIds = Object.keys(data.academy.classDisciplines);
            for (var ci = 0; ci < classIds.length; ci++) {
                var classId = classIds[ci];
                var byClass = data.academy.classDisciplines[classId];
                if (!byClass || typeof byClass !== 'object' || Array.isArray(byClass)) {
                    delete data.academy.classDisciplines[classId];
                    repaired = true;
                    continue;
                }

                var disciplineIds = Object.keys(byClass);
                var kept = 0;
                for (var di2 = 0; di2 < disciplineIds.length; di2++) {
                    var disciplineId = disciplineIds[di2];
                    var record = byClass[disciplineId];
                    if (!record || typeof record !== 'object' || Array.isArray(record)) {
                        delete byClass[disciplineId];
                        repaired = true;
                        continue;
                    }

                    var needsRewrite = false;

                    var retired = [
                        'startWeek', 'endWeek', 'weeklyHours', 'weight',
                        'gradeSchemeId', 'assessmentWeights', 'instructorIds'
                    ];
                    for (var rf = 0; rf < retired.length; rf++) {
                        if (Object.prototype.hasOwnProperty.call(record, retired[rf])) {
                            delete record[retired[rf]];
                            needsRewrite = true;
                        }
                    }

                    if (record.classId === undefined ||
                        String(record.classId) !== String(classId)) {
                        record.classId = String(classId);
                        needsRewrite = true;
                    }
                    if (record.disciplineId === undefined ||
                        String(record.disciplineId) !== String(disciplineId)) {
                        record.disciplineId = String(disciplineId);
                        needsRewrite = true;
                    }
                    if (typeof record.mandatory !== 'boolean') {
                        var knownType = disciplineTypeById[String(disciplineId)];
                        record.mandatory = (knownType === 'mandatory');
                        needsRewrite = true;
                    }
                    if (typeof record.createdAt !== 'string' || record.createdAt === '') {
                        record.createdAt = new Date().toISOString();
                        needsRewrite = true;
                    }
                    if (typeof record.updatedAt !== 'string' || record.updatedAt === '') {
                        record.updatedAt = new Date().toISOString();
                        needsRewrite = true;
                    }

                    if (needsRewrite) repaired = true;
                    kept++;
                }

                if (kept === 0) {
                    delete data.academy.classDisciplines[classId];
                    repaired = true;
                }
            }
        })();

        (function ensureStatsConfigMonochromeIcons() {
            if (!data.statsConfig ||
                typeof data.statsConfig !== 'object' ||
                Array.isArray(data.statsConfig)) {
                return;
            }

            var classes = data.statsConfig.classes;
            if (!Array.isArray(classes)) return;

            var ICON_REPLACEMENTS = Object.create(null);
            ICON_REPLACEMENTS['\u2694'] = '\u2020';
            ICON_REPLACEMENTS['\uD83C\uDFF9'] = '\u27b6';
            ICON_REPLACEMENTS['\uD83D\uDEE1'] = '\u25c8';
            ICON_REPLACEMENTS['\uD83D\uDCDA'] = '\u25a4';
            ICON_REPLACEMENTS['\uD83D\uDDE1'] = '\u2020';
            ICON_REPLACEMENTS['\u26A1'] = '\u2301';
            ICON_REPLACEMENTS['\u2699'] = '\u2731';
            ICON_REPLACEMENTS['\u2726'] = '\u2727';
            ICON_REPLACEMENTS['\u2694\uFE0F'] = '\u2020';
            ICON_REPLACEMENTS['\u26A1\uFE0F'] = '\u2301';
            ICON_REPLACEMENTS['\u2699\uFE0F'] = '\u2731';

            for (var i = 0; i < classes.length; i++) {
                var record = classes[i];
                if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
                if (typeof record.icon !== 'string' || record.icon === '') continue;
                if (ICON_REPLACEMENTS[record.icon] !== undefined) {
                    record.icon = ICON_REPLACEMENTS[record.icon];
                    repaired = true;
                }
            }
        })();

        (function ensureClassNoInstructorField() {
            if (!data.academy ||
                !data.academy.graduatingClasses ||
                typeof data.academy.graduatingClasses !== 'object' ||
                Array.isArray(data.academy.graduatingClasses)) {
                return;
            }

            var classIds = Object.keys(data.academy.graduatingClasses);
            for (var i = 0; i < classIds.length; i++) {
                var record = data.academy.graduatingClasses[classIds[i]];
                if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
                if (Object.prototype.hasOwnProperty.call(record, 'instructorId')) {
                    delete record.instructorId;
                    repaired = true;
                }
            }
        })();

        (function ensureClassRestDays() {
            if (!data.academy ||
                !data.academy.graduatingClasses ||
                typeof data.academy.graduatingClasses !== 'object' ||
                Array.isArray(data.academy.graduatingClasses)) {
                return;
            }

            var MIN_DAY = 1;
            var MAX_DAY = 7;

            function normaliseRestDays(raw) {
                if (!Array.isArray(raw)) return null;
                var seen = Object.create(null);
                var result = [];
                for (var i = 0; i < raw.length; i++) {
                    var n = Number(raw[i]);
                    if (!Number.isInteger(n)) continue;
                    if (n < MIN_DAY || n > MAX_DAY) continue;
                    var key = String(n);
                    if (seen[key]) continue;
                    seen[key] = true;
                    result.push(n);
                }
                result.sort(function(a, b) { return a - b; });
                return result;
            }

            var classIds = Object.keys(data.academy.graduatingClasses);
            for (var i = 0; i < classIds.length; i++) {
                var record = data.academy.graduatingClasses[classIds[i]];
                if (!record || typeof record !== 'object' || Array.isArray(record)) continue;

                if (!Object.prototype.hasOwnProperty.call(record, 'restDays')) {
                    record.restDays = [];
                    repaired = true;
                    continue;
                }

                var normalised = normaliseRestDays(record.restDays);
                if (normalised === null) {
                    record.restDays = [];
                    repaired = true;
                    continue;
                }

                var before = record.restDays;
                var changed = false;
                if (before.length !== normalised.length) changed = true;
                else {
                    for (var j = 0; j < before.length; j++) {
                        if (Number(before[j]) !== normalised[j]) { changed = true; break; }
                    }
                }
                if (changed) {
                    record.restDays = normalised;
                    repaired = true;
                }
            }
        })();

        var classMap = data.academy && data.academy.graduatingClasses;
        var classMapSize = (classMap && typeof classMap === 'object' && !Array.isArray(classMap))
            ? Object.keys(classMap).length
            : 0;

        var skipClassPrune =
            data._skipClassPrune === true ||
            classMapSize === 0;

        if (skipClassPrune) {
            console.warn(
                '[Database] Skipping class-reference pruning: ' +
                (data._skipClassPrune === true
                    ? 'data._skipClassPrune is set.'
                    : 'academy.graduatingClasses is empty.') +
                ' If this is unexpected, check the class map before ' +
                'saving; otherwise stores may accumulate orphaned ' +
                'references.'
            );
        } else {
            var validClassIds = Object.create(null);
            Object.keys(classMap).forEach(function(id) {
                validClassIds[id] = true;
            });

            var prunedClassRefs = 0;
            data.characters.forEach(function(char) {
                if (!Array.isArray(char.classIds)) return;
                var before = char.classIds.length;
                char.classIds = char.classIds.filter(function(id) {
                    return validClassIds[id] === true;
                });
                if (char.classIds.length !== before) {
                    prunedClassRefs += (before - char.classIds.length);
                    repaired = true;
                }
            });

            if (prunedClassRefs > 0) {
                console.warn(
                    '[Database] normaliseDataStructure pruned ' +
                    prunedClassRefs + ' orphaned classId reference(s).'
                );
            }

            if (data.academy.weeklyTeams && typeof data.academy.weeklyTeams === 'object') {
                Object.keys(data.academy.weeklyTeams).forEach(function(classId) {
                    if (!validClassIds[classId]) {
                        delete data.academy.weeklyTeams[classId];
                        repaired = true;
                    }
                });
            }

            function pruneByClassId(storeName) {
                var store = data.academy[storeName];
                if (!store || typeof store !== 'object') return;
                Object.keys(store).forEach(function(recordId) {
                    var record = store[recordId];
                    if (!record || typeof record !== 'object') return;
                    if (record.classId && !validClassIds[record.classId]) {
                        delete store[recordId];
                        repaired = true;
                    }
                });
            }
            pruneByClassId('grades');
            pruneByClassId('rankings');

            function pruneClassBucket(storeName) {
                var store = data.academy[storeName];
                if (!store || typeof store !== 'object') return;
                Object.keys(store).forEach(function(classId) {
                    if (!validClassIds[classId]) {
                        delete store[classId];
                        repaired = true;
                    }
                });
            }
            pruneClassBucket('enrolments');
            pruneClassBucket('socialScores');
            pruneClassBucket('classDisciplines');
        }

        return repaired;
    }

    // ============================================================
    // CREATE SAFE COPY
    // ============================================================

    function createSafeCopy(data) {
        if (data === null || typeof data !== 'object') {
            throw new Error('Cannot clone non-object data');
        }
        return deepClone(data);
    }

    // ============================================================
    // LOAD DATA
    // ============================================================

    function loadData() {
        if (_loadPromise) return _loadPromise;

        _loadError = null;
        _loadPromise = new Promise(function(resolve, reject) {
            if (!_indexedDB || _dbStatus !== 'ready') {
                var error = new Error('Database not available');
                _loadError = error;
                _loadPromise = null;
                reject(error);
                return;
            }
            doLoadData(resolve, reject);
        });

        return _loadPromise;
    }

    function doLoadData(resolve, reject) {
        try {
            var transaction = _indexedDB.transaction([STORE_NAME], 'readonly');
            var store = transaction.objectStore(STORE_NAME);
            var request = store.get('mainData');

            request.onsuccess = function() {
                try {
                    var rawRecord = null;
                    var dataLoaded = false;

                    if (request.result && request.result.data) {
                        rawRecord = request.result.data;
                        _data = createSafeCopy(rawRecord);
                        dataLoaded = true;
                    }

                    if (!dataLoaded) {
                        _data = getEmptyData();
                    }

                    var preMigrationVersion = _data._dataVersion;

                    var originalVersion;
                    try {
                        originalVersion = migrateData(_data);
                    } catch (migrationErr) {
                        _loadError = migrationErr;
                        _loadPromise = null;
                        reject(migrationErr);
                        return;
                    }

                    var repaired = normaliseDataStructure(_data);

                    window.data = _data;

                    var needsPersistence = false;
                    if (originalVersion !== undefined && originalVersion !== _data._dataVersion) {
                        needsPersistence = true;
                    }
                    if (repaired) needsPersistence = true;

                    var willMigrate =
                        originalVersion !== undefined &&
                        originalVersion !== _data._dataVersion;

                    var backupPromise = Promise.resolve(true);
                    if (willMigrate && rawRecord) {
                        backupPromise = writePreMigrationBackup(
                            preMigrationVersion,
                            rawRecord
                        ).then(function(backupWritten) {
                            if (!backupWritten) {
                                throw new Error(
                                    'Pre-migration backup failed. The database migration was not saved.'
                                );
                            }
                            return true;
                        });
                    }

                    var migrationPromise = backupPromise
                        .then(function() {
                            if (needsPersistence) {
                                return saveData();
                            }
                            return true;
                        });

                    migrationPromise
                        .then(function() {
                            _loadPromise = null;
                            resolve(_data);
                        })
                        .catch(function(err) {
                            _loadError = err;
                            _loadPromise = null;
                            reject(err);
                        });

                } catch (err) {
                    _loadError = err;
                    _loadPromise = null;
                    reject(err);
                }
            };
            request.onerror = function(event) {
                _loadError = event.target.error;
                _loadPromise = null;
                reject(event.target.error);
            };
            transaction.onerror = function(event) {
                _loadError = event.target.error;
                _loadPromise = null;
                reject(event.target.error);
            };
            transaction.onabort = function(event) {
                _loadError = event.target.error || new Error('IndexedDB transaction aborted');
                _loadPromise = null;
                reject(_loadError);
            };
        } catch (err) {
            _loadError = err;
            _loadPromise = null;
            reject(err);
        }
    }

    // ============================================================
    // SAVE DATA
    // ============================================================

    function saveData() {
        return new Promise(function(resolve, reject) {
            _saveWaiters.push({ resolve: resolve, reject: reject });
            processSaveQueue();
        });
    }

    function processSaveQueue() {
        if (_isSaving || _saveWaiters.length === 0) return;

        _isSaving = true;
        var currentWaiters = _saveWaiters;
        _saveWaiters = [];

        performSave()
            .then(function() {
                _isSaving = false;
                currentWaiters.forEach(function(waiter) {
                    try { waiter.resolve(true); } catch (err) {}
                });
                if (_saveWaiters.length > 0) processSaveQueue();
            })
            .catch(function(err) {
                _isSaving = false;
                currentWaiters.forEach(function(waiter) {
                    try { waiter.reject(err); } catch (rejectErr) {}
                });
                if (_saveWaiters.length > 0) processSaveQueue();
            });
    }

    function performSave() {
        return new Promise(function(resolve, reject) {
            if (!_indexedDB || _dbStatus !== 'ready') {
                reject(new Error('Database not available'));
                return;
            }

            var settled = false;
            function succeed() { if (settled) return; settled = true; resolve(); }
            function fail(error) {
                if (settled) return;
                settled = true;
                _dispatchSaveFailure(error);
                reject(error);
            }

            try {
                var sourceData = _data;
                if (!sourceData) {
                    sourceData = getEmptyData();
                    _data = sourceData;
                    window.data = sourceData;
                }

                normaliseDataStructure(sourceData);
                var safeData = createSafeCopy(sourceData);

                var transaction = _indexedDB.transaction([STORE_NAME], 'readwrite');
                var store = transaction.objectStore(STORE_NAME);
                var record = {
                    id: 'mainData',
                    data: safeData,
                    updatedAt: new Date().toISOString()
                };
                var request = store.put(record);

                transaction.oncomplete = function() { succeed(); };
                transaction.onerror = function(event) { fail(event.target.error); };
                transaction.onabort = function(event) {
                    fail(event.target.error || new Error('IndexedDB transaction aborted'));
                };
                request.onerror = function(event) { fail(event.target.error); };
            } catch (err) {
                fail(err);
            }
        });
    }

    // ============================================================
    // SAVE FAILURE DISPATCH
    // ============================================================

    function _dispatchSaveFailure(error) {
        if (typeof window.dispatchEvent === 'function') {
            try {
                var event = new CustomEvent('dataSaveFailed', {
                    detail: { error: error },
                    bubbles: false,
                    cancelable: false
                });
                window.dispatchEvent(event);
            } catch (e) {}
        }
    }

    // ============================================================
    // AUTO LOAD
    // ============================================================

    function autoLoadData() {
        if (window.data && window.data === _data) {
            _dispatchDataReady(window.data);
            return Promise.resolve(window.data);
        }

        return loadData()
            .then(function(result) {
                if (result) _dispatchDataReady(result);
                return result;
            })
            .catch(function(err) {
                _loadError = err;
                _dispatchDataFailure(err);
                throw err;
            });
    }

    // ============================================================
    // DATA READY / FAILURE DISPATCH
    // ============================================================

    function _dispatchDataReady(data) {
        if (_dataReadyDispatched) return;
        _dataReadyDispatched = true;

        setTimeout(function() {
            var event = new CustomEvent('dataReady', {
                detail: { data: data, status: 'ready' },
                bubbles: false,
                cancelable: false
            });
            document.dispatchEvent(event);
        }, 10);
    }

    function _dispatchDataFailure(err) {
        if (_dataReadyDispatched) return;
        _dataReadyDispatched = true;

        setTimeout(function() {
            var event = new CustomEvent('dataReady', {
                detail: { data: null, status: 'failed', error: err },
                bubbles: false,
                cancelable: false
            });
            document.dispatchEvent(event);
        }, 10);
    }

    // ============================================================
    // EXPOSE
    // ============================================================

    window.db = Object.freeze({
        openDatabase: openDatabase,
        ensureDatabaseReady: ensureDatabaseReady,
        loadData: loadData,
        saveData: saveData,
        getEmptyData: getEmptyData,
        listBackups: listBackups,
        restoreBackup: restoreBackup,
        migrateImportedData: migrateImportedData,
        createBackup: createBackup,
        getDefaultMagicProficiencies: getDefaultMagicProficiencies,
        autoLoadData: autoLoadData,
        createSafeCopy: createSafeCopy,
        getDatabaseStatus: getDatabaseStatus,
        isDatabaseReady: isDatabaseReady,
        getLoadError: getLoadError,
        deleteDatabase: deleteDatabase,
        forceReset: forceReset
    });

    window.loadData = loadData;
    window.saveData = saveData;
    window.getEmptyData = getEmptyData;
    window.getDefaultMagicProficiencies = getDefaultMagicProficiencies;

    (function verify() {
        var required = [
            'openDatabase', 'ensureDatabaseReady', 'loadData', 'saveData',
            'getEmptyData', 'migrateImportedData', 'createBackup', 'listBackups', 'restoreBackup', 'autoLoadData', 'createSafeCopy',
            'getDatabaseStatus', 'isDatabaseReady', 'getLoadError',
            'deleteDatabase', 'forceReset'
        ];
        var missing = [];
        for (var i = 0; i < required.length; i++) {
            if (typeof window.db[required[i]] !== 'function') {
                missing.push(required[i]);
            }
        }
        if (missing.length > 0) {
            console.warn(
                '[Database] Verification - some exports may be missing:',
                missing.join(', ')
            );
        }
    })();

    ensureDatabaseReady()
        .then(function() { return autoLoadData(); })
        .catch(function(err) {
            _loadError = err;
            _dispatchDataFailure(err);
        });

})();
