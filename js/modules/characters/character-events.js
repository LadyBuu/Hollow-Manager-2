/**
 * js/modules/characters/character-events.js - Character Events
 * Path: js/modules/characters/character-events.js
 *
 * WHAT THIS OWNS:
 *   - Delegated event wiring for the character form, list, and
 *     modals.
 *   - The career-transition inline modal (open, render, apply,
 *     close).
 *   - Save / delete / character-select handlers.
 *   - Character list selection checkboxes.
 *   - JSON import/export buttons (delegates to CharacterJSONIO).
 *   - Professional stint End / Remove buttons on the character
 *     Professional tab (delegates to TeamCore).
 *   - Character report export button.
 *
 * WHAT THIS DOES NOT OWN:
 *   - Domain logic. All character mutations route through
 *     CharacterCRUD. Team mutations route through TeamCore.
 *   - Rendering. All HTML comes from CharacterForm /
 *     CharacterViews / CharacterClassView / CharacterList.
 *   - The relationship form. Delegates to SocialEvents.
 *   - The JSON import/export mechanics. CharacterJSONIO owns
 *     those.
 *   - The Career Wizard modal. CareerStatusWizard owns its own
 *     lifecycle; this file only routes the button click to it.
 *
 * POST-MUTATION RE-RENDER — CACHE INVALIDATION:
 *   CharacterForm.render() has a "same-character re-render"
 *   path: when the previous render and the current render are
 *   for the same character, it snapshots the current DOM values
 *   before rebuilding, then restores the snapshot after
 *   populateFormFields has written the stored values. That merge
 *   is what preserves unsaved edits when the user adds a class,
 *   ends a stint, or closes a sub-modal without saving.
 *
 *   That same merge is WRONG after a domain mutation has just
 *   committed. The DOM at that moment still holds the
 *   PRE-MUTATION values; snapshotCurrentForm captures them; the
 *   rebuild reads the POST-MUTATION store; restoreSnapshot then
 *   writes the pre-mutation values back over the top of the
 *   freshly-populated form. The user sees their pre-mutation
 *   state and concludes the mutation did nothing, even though
 *   window.data was updated.
 *
 *   Concretely, before this fix:
 *     - Career Wizard (applyCareerStatusTimeline) succeeded,
 *       careerStatus went from [] to [4 entries], the wizard
 *       closed, the re-render merged the pre-mutation empty
 *       list back in, and the user saw no entries.
 *     - Career Transition (setCareerTransition) had the same
 *       shape.
 *     - Save (CharacterCRUD.save) had the same shape: a field
 *       changed on the Professional tab and saved, the
 *       re-render merged the pre-save value back in, and the
 *       user saw stale data until they switched characters.
 *
 *   The fix is to call CharacterForm.invalidateRenderCache()
 *   before the post-mutation render. That clears
 *   `_lastRenderedEditId`, which makes the next render treat
 *   itself as a fresh character and skip the snapshot/restore
 *   merge. The form then renders the stored state directly.
 *
 *   Three call sites need it:
 *     1. _careerWizardListener (careerWizardClosed event)
 *     2. closeCareerTransitionModal (after a successful Apply)
 *     3. handleSave (success path)
 *
 *   Every call is guarded. If the patched character-form.js is
 *   not deployed yet, the guard falls through to the previous
 *   behaviour (the merge), which is the buggy behaviour but
 *   still functional — not a crash.
 *
 * DELEGATE SCOPE:
 *   Every delegated listener installed by this module is scoped
 *   to #tab-characters. A class or id that happens to exist in
 *   another tab does NOT trigger a character handler. The scope
 *   is passed to addSafeDelegatedListener as the first argument.
 *
 * SAVE RE-RENDER POLICY:
 *   After a successful save, CharacterForm.render(savedId) is
 *   called unconditionally, for both creates and edits. This
 *   ensures the form reflects what was actually stored. The
 *   cache is invalidated first so the stored values are shown
 *   rather than the pre-save DOM snapshot.
 *
 *   On a failed save, result.message is surfaced via
 *   NotificationSystem when present. The pipeline shows its own
 *   toast when it runs; this covers the pre-flight validation
 *   path where the pipeline never ran.
 *
 * SUBMIT DELEGATION:
 *   The form's submit handler is delegated on
 *   #character-form-container, which is NOT replaced by
 *   CharacterForm.render. A listener attached to #character-form
 *   directly would be lost on re-render, causing the browser's
 *   default form submission (a page reload).
 *
 * CAREER WIZARD CLOSE:
 *   The wizard dispatches a `careerWizardClosed` CustomEvent on
 *   document when it closes. This module listens for that event,
 *   invalidates the render cache, re-renders the character form,
 *   and removes the listener. No polling or MutationObserver.
 *
 * CAREER TRANSITION MODAL:
 *   The inline "Career Transition" modal (#career-transition-btn)
 *   is owned by this file. It is a small form with a status radio
 *   and a year input; Apply calls
 *   CharacterCRUD.setCareerTransition. That is a DIFFERENT flow
 *   from the Career Wizard button, which is owned by
 *   CareerStatusWizard.
 *
 * MOBILE DRAWER:
 *   On mobile the character list is an overlay drawer. The drawer
 *   opens on first mount and re-opens every time the tab is
 *   re-entered, so the user never sees an empty tab. See
 *   index.js's mountCharacters for the open-on-mount call.
 *
 *   The drawer closes ONLY when the user selects a character
 *   (handleCharacterSelect). Tapping outside the drawer does not
 *   close it on mobile; that would return the user to the empty
 *   form area, which is the state the drawer exists to avoid.
 *   The burger button (#toggle-char-list) is the sole toggle on
 *   mobile.
 *
 *   The desktop sidebar is always visible (two-column layout) and
 *   is unaffected by the drawer state.
 *
 *   openSidebar / closeSidebar / toggleSidebar are exported so
 *   index.js can drive the initial open without duplicating the
 *   .open class name.
 *
 * DEVIATIONS FROM THE MODAL PATTERN:
 *   `window.prompt` is used for the stint End year, and
 *   `window.confirm` is used for destructive confirmations
 *   (delete character, remove stint, delete relationship). These
 *   are intentional deviations from Modal.
 *
 * WINDOW.SHOWCHARACTERFORM IS NOT DEFINED HERE:
 *   This file used to define window.showCharacterForm and
 *   window.hideCharacterForm at the bottom. That made both globals
 *   load-order dependent: whichever file loaded last won, and a
 *   caller that reached window.showCharacterForm after this file
 *   loaded got a variant that rendered the form WITHOUT setting
 *   the current-edit-id (the next save would then create a new
 *   character instead of updating).
 *
 *   Those definitions have been removed.
 *
 *   window.showCharacterForm is owned by characters/index.js,
 *   which sets the edit id and renders. window.hideCharacterForm
 *   is owned by character-form.js, which hides the form and clears
 *   the edit id. Both single owners.
 *
 *   Do NOT reintroduce either definition in this file.
 *
 * ADD-BY-NAME IS CURRENTLY UNBOUND:
 *   handleAddClassByName is exported on window.CharacterEvents
 *   and is correct, but no DOM element in this file is wired to
 *   it. The academic tab's Add-to-Class section uses a <select>
 *   (handleAddClassById), not a freeform text input, so the
 *   by-name path has no trigger.
 *
 *   It was bound when the tab had a freeform class-name input
 *   that has since been replaced by the class dropdown. The
 *   function is retained because:
 *     (a) it is exported, so an out-of-tree caller could invoke
 *         it directly via window.CharacterEvents.handleAddClassByName
 *     (b) a future freeform input would need exactly this handler,
 *         and the implementation is already correct
 *         (AcademyClasses.addClassByName owns the create-or-attach
 *         semantics).
 *
 *   If a review turns it up as dead code, verify that no external
 *   caller depends on the export before removing it.
 *
 * DEPENDENCIES (MANDATORY at call time):
 *   - window.CharacterAggregator
 *   - window.CharacterQueries
 *   - window.CharacterCRUD
 *   - window.CharacterForm
 *   - window.CharacterClassView
 *   - window.CharacterGenerator
 *   - window.AcademyClasses
 *   - window.CharacterStats
 *   - window.CharacterMoves
 *   - window.CharacterStatsView
 *   - window.CharacterViews
 *   - window.CharacterConstants
 *   - window.MagicConstants
 *   - window.FormUtils
 *   - window.Modal
 *   - window.NotificationSystem
 *
 * DEPENDENCIES (LAZY):
 *   - window.UI_CONSTANTS
 *   - window.SocialEvents
 *   - window.CharacterJSONIO
 *   - window.TeamCore
 *   - window.TeamQueries
 *   - window.TeamEvents
 *   - window.CharacterList
 *   - window.CharacterExport
 *   - window.FillerManagerModal
 *   - window.CharacterRosterExport
 *   - window.CareerStatusWizard
 *   - window.AcademyEliminations
 */

(function() {
    'use strict';

    if (window.__characterEventsLoaded) {
        return;
    }
    window.__characterEventsLoaded = true;

    // ============================================================
    // DEPENDENCIES
    // ============================================================

    var CharacterAggregator = window.CharacterAggregator;
    var CharacterQueries = window.CharacterQueries;
    var CharacterCRUD = window.CharacterCRUD;
    var CharacterForm = window.CharacterForm;
    var CharacterClassView = window.CharacterClassView;
    var CharacterGenerator = window.CharacterGenerator;
    var AcademyClasses = window.AcademyClasses;
    var CharacterStats = window.CharacterStats;
    var CharacterMoves = window.CharacterMoves;
    var CharacterStatsView = window.CharacterStatsView;
    var CharacterViews = window.CharacterViews;
    var CharacterConstants = window.CharacterConstants;
    var MagicConstants = window.MagicConstants;
    var FormUtils = window.FormUtils;
    var Modal = window.Modal;
    var NotificationSystem = window.NotificationSystem;

    // ============================================================
    // STATE
    // ============================================================

    var _initialized = false;
    var _eventListeners = [];
    var _filterDebounceTimer = null;
    var _socialCoreInitialized = false;
    var _characterEditListener = null;
    var _careerWizardListener = null;
    var _saveInFlight = false;

    var _ctModal = null;
    var _ctContentEl = null;
    var _ctCharId = null;
    var _ctState = { status: 'retired', year: 0 };
    var _ctClickHandler = null;
    var _ctChangeHandler = null;
    var _ctInputHandler = null;

    var _careerStatusCollapsed = null;
    var CAREER_STATUS_TOGGLE_STORAGE_KEY =
        'characters_career_toggle_v1';

    // ============================================================
    // LAZY DEPENDENCY ACCESSORS
    // ============================================================

    function getUI_CONSTANTS() { return window.UI_CONSTANTS || null; }

    function getDebounceDelay() {
        var UI = getUI_CONSTANTS();
        if (UI && typeof UI.DEBOUNCE_DELAY === 'number') {
            return UI.DEBOUNCE_DELAY;
        }
        return 300;
    }

    function getMobileBreakpoint() {
        var UI = getUI_CONSTANTS();
        if (UI && typeof UI.MOBILE_BREAKPOINT === 'number') {
            return UI.MOBILE_BREAKPOINT;
        }
        return 768;
    }

    function getAcademyEliminations() { return window.AcademyEliminations || null; }
    function getCharacterExport() { return window.CharacterExport || null; }
    function getFillerManagerModal() { return window.FillerManagerModal || null; }
    function getCharacterRosterExport() { return window.CharacterRosterExport || null; }
    function getCareerStatusWizard() { return window.CareerStatusWizard || null; }
    function getTeamQueries() { return window.TeamQueries || null; }
    function getTeamCore() { return window.TeamCore || null; }
    function getTeamEvents() { return window.TeamEvents || null; }
    function getCharacterList() { return window.CharacterList || null; }
    function getSocialEvents() { return window.SocialEvents || null; }
    function getSocialQueries() { return window.SocialQueries || null; }
    function getCharacterJSONIO() { return window.CharacterJSONIO || null; }

    // ============================================================
    // RENDER CACHE INVALIDATION
    // ============================================================
    //
    // See the POST-MUTATION RE-RENDER — CACHE INVALIDATION note
    // in the file header. Called from every post-mutation render
    // site. Guarded so this file works even before the patched
    // character-form.js is deployed.

    function invalidateFormRenderCache() {
        if (!CharacterForm) { return; }
        if (typeof CharacterForm.invalidateRenderCache === 'function') {
            try {
                CharacterForm.invalidateRenderCache();
            } catch (e) {
                console.warn(
                    '[CharacterEvents] invalidateRenderCache threw:', e
                );
            }
        }
    }

    // ============================================================
    // DEPENDENCY CHECK
    // ============================================================

    function checkDependencies() {
        var missing = [];

        ['getCurrentEditId', 'setCurrentEditId']
            .forEach(function(name) {
                if (typeof window[name] !== 'function') {
                    missing.push(name);
                }
            });

        var required = [
            [CharacterAggregator, 'getCharacterDetail'],
            [CharacterQueries, 'getCharacterById'],
            [CharacterCRUD, 'save'],
            [CharacterForm, 'render'],
            [CharacterForm, 'collect'],
            [CharacterForm, 'addCareerEntryRow'],
            [CharacterForm, 'addWeaponRow'],
            [CharacterClassView, 'renderAcademicTab'],
            [CharacterGenerator, 'generatePhysical'],
            [AcademyClasses, 'addClassByName'],
            [CharacterStats, 'rollPhysicalStats'],
            [CharacterMoves, 'addSpecialMove'],
            [CharacterMoves, 'removeSpecialMove'],
            [CharacterStatsView, 'populateMagicalFields'],
            [CharacterConstants, 'getPhysicalClasses'],
            [MagicConstants, 'getTypeKeys'],
            [FormUtils, 'setField'],
            [NotificationSystem, 'notify']
        ];

        required.forEach(function(pair) {
            if (!pair[0] || typeof pair[0][pair[1]] !== 'function') {
                missing.push(pair[1]);
            }
        });

        if (missing.length > 0) {
            console.warn(
                '[CharacterEvents] Missing required dependencies:',
                missing.join(', ')
            );
            return false;
        }
        return true;
    }

    // ============================================================
    // SIDEBAR DRAWER HELPERS
    // ============================================================

    function getSidebar() {
        var container = document.getElementById('tab-characters');
        if (!container) { return null; }
        return container.querySelector('.characters-sidebar');
    }

    var _sidebarPreviousBodyOverflow = null;

    function isMobile() {
        return window.innerWidth <= getMobileBreakpoint();
    }

    function syncSidebarState(open) {
        var sidebar = getSidebar();
        var container = document.getElementById('tab-characters');
        if (!sidebar || !container) { return; }

        var backdrop = container.querySelector('.characters-backdrop');
        var toggleBtn = document.getElementById('toggle-char-list');

        sidebar.classList.toggle('open', open);
        if (backdrop) { backdrop.classList.toggle('open', open); }
        if (toggleBtn) {
            toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        }

        if (open) {
            if (_sidebarPreviousBodyOverflow === null) {
                _sidebarPreviousBodyOverflow =
                    document.body.style.overflow;
            }
            document.body.style.overflow = 'hidden';
        } else if (_sidebarPreviousBodyOverflow !== null) {
            document.body.style.overflow = _sidebarPreviousBodyOverflow;
            _sidebarPreviousBodyOverflow = null;
        }
    }

    function openSidebar() {
        if (!isMobile()) { return; }
        syncSidebarState(true);
    }

    function closeSidebar() {
        syncSidebarState(false);
    }

    function toggleSidebar() {
        var sidebar = getSidebar();
        if (!sidebar) { return; }
        syncSidebarState(!sidebar.classList.contains('open'));
    }

    // ============================================================
    // SOCIAL CORE INIT
    // ============================================================

    function ensureSocialCoreInitialized() {
        if (_socialCoreInitialized) { return true; }

        if (!window.SocialCore ||
            typeof window.SocialCore.init !== 'function') {
            return false;
        }
        if (!window.CharacterQueries ||
            typeof window.CharacterQueries.getCharacterById !==
            'function') {
            return false;
        }

        var characterProvider = {
            exists: function(id) {
                if (!id) { return false; }
                var char = window.CharacterQueries.getCharacterById(id);
                return char !== null && char !== undefined;
            }
        };

        try {
            var result = window.SocialCore.init({
                characterProvider: characterProvider
            });
            if (result !== false) {
                _socialCoreInitialized = true;
                return true;
            }
            return false;
        } catch (e) {
            console.warn(
                '[CharacterEvents] SocialCore.init failed:', e
            );
            return false;
        }
    }

    // ============================================================
    // NOTIFY
    // ============================================================

    function notify(message, type) {
        NotificationSystem.notify(message, type || 'info');
    }

    // ============================================================
    // UI REFRESH (READ-ONLY)
    // ============================================================

    function refreshUI(char) {
        if (window.CharacterList &&
            typeof window.CharacterList.render === 'function') {
            try { window.CharacterList.render(); } catch (e) {}
        }

        var academicContainer =
            document.getElementById('academic-class-view');
        if (academicContainer &&
            CharacterClassView &&
            typeof CharacterClassView.renderAcademicTab ===
            'function') {
            try {
                CharacterClassView.renderAcademicTab(
                    char, academicContainer
                );
            } catch (e) {
                console.warn(
                    '[CharacterEvents] renderAcademicTab failed:', e
                );
            }
        }

        if (typeof window.updateDashboardStats === 'function') {
            try { window.updateDashboardStats(); } catch (e) {}
        }
    }

    // ============================================================
    // ESCAPE HELPERS
    // ============================================================

    function escapeHtml(value) {
        if (window.DomUtils &&
            typeof window.DomUtils.escapeHtml === 'function') {
            return window.DomUtils.escapeHtml(value);
        }
        if (value === undefined || value === null) { return ''; }
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function escapeAttribute(value) {
        if (window.DomUtils &&
            typeof window.DomUtils.escapeAttribute === 'function') {
            return window.DomUtils.escapeAttribute(value);
        }
        if (value === undefined || value === null) { return ''; }
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    // ============================================================
    // SAFE EVENT BINDING - with scope
    // ============================================================

    function addSafeEventListener(
        element, eventName, handler, options
    ) {
        if (!element) { return; }
        element.addEventListener(
            eventName, handler, options || false
        );
        _eventListeners.push({
            element: element,
            eventName: eventName,
            handler: handler,
            options: options || false
        });
    }

    function addSafeDelegatedListener(
        scope, selector, eventName, handler
    ) {
        if (typeof selector === 'string' &&
            typeof eventName === 'function' &&
            handler === undefined) {
            handler = eventName;
            eventName = selector;
            selector = scope;
            scope = null;
        }

        var scopeEl = null;
        if (scope instanceof Element) {
            scopeEl = scope;
        } else if (typeof scope === 'string') {
            scopeEl = document.querySelector(scope);
        }
        if (!scopeEl) {
            scopeEl = document.getElementById('tab-characters');
        }
        if (!scopeEl) { scopeEl = document; }

        function wrappedHandler(e) {
            var target = e.target.closest
                ? e.target.closest(selector)
                : null;
            if (!target) { return; }
            handler(e, target);
        }

        scopeEl.addEventListener(eventName, wrappedHandler);
        _eventListeners.push({
            element: scopeEl,
            eventName: eventName,
            handler: wrappedHandler,
            options: false
        });
    }

    function removeAllEventListeners() {
        _eventListeners.forEach(function(item) {
            try {
                item.element.removeEventListener(
                    item.eventName,
                    item.handler,
                    item.options
                );
            } catch (e) {}
        });
        _eventListeners = [];

        clearTimeout(_filterDebounceTimer);
        _filterDebounceTimer = null;
    }

    // ============================================================
    // CHARACTER EDIT EVENT
    // ============================================================

    function installCharacterEditListener() {
        if (_characterEditListener) { return; }

        _characterEditListener = function(e) {
            var charId = e && e.detail ? e.detail.characterId : null;
            if (!charId) { return; }

            var char = CharacterQueries.getCharacterById(charId);
            if (!char) {
                notify('Character not found.', 'error');
                return;
            }

            if (typeof window.setCurrentEditId === 'function') {
                window.setCurrentEditId(charId);
            }

            CharacterForm.render(charId);
            refreshUI(char);
            refreshCharacterReportButton();

            var formContainer = document.getElementById(
                'character-form-container'
            );
            if (formContainer) {
                setTimeout(function() {
                    formContainer.scrollIntoView({
                        block: 'nearest',
                        behavior: 'smooth'
                    });
                }, 100);
            }

            closeSidebar();
        };

        document.addEventListener(
            'characterEdit', _characterEditListener
        );
        _eventListeners.push({
            element: document,
            eventName: 'characterEdit',
            handler: _characterEditListener,
            options: false
        });
    }

    function removeCharacterEditListener() {
        if (_characterEditListener) {
            document.removeEventListener(
                'characterEdit', _characterEditListener
            );
            _characterEditListener = null;
        }
    }

    // ============================================================
    // CAREER WIZARD CLOSED
    // ============================================================
    //
    // The wizard has just committed a domain mutation
    // (applyCareerStatusTimeline). The DOM at this moment still
    // holds the pre-mutation career-status rows. Without
    // invalidating the render cache first, CharacterForm.render
    // would snapshot those stale values and merge them back over
    // the freshly-populated 4-entry list, leaving the user with
    // the impression that the wizard did nothing.
    //
    // See the POST-MUTATION RE-RENDER — CACHE INVALIDATION note
    // in the file header.

    function installCareerWizardListener() {
        if (_careerWizardListener) { return; }

        _careerWizardListener = function() {
            var currentId =
                typeof window.getCurrentEditId === 'function'
                    ? window.getCurrentEditId()
                    : null;
            if (currentId) {
                try {
                    invalidateFormRenderCache();
                    CharacterForm.render(currentId);
                } catch (err) {
                    console.warn(
                        '[CharacterEvents] form re-render after ' +
                        'career wizard close failed:', err
                    );
                }
            }
        };

        document.addEventListener(
            'careerWizardClosed', _careerWizardListener
        );
        _eventListeners.push({
            element: document,
            eventName: 'careerWizardClosed',
            handler: _careerWizardListener,
            options: false
        });
    }

    function removeCareerWizardListener() {
        if (_careerWizardListener) {
            document.removeEventListener(
                'careerWizardClosed', _careerWizardListener
            );
            _careerWizardListener = null;
        }
    }

    // ============================================================
    // CHARACTER REPORT EXPORT
    // ============================================================

    function refreshCharacterReportButton() {
        var btn = document.getElementById(
            'export-character-report-btn'
        );
        if (!btn) { return; }

        var editId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;

        var Ce = getCharacterExport();
        var available = Ce !== null &&
            typeof Ce.exportCharacterText === 'function';

        var enabled = available &&
            editId !== null &&
            editId !== undefined &&
            editId !== '';

        btn.disabled = !enabled;
        btn.style.opacity = enabled ? '1' : '0.5';
        btn.style.cursor = enabled ? 'pointer' : 'not-allowed';
    }

    function handleCharacterReportExport() {
        var editId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;

        if (!editId) {
            notify('Select a character first.', 'error');
            return;
        }

        var Ce = getCharacterExport();
        if (!Ce ||
            typeof Ce.exportCharacterText !== 'function') {
            notify('Character report export not available.', 'error');
            return;
        }

        var result;
        try {
            result = Ce.exportCharacterText(editId);
        } catch (err) {
            console.warn(
                '[CharacterEvents] exportCharacterText threw:', err
            );
            notify(
                'Character report export failed: ' + err.message,
                'error'
            );
            return;
        }

        if (result && result.exported) {
            notify(
                'Character report exported: ' + result.filename,
                'success'
            );
            return;
        }

        notify(
            'Character report export failed: ' +
                ((result && result.error) || 'Unknown error'),
            'error'
        );
    }

    function bindCharacterReportExport(container) {
        addSafeDelegatedListener(
            container, '#export-character-report-btn', 'click',
            function(e) {
                e.preventDefault();
                handleCharacterReportExport();
            }
        );
    }

    // ============================================================
    // PROFESSIONAL STINT ACTIONS
    // ============================================================

    function readStintIdentity(buttonEl) {
        if (!buttonEl || !buttonEl.dataset) { return null; }

        var teamId = buttonEl.dataset.teamId;
        var joinPeriod = buttonEl.dataset.joinPeriod;

        if (!teamId || !joinPeriod) { return null; }

        return {
            teamId: String(teamId),
            joinPeriod: String(joinPeriod)
        };
    }

    function resolveCharacterIdForStint() {
        return typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId()
            : null;
    }

    function refreshAfterStintMutation() {
        var charId = resolveCharacterIdForStint();
        if (charId) {
            try {
                invalidateFormRenderCache();
                CharacterForm.render(charId);
            } catch (err) {
                console.warn(
                    '[CharacterEvents] form re-render after stint ' +
                    'mutation failed:', err
                );
            }

            var char = CharacterQueries.getCharacterById(charId);
            if (char) {
                refreshUI(char);
            }
        }

        var TE = getTeamEvents();
        if (TE && typeof TE.refreshUI === 'function') {
            try { TE.refreshUI(); } catch (e) { /* ignore */ }
        }
    }

    function handleEndProfessionalStint(buttonEl) {
        var identity = readStintIdentity(buttonEl);
        if (!identity) {
            notify('Could not identify the stint to end.', 'error');
            return;
        }

        var charId = resolveCharacterIdForStint();
        if (!charId) {
            notify('No character selected.', 'error');
            return;
        }

        var TeamCore = getTeamCore();
        if (!TeamCore ||
            typeof TeamCore.endMemberInterval !== 'function') {
            notify('Team module is not available.', 'error');
            return;
        }

        var raw = window.prompt(
            'End this stint in which year?\n' +
            '(join year: ' + identity.joinPeriod + ')',
            ''
        );

        if (raw === null) { return; }

        var trimmed = String(raw).trim();
        if (trimmed === '') {
            notify('A year is required.', 'error');
            return;
        }

        var yearNum = parseInt(trimmed, 10);
        if (isNaN(yearNum) || yearNum < 1) {
            notify('Enter a positive year.', 'error');
            return;
        }

        TeamCore.endMemberInterval(
            identity.teamId,
            charId,
            identity.joinPeriod,
            String(yearNum)
        ).then(function(result) {
            if (result && result.success) {
                notify(
                    'Stint ended at ' + yearNum + '.',
                    'success'
                );
                refreshAfterStintMutation();
                return;
            }
            notify(
                'Failed to end stint: ' +
                ((result && result.message) || 'Unknown error'),
                'error'
            );
        }).catch(function(err) {
            console.warn(
                '[CharacterEvents] endMemberInterval threw:', err
            );
            notify(
                'Failed to end stint: ' + err.message,
                'error'
            );
        });
    }

    function handleRemoveProfessionalStint(buttonEl) {
        var identity = readStintIdentity(buttonEl);
        if (!identity) {
            notify('Could not identify the stint to remove.', 'error');
            return;
        }

        var charId = resolveCharacterIdForStint();
        if (!charId) {
            notify('No character selected.', 'error');
            return;
        }

        var TeamCore = getTeamCore();
        if (!TeamCore ||
            typeof TeamCore.purgeMemberInterval !== 'function') {
            notify('Team module is not available.', 'error');
            return;
        }

        if (!confirm(
            'Remove this stint (join year ' +
            identity.joinPeriod + ')? ' +
            'The team will no longer show this membership.'
        )) {
            return;
        }

        TeamCore.purgeMemberInterval(
            identity.teamId,
            charId,
            identity.joinPeriod
        ).then(function(result) {
            if (result && result.success) {
                notify('Stint removed.', 'success');
                refreshAfterStintMutation();
                return;
            }
            notify(
                'Failed to remove stint: ' +
                ((result && result.message) || 'Unknown error'),
                'error'
            );
        }).catch(function(err) {
            console.warn(
                '[CharacterEvents] purgeMemberInterval threw:', err
            );
            notify(
                'Failed to remove stint: ' + err.message,
                'error'
            );
        });
    }

    // ============================================================
    // CAREER WIZARD BUTTON
    // ============================================================

    function handleCareerWizardOpen() {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;

        if (!charId) {
            notify(
                'Save the character before using the wizard.',
                'error'
            );
            return;
        }

        var Wizard = getCareerStatusWizard();
        if (!Wizard ||
            typeof Wizard.openModal !== 'function') {
            notify('Career wizard is not available.', 'error');
            return;
        }

        try {
            Wizard.openModal(charId);
        } catch (err) {
            console.warn(
                '[CharacterEvents] CareerStatusWizard threw:',
                err
            );
            notify(
                'Career wizard failed: ' + err.message,
                'error'
            );
        }
    }

    // ============================================================
    // CAREER TRANSITION MODAL
    // ============================================================

    var TRANSITION_STATUSES = [
        {
            value: 'retired',
            label: 'Retired',
            hint: 'Left the roster. No staff role.'
        },
        {
            value: 'support',
            label: 'Support',
            hint: 'Staff role. No longer competing.'
        },
        {
            value: 'instructor',
            label: 'Instructor',
            hint: 'Teaching role. No longer competing.'
        }
    ];

    function getCurrentApplicationYear() {
        if (window.data &&
            typeof window.data.currentYear === 'number' &&
            isFinite(window.data.currentYear) &&
            window.data.currentYear > 0) {
            return Math.floor(window.data.currentYear);
        }
        return new Date().getFullYear();
    }

    function countOpenProfessionalStints(charId, year) {
        var result = { count: 0, teamsTouched: 0 };
        var TeamQueries = getTeamQueries();
        if (!TeamQueries ||
            typeof TeamQueries.getTeams !== 'function' ||
            typeof TeamQueries.getAllTeamMemberRecords !== 'function') {
            return result;
        }

        var teams = [];
        try {
            teams = TeamQueries.getTeams(
                'professional', null, false
            ) || [];
        } catch (e) {
            return result;
        }

        var teamsTouched = Object.create(null);
        var target = String(charId);
        var yearNum = parseInt(year, 10);
        if (isNaN(yearNum)) { return result; }

        for (var t = 0; t < teams.length; t++) {
            var team = teams[t];
            if (!team || !team.id) { continue; }

            var members = [];
            try {
                members = TeamQueries.getAllTeamMemberRecords(team) || [];
            } catch (e) {
                members = [];
            }

            for (var m = 0; m < members.length; m++) {
                var member = members[m];
                if (!member ||
                    String(member.characterId) !== target) {
                    continue;
                }
                if (!Array.isArray(member.intervals)) { continue; }

                for (var iv = 0; iv < member.intervals.length; iv++) {
                    var interval = member.intervals[iv];
                    if (!interval ||
                        typeof interval !== 'object') {
                        continue;
                    }

                    var leave = interval.leavePeriod === undefined ||
                        interval.leavePeriod === null
                        ? ''
                        : String(interval.leavePeriod).trim();
                    if (leave !== '') { continue; }

                    var join = interval.joinPeriod === undefined ||
                        interval.joinPeriod === null
                        ? ''
                        : String(interval.joinPeriod).trim();
                    if (join !== '') {
                        var joinNum = parseInt(join, 10);
                        if (!isNaN(joinNum) && joinNum > yearNum) {
                            continue;
                        }
                    }

                    result.count++;
                    teamsTouched[String(team.id)] = true;
                }
            }
        }

        result.teamsTouched = Object.keys(teamsTouched).length;
        return result;
    }

    function buildCareerTransitionFormHTML(charName) {
        var html = '';

        html += '<div class="modal-header">';
        html += '<h3>Career Transition \u2014 ' +
                    escapeHtml(charName) +
                '</h3>';
        html += '<button type="button" class="close-modal" ' +
                    'data-ct-action="close" ' +
                    'aria-label="Close">&times;</button>';
        html += '</div>';

        html += '<div class="modal-body career-wizard-body">';

        html += '<p class="field-hint" ' +
                    'style="font-size:0.75rem;color:var(--text-dim);' +
                    'margin:0;line-height:1.45;">' +
                    'Mark this character as having left the active ' +
                    'roster. Their open professional-team stints will ' +
                    'end at the chosen year.' +
                '</p>';

        html += '<div class="csw-field">';
        html += '<label>Status</label>';

        for (var i = 0; i < TRANSITION_STATUSES.length; i++) {
            var s = TRANSITION_STATUSES[i];
            var checked = _ctState.status === s.value
                ? ' checked' : '';
            html += '<label class="csw-radio-row">';
            html += '<input type="radio" name="ct-status" ' +
                        'value="' + escapeAttribute(s.value) + '"' +
                        checked + '>';
            html += '<span><strong>' + escapeHtml(s.label) +
                    '</strong> \u2014 ' +
                    escapeHtml(s.hint) + '</span>';
            html += '</label>';
        }

        html += '</div>';

        html += '<div class="csw-field">';
        html += '<label for="ct-year">Year</label>';
        html += '<input type="number" id="ct-year" ' +
                    'class="ct-year" min="1" ' +
                    'value="' +
                        escapeAttribute(String(_ctState.year)) +
                    '">';
        html += '</div>';

        html += '<div id="ct-preview-region"></div>';

        html += '</div>';

        html += '<div class="modal-footer csw-footer">';
        html += '<button type="button" class="secondary" ' +
                    'data-ct-action="close">Cancel</button>';
        html += '<span class="csw-footer-spacer"></span>';
        html += '<button type="button" class="primary" ' +
                    'data-ct-action="apply">' +
                    'Apply' +
                '</button>';
        html += '</div>';

        return html;
    }

    function buildCareerTransitionPreviewHTML() {
        var counts = countOpenProfessionalStints(
            _ctCharId, _ctState.year
        );

        var html = '';
        html += '<div class="csw-preview">';
        html += '<div class="csw-preview-header">Preview</div>';

        if (counts.count === 0) {
            html += '<p class="csw-note">' +
                        'No open professional stints for this ' +
                        'character at year ' +
                        escapeHtml(String(_ctState.year)) +
                        '. The career status will still be set.' +
                    '</p>';
        } else {
            html += '<div class="csw-warning">';
            html += '<span class="csw-warning-icon">\u26a0</span>';
            html += '<span>This will end <strong>' + counts.count +
                    '</strong> open professional stint' +
                    (counts.count === 1 ? '' : 's') +
                    ' across <strong>' + counts.teamsTouched +
                    '</strong> team' +
                    (counts.teamsTouched === 1 ? '' : 's') +
                    ' at year ' +
                    escapeHtml(String(_ctState.year)) +
                    '.</span>';
            html += '</div>';
        }

        html += '</div>';
        return html;
    }

    function renderCareerTransitionForm() {
        if (!_ctContentEl) { return; }

        var char = CharacterQueries.getCharacterById(_ctCharId);
        var charName = char
            ? CharacterQueries.getDisplayName(char)
            : 'Unknown';

        _ctContentEl.innerHTML =
            buildCareerTransitionFormHTML(charName);
    }

    function renderCareerTransitionPreview() {
        if (!_ctContentEl) { return; }

        var region = _ctContentEl.querySelector(
            '#ct-preview-region'
        );
        if (!region) { return; }

        region.innerHTML = buildCareerTransitionPreviewHTML();
    }

    function openCareerTransitionModal(charId) {
        var char = CharacterQueries.getCharacterById(charId);
        if (!char) {
            notify('Character not found.', 'error');
            return null;
        }

        if (!Modal || typeof Modal.createModal !== 'function') {
            notify('Modal module not available.', 'error');
            return null;
        }

        closeCareerTransitionModal();

        _ctCharId = String(charId);
        _ctState.status = 'retired';
        _ctState.year = getCurrentApplicationYear();

        var shell = Modal.createModal('career-transition-modal');
        if (!shell) {
            notify('Failed to create modal.', 'error');
            _ctCharId = null;
            return null;
        }
        shell.id = 'career-transition-modal';

        var contentEl = document.createElement('div');
        contentEl.className = 'modal-content wide';
        shell.appendChild(contentEl);

        _ctModal = shell;
        _ctContentEl = contentEl;

        _ctClickHandler = handleCareerTransitionClick;
        _ctChangeHandler = handleCareerTransitionChange;
        _ctInputHandler = handleCareerTransitionInput;

        contentEl.addEventListener('click', _ctClickHandler);
        contentEl.addEventListener('change', _ctChangeHandler);
        contentEl.addEventListener('input', _ctInputHandler);

        renderCareerTransitionForm();
        renderCareerTransitionPreview();

        Modal.modalSetup(shell, function() {
            closeCareerTransitionModal();
        });
        Modal.showModal(shell);

        setTimeout(function() {
            var yearInput = contentEl.querySelector('#ct-year');
            if (yearInput && typeof yearInput.focus === 'function') {
                try { yearInput.focus(); } catch (e) {}
            }
        }, 50);

        return shell;
    }

    function closeCareerTransitionModal() {
        var modal = _ctModal;
        var contentEl = _ctContentEl;

        if (contentEl && _ctClickHandler) {
            try {
                contentEl.removeEventListener(
                    'click', _ctClickHandler
                );
            } catch (e) {}
        }
        if (contentEl && _ctChangeHandler) {
            try {
                contentEl.removeEventListener(
                    'change', _ctChangeHandler
                );
            } catch (e) {}
        }
        if (contentEl && _ctInputHandler) {
            try {
                contentEl.removeEventListener(
                    'input', _ctInputHandler
                );
            } catch (e) {}
        }

        var charIdAtClose = _ctCharId;

        _ctModal = null;
        _ctContentEl = null;
        _ctCharId = null;
        _ctClickHandler = null;
        _ctChangeHandler = null;
        _ctInputHandler = null;

        if (modal) {
            try { Modal.closeModal(modal); } catch (e) {}
        }

        if (charIdAtClose) {
            var currentId =
                typeof window.getCurrentEditId === 'function'
                    ? window.getCurrentEditId() : null;
            if (currentId &&
                String(currentId) === String(charIdAtClose)) {
                try {
                    // The Apply path just committed a domain
                    // mutation. Invalidate the render cache so the
                    // form shows the post-mutation state rather
                    // than the pre-mutation DOM snapshot.
                    invalidateFormRenderCache();
                    CharacterForm.render(currentId);
                } catch (renderErr) {
                    console.warn(
                        '[CharacterEvents] form re-render after ' +
                        'transition close failed:', renderErr
                    );
                }
            }
        }
    }

    function handleCareerTransitionClick(e) {
        var target = e.target;
        if (!target || typeof target.closest !== 'function') {
            return;
        }

        var btn = target.closest('[data-ct-action]');
        if (!btn || !btn.dataset) { return; }

        var action = btn.dataset.ctAction;

        if (action === 'close') {
            e.preventDefault();
            closeCareerTransitionModal();
            return;
        }

        if (action === 'apply') {
            e.preventDefault();
            handleCareerTransitionApply();
            return;
        }
    }

    function handleCareerTransitionChange(e) {
        var target = e.target;
        if (!target) { return; }

        if (target.name === 'ct-status') {
            _ctState.status = String(target.value || 'retired');
            renderCareerTransitionPreview();
            return;
        }
    }

    function handleCareerTransitionInput(e) {
        var target = e.target;
        if (!target) { return; }

        if (target.classList &&
            target.classList.contains('ct-year')) {
            var v = parseInt(target.value, 10);
            if (!isNaN(v) && v >= 1) {
                _ctState.year = v;
            }
            renderCareerTransitionPreview();
        }
    }

    function handleCareerTransitionApply() {
        if (!_ctCharId) { return; }

        var charId = _ctCharId;
        var status = _ctState.status;
        var year = _ctState.year;

        if (!status || typeof status !== 'string') {
            notify('Select a status.', 'error');
            return;
        }
        if (typeof year !== 'number' || year < 1) {
            notify('Year must be a positive integer.', 'error');
            return;
        }

        if (!CharacterCRUD ||
            typeof CharacterCRUD.setCareerTransition !== 'function') {
            notify('Career transition is not available.', 'error');
            return;
        }

        CharacterCRUD.setCareerTransition(charId, status, year)
            .then(function(result) {
                if (result && result.success) {
                    closeCareerTransitionModal();
                    return;
                }
                notify(
                    'Career transition failed: ' +
                        ((result && result.message) ||
                            'Unknown error'),
                    'error'
                );
            })
            .catch(function(err) {
                console.warn(
                    '[CharacterEvents] setCareerTransition threw:', err
                );
                notify(
                    'Career transition failed: ' + err.message,
                    'error'
                );
            });
    }

    // ============================================================
    // INIT / DESTROY
    // ============================================================

    function init(container) {
        if (!checkDependencies()) {
            console.warn(
                '[CharacterEvents] Dependencies not met, ' +
                'skipping initialization'
            );
            return;
        }

        if (_initialized) { destroy(); }

        if (!container) {
            container = document.getElementById('tab-characters');
        }
        if (!container) {
            console.warn('[CharacterEvents] Container not found');
            return;
        }

        removeAllEventListeners();
        ensureSocialCoreInitialized();
        installCharacterEditListener();
        installCareerWizardListener();

        bindToggleList(container);
        bindAddCharacter(container);
        bindFormSubmit(container);
        bindDeleteButton(container);
        bindFilters(container);
        bindClickOutside(container);
        bindCharacterList(container);
        bindListSelection();
        bindListExportButton();
        bindManageFillers(container);
        bindCharacterRosterExport(container);

        bindTabSwitching(container);
        bindCancelButton(container);
        bindDeceasedToggle(container);
        bindBirthYearListener(container);
        bindRandomButtons(container);
        bindFieldRandomButtons(container);
        bindWordHoardNameButtons(container);
        bindPreviousNameButtons(container);
        bindNameHistoryButtons(container);
        bindCareerButtons(container);
        bindCareerStatusWizard(container);
        bindCareerTransition(container);
        bindClassDropdown(container);
        bindClassTagRemoval(container);
        bindStandaloneElimRemoval(container);
        bindCharacterReportExport(container);
        bindCareerStatusToggle(container);

        bindCombatRollButtons(container);
        bindCombatClassOverrides(container);
        bindCombatLiveUpdates(container);
        bindWeaponButtons(container);
        bindSpecialMoveButtons(container);

        bindSocialButtons(container);

        bindJsonImportExport(container);

        bindProfessionalStintActions(container);

        _initialized = true;

        refreshCharacterReportButton();

        if (_careerStatusCollapsed !== null) {
            applyCareerStatusCollapsed(_careerStatusCollapsed);
        }
    }

    function destroy() {
        closeCareerTransitionModal();
        removeAllEventListeners();
        removeCharacterEditListener();
        removeCareerWizardListener();
        closeSidebar();
        _initialized = false;
        _saveInFlight = false;
        _careerStatusCollapsed = null;
    }

    // ============================================================
    // STATIC BINDINGS
    // ============================================================

    function bindToggleList(container) {
        var toggleBtn = document.getElementById('toggle-char-list');
        if (toggleBtn) {
            addSafeEventListener(toggleBtn, 'click', function(e) {
                e.stopPropagation();
                toggleSidebar();
            });
        }

        addSafeEventListener(window, 'resize', function() {
            if (!isMobile()) { closeSidebar(); }
        });
    }

    function bindAddCharacter(container) {
        var addBtn = document.getElementById('add-character-btn');
        if (addBtn) {
            addSafeEventListener(addBtn, 'click', function() {
                if (typeof window.setCurrentEditId === 'function') {
                    window.setCurrentEditId(null);
                }
                CharacterForm.render(null);
                refreshCharacterReportButton();
                closeSidebar();
            });
        }
    }

    function bindFormSubmit(container) {
        var formContainer = document.getElementById(
            'character-form-container'
        );
        if (!formContainer) { return; }

        addSafeEventListener(formContainer, 'submit', function(e) {
            if (e.target && e.target.id === 'character-form') {
                e.preventDefault();
                handleSave();
            }
        });
    }

    function bindDeleteButton(container) {
        addSafeDelegatedListener(
            container, '#delete-char-btn', 'click',
            function(e) {
                e.preventDefault();
                var id =
                    typeof window.getCurrentEditId === 'function'
                        ? window.getCurrentEditId() : null;
                if (id) { handleDelete(id); }
            }
        );
    }

    function bindFilters(container) {
        var nameFilter = document.getElementById('char-name-filter');
        if (nameFilter) {
            addSafeEventListener(nameFilter, 'input', function() {
                clearTimeout(_filterDebounceTimer);
                _filterDebounceTimer = setTimeout(function() {
                    if (window.CharacterList &&
                        typeof window.CharacterList.render ===
                        'function') {
                        window.CharacterList.render();
                    }
                }, getDebounceDelay());
            });
        }

        var classFilter = document.getElementById('char-class-filter');
        if (classFilter) {
            addSafeEventListener(classFilter, 'change', function() {
                if (window.CharacterList &&
                    typeof window.CharacterList.render ===
                    'function') {
                    window.CharacterList.render();
                }
            });
        }

        var sortFilter = document.getElementById('char-sort');
        if (sortFilter) {
            addSafeEventListener(sortFilter, 'change', function() {
                if (window.CharacterList &&
                    typeof window.CharacterList.setSort ===
                    'function') {
                    window.CharacterList.setSort(
                        sortFilter.value
                    );
                    return;
                }
                if (window.CharacterList &&
                    typeof window.CharacterList.render ===
                    'function') {
                    window.CharacterList.render();
                }
            });
        }

        var statusFilter = document.getElementById(
            'char-status-filter'
        );
        if (statusFilter) {
            addSafeEventListener(
                statusFilter,
                'change',
                function(e) {
                    var target = e.target;
                    if (!target || !target.dataset) { return; }
                    if (target.dataset.status === undefined) {
                        return;
                    }
                    if (window.CharacterList &&
                        typeof window.CharacterList.render ===
                        'function') {
                        window.CharacterList.render();
                    }
                }
            );
        }

        var hideDeceased = document.getElementById('hide-deceased');
        if (hideDeceased) {
            addSafeEventListener(hideDeceased, 'change', function() {
                if (window.CharacterList &&
                    typeof window.CharacterList.render ===
                    'function') {
                    window.CharacterList.render();
                }
            });
        }

        var hideEliminated = document.getElementById(
            'hide-eliminated'
        );
        if (hideEliminated) {
            addSafeEventListener(
                hideEliminated,
                'change',
                function() {
                    if (window.CharacterList &&
                        typeof window.CharacterList.render ===
                        'function') {
                        window.CharacterList.render();
                    }
                }
            );
        }

        var hideFiller = document.getElementById('hide-filler');
        if (hideFiller) {
            addSafeEventListener(hideFiller, 'change', function() {
                if (window.CharacterList &&
                    typeof window.CharacterList.setHideFiller ===
                    'function') {
                    window.CharacterList.setHideFiller(
                        hideFiller.checked
                    );
                    return;
                }
                if (window.CharacterList &&
                    typeof window.CharacterList.render ===
                    'function') {
                    window.CharacterList.render();
                }
            });
        }

        var clearFilter = document.getElementById('clear-char-filter');
        if (clearFilter) {
            addSafeEventListener(clearFilter, 'click', function() {
                var nameEl =
                    document.getElementById('char-name-filter');
                var classEl =
                    document.getElementById('char-class-filter');
                var hideDeadEl =
                    document.getElementById('hide-deceased');
                var hideElimEl =
                    document.getElementById('hide-eliminated');

                if (nameEl) { nameEl.value = ''; }
                if (classEl) { classEl.value = 'all'; }
                if (hideDeadEl) { hideDeadEl.checked = true; }
                if (hideElimEl) { hideElimEl.checked = true; }

                if (window.CharacterList &&
                    typeof window.CharacterList.setHideFiller ===
                    'function') {
                    window.CharacterList.setHideFiller(true);
                }

                var statusBoxes = document.querySelectorAll(
                    '#char-status-filter ' +
                    'input[type="checkbox"][data-status]'
                );
                for (var i = 0; i < statusBoxes.length; i++) {
                    statusBoxes[i].checked = false;
                }

                if (window.CharacterList &&
                    typeof window.CharacterList.clearSelection ===
                    'function') {
                    window.CharacterList.clearSelection();
                }

                if (window.CharacterList &&
                    typeof window.CharacterList.render ===
                    'function') {
                    window.CharacterList.render();
                }
            });
        }
    }

    /**
     * Mobile drawer outside-click.
     *
     * On mobile, the drawer is the ONLY way to see the character
     * list. Tapping outside the drawer would return the user to
     * the empty form area, which is the exact state the drawer
     * exists to avoid. So the outside-click close is deliberately
     * NOT applied on mobile.
     *
     * The drawer closes only via:
     *   - selecting a character (handleCharacterSelect)
     *   - pressing the burger again (bindToggleList)
     *
     * The desktop sidebar is always visible (two-column layout)
     * and has no drawer state to manage.
     */
    function bindClickOutside(container) {
        addSafeEventListener(document, 'click', function() {
            if (!isMobile()) { return; }
            // Mobile outside-click close is disabled by design.
        });
    }

    function bindCharacterList(container) {
        addSafeDelegatedListener(
            container, '.char-list-open', 'click',
            function(e, target) {
                var id = target.dataset.id;
                if (id) { handleCharacterSelect(id); }
            }
        );
    }

    // ============================================================
    // DELEGATED BINDINGS
    // ============================================================

    function bindTabSwitching(container) {
        addSafeDelegatedListener(
            container, '.form-tab-btn', 'click',
            function(e, target) {
                var tab = target.dataset.tab;
                if (tab) { CharacterForm.switchTab(tab); }
            }
        );
    }

    function bindCancelButton(container) {
        addSafeDelegatedListener(
            container, '#cancel-character-form', 'click',
            function() {
                var editId =
                    typeof window.getCurrentEditId === 'function'
                        ? window.getCurrentEditId() : null;
                if (editId) {
                    CharacterForm.render(editId);
                } else {
                    CharacterForm.hide();
                    if (typeof window.setCurrentEditId ===
                        'function') {
                        window.setCurrentEditId(null);
                    }
                    refreshCharacterReportButton();
                }
            }
        );
    }

    function bindDeceasedToggle(container) {
        addSafeDelegatedListener(
            container, '#char-deceased', 'change',
            function(e, target) {
                var deathFields =
                    document.getElementById('death-fields');
                if (deathFields) {
                    deathFields.style.display = target.checked
                        ? 'block' : 'none';
                }
                if (CharacterForm &&
                    typeof CharacterForm.applyDeceasedState ===
                    'function') {
                    CharacterForm.applyDeceasedState(
                        target.checked
                    );
                }
            }
        );
    }

    function bindBirthYearListener(container) {
        addSafeDelegatedListener(
            container, '#char-birthYear', 'input',
            function(e, target) {
                var ageField = document.getElementById('char-age');
                if (!ageField) { return; }

                var by = parseInt(target.value, 10);
                if (isNaN(by)) {
                    ageField.value = '';
                    return;
                }

                var currentYear =
                    (window.data &&
                     typeof window.data.currentYear === 'number')
                        ? window.data.currentYear
                        : new Date().getFullYear();

                ageField.value = String(currentYear - by);
            }
        );
    }

    function bindRandomButtons(container) {
        addSafeDelegatedListener(
            container, '#random-physical-btn', 'click',
            function(e) {
                e.preventDefault();
                fillRandomPhysical();
            }
        );
        addSafeDelegatedListener(
            container, '#random-personality-btn', 'click',
            function(e) {
                e.preventDefault();
                fillRandomPersonality();
            }
        );
    }

    // ============================================================
    // PER-FIELD RANDOM
    // ============================================================

    var PHYSICAL_FIELDS = {
        gender: 'char-gender',
        eyes:   'char-eyes',
        hair:   'char-hair',
        skin:   'char-skin',
        height: 'char-height',
        weight: 'char-weight',
        build:  'char-build'
    };

    var PERSONALITY_FIELDS = {
        traits:        'char-personality-traits',
        ideals:        'char-personality-ideals',
        bonds:         'char-personality-bonds',
        flaws:         'char-personality-flaws',
        alignment:     'char-personality-alignment',
        likes:         'char-personality-likes',
        dislikes:      'char-personality-dislikes',
        habits:        'char-personality-habits',
        fears:         'char-personality-fears',
        goals:         'char-personality-goals',
        authority:     'char-personality-authority',
        conflictStyle: 'char-personality-conflictStyle',
        socialStyle:   'char-personality-socialStyle',
        quirks:        'char-personality-quirks'
    };

    function readCurrentPhysicalFromForm() {
        var FormUtilsLocal = window.FormUtils;
        if (!FormUtilsLocal ||
            typeof FormUtilsLocal.getField !== 'function') {
            return {};
        }
        var physical = {};
        var keys = Object.keys(PHYSICAL_FIELDS);
        for (var i = 0; i < keys.length; i++) {
            var field = keys[i];
            var formId = PHYSICAL_FIELDS[field];
            physical[field] = FormUtilsLocal.getField(formId) || '';
        }
        return physical;
    }

    function bindFieldRandomButtons(container) {
        addSafeDelegatedListener(
            container, '.field-random-btn', 'click',
            function(e, target) {
                e.preventDefault();
                e.stopPropagation();

                var field = target.dataset
                    ? target.dataset.field
                    : null;
                if (!field) { return; }

                var Generator = window.CharacterGenerator;
                var FormUtilsLocal = window.FormUtils;
                if (!Generator || !FormUtilsLocal) {
                    notify('Generator not available.', 'error');
                    return;
                }

                if (PHYSICAL_FIELDS[field]) {
                    if (typeof Generator.generatePhysicalField !==
                        'function') {
                        notify(
                            'Generator does not support field ' +
                            'reroll.', 'error'
                        );
                        return;
                    }

                    var current = readCurrentPhysicalFromForm();
                    var newValue = Generator.generatePhysicalField(
                        field, current
                    );

                    if (newValue === null ||
                        newValue === undefined) {
                        return;
                    }

                    FormUtilsLocal.setField(
                        PHYSICAL_FIELDS[field], newValue
                    );
                    return;
                }

                if (PERSONALITY_FIELDS[field]) {
                    if (typeof Generator.generatePersonalityField !==
                        'function') {
                        notify(
                            'Generator does not support field ' +
                            'reroll.', 'error'
                        );
                        return;
                    }

                    var newPersonalityValue =
                        Generator.generatePersonalityField(field);
                    if (newPersonalityValue === null ||
                        newPersonalityValue === undefined) {
                        return;
                    }

                    FormUtilsLocal.setField(
                        PERSONALITY_FIELDS[field],
                        newPersonalityValue
                    );
                    return;
                }
            }
        );
    }

    // ============================================================
    // WORD HOARD NAME FIELD RANDOMISER
    // ============================================================

    function bindWordHoardNameButtons(container) {
        addSafeDelegatedListener(
            container, '.word-hoard-random-btn', 'click',
            async function(e, target) {
                e.preventDefault();
                e.stopPropagation();

                var fieldId = target.dataset
                    ? target.dataset.target
                    : null;
                var allowedFields = [
                    'char-firstName',
                    'char-middleName',
                    'char-lastName',
                    'char-nickname',
                    'char-alias'
                ];

                if (allowedFields.indexOf(fieldId) === -1) {
                    return;
                }

                var input = document.getElementById(fieldId);
                if (!input || !input.closest('#character-form')) {
                    return;
                }

                var WordHoard = window.WordHoard;
                if (!WordHoard ||
                    typeof WordHoard.random !== 'function') {
                    notify(
                        'Word Hoard is unavailable. Open the Word Hoard app once and try again.',
                        'error'
                    );
                    return;
                }

                var originalText = target.textContent;
                target.disabled = true;
                target.textContent = '…';

                try {
                    var words = await WordHoard.random(1);
                    if (!words || !words.length) {
                        notify(
                            'Word Hoard is empty. Add some words first.',
                            'error'
                        );
                        return;
                    }

                    input.value = words[0];
                    input.dispatchEvent(new Event('input', {
                        bubbles: true
                    }));
                    input.dispatchEvent(new Event('change', {
                        bubbles: true
                    }));
                    input.focus();
                } catch (err) {
                    console.error(
                        '[CharacterEvents] Word Hoard random failed:',
                        err
                    );
                    notify(
                        'Could not retrieve a word from Word Hoard.',
                        'error'
                    );
                } finally {
                    target.disabled = false;
                    target.textContent = originalText;
                }
            }
        );
    }

    function bindPreviousNameButtons(container) {
        addSafeDelegatedListener(
            container, '#add-previous-name-btn', 'click',
            function() {
                var containerEl = document.getElementById(
                    'previous-names-container'
                );
                if (!containerEl) { return; }

                if (CharacterForm &&
                    typeof CharacterForm.addPreviousNameRow ===
                    'function') {
                    CharacterForm.addPreviousNameRow(
                        containerEl, ''
                    );
                }

                var lastRow = containerEl.querySelector(
                    '.previous-name-row:last-child'
                );
                if (lastRow) {
                    var input = lastRow.querySelector(
                        '.previous-name-input'
                    );
                    if (input) { input.focus(); }
                }
            }
        );

        addSafeDelegatedListener(
            container, '.remove-previous-name', 'click',
            function(e, target) {
                e.preventDefault();
                var row = target.closest('.previous-name-row');
                if (!row) { return; }

                var parent = row.parentElement;
                if (!parent) { return; }

                if (parent.querySelectorAll(
                    '.previous-name-row'
                ).length <= 1) {
                    var input = row.querySelector(
                        '.previous-name-input'
                    );
                    if (input) { input.value = ''; }
                    return;
                }

                row.remove();
            }
        );

        addSafeDelegatedListener(
            container, '.previous-name-input', 'keydown',
            function(e, target) {
                if (e.key !== 'Enter') { return; }
                e.preventDefault();

                var parent = target.closest(
                    '#previous-names-container'
                );
                if (!parent) { return; }

                if (CharacterForm &&
                    typeof CharacterForm.addPreviousNameRow ===
                    'function') {
                    CharacterForm.addPreviousNameRow(parent, '');
                }

                var newRow = parent.querySelector(
                    '.previous-name-row:last-child'
                );
                var currentRow = target.closest(
                    '.previous-name-row'
                );
                if (newRow &&
                    currentRow &&
                    currentRow.parentElement === parent) {
                    currentRow.parentElement.insertBefore(
                        newRow, currentRow.nextSibling
                    );
                }

                if (newRow) {
                    var input = newRow.querySelector(
                        '.previous-name-input'
                    );
                    if (input) { input.focus(); }
                }
            }
        );
    }

    function bindNameHistoryButtons(container) {
        addSafeDelegatedListener(
            container, '#add-name-history-btn', 'click',
            function(e) {
                e.preventDefault();
                var historyContainer = document.getElementById('name-history-container');
                if (!historyContainer || !CharacterForm ||
                    typeof CharacterForm.addNameHistoryRow !== 'function') return;
                function value(id) {
                    var input = document.getElementById(id);
                    return input ? String(input.value || '').trim() : '';
                }
                var entry = {
                    id: window.IdUtils && window.IdUtils.generateId
                        ? window.IdUtils.generateId('name-history')
                        : 'name-history_' + Date.now(),
                    from: {
                        first: value('char-firstName'),
                        middle: value('char-middleName'),
                        last: value('char-lastName'),
                        nickname: value('char-nickname'),
                        alias: value('char-alias')
                    },
                    to: {},
                    reason: 'unspecified',
                    kind: 'name-change'
                };
                var row = CharacterForm.addNameHistoryRow(historyContainer, entry);
                if (row) {
                    var first = row.querySelector('[data-side="to"][data-key="first"]');
                    if (first) first.focus();
                }
            }
        );

        addSafeDelegatedListener(
            container, '.remove-name-history-entry', 'click',
            function(e, target) {
                e.preventDefault();
                var row = target.closest('.name-history-entry');
                if (row) row.remove();
            }
        );
    }

    function bindCareerButtons(container) {
        addSafeDelegatedListener(
            container, '#add-career-entry-btn', 'click',
            function(e) {
                e.preventDefault();
                var container2 = document.getElementById(
                    'career-status-container'
                );
                if (!container2) { return; }

                if (CharacterForm &&
                    typeof CharacterForm.addCareerEntryRow ===
                    'function') {
                    CharacterForm.addCareerEntryRow(container2);
                }

                var lastRow = container2.querySelector(
                    '.career-status-entry:last-child'
                );
                if (lastRow) {
                    var select = lastRow.querySelector(
                        '.career-status-select'
                    );
                    if (select) { select.focus(); }
                }
            }
        );

        addSafeDelegatedListener(
            container, '.remove-career-entry', 'click',
            function(e, target) {
                e.preventDefault();
                var row = target.closest('.career-status-entry');
                if (!row) { return; }

                var parent = row.parentElement;
                if (!parent) { return; }

                if (parent.querySelectorAll(
                    '.career-status-entry'
                ).length <= 1) {
                    var select = row.querySelector(
                        '.career-status-select'
                    );
                    var startEl = row.querySelector(
                        '.career-start-year'
                    );
                    var endEl = row.querySelector(
                        '.career-end-year'
                    );
                    var titleEl = row.querySelector('.career-title');
                    if (select) { select.value = ''; }
                    if (startEl) { startEl.value = ''; }
                    if (endEl) { endEl.value = ''; }
                    if (titleEl) { titleEl.value = ''; }
                    return;
                }

                row.remove();
            }
        );
    }

    function bindCareerStatusWizard(container) {
        addSafeDelegatedListener(
            container, '#career-wizard-btn', 'click',
            function(e) {
                e.preventDefault();
                handleCareerWizardOpen();
            }
        );
    }

    function bindCareerTransition(container) {
        addSafeDelegatedListener(
            container, '#career-transition-btn', 'click',
            function(e) {
                e.preventDefault();

                var charId =
                    typeof window.getCurrentEditId === 'function'
                        ? window.getCurrentEditId() : null;

                if (!charId) {
                    notify(
                        'Save the character before marking a ' +
                        'transition.',
                        'error'
                    );
                    return;
                }

                try {
                    openCareerTransitionModal(charId);
                } catch (err) {
                    console.warn(
                        '[CharacterEvents] ' +
                        'openCareerTransitionModal threw:', err
                    );
                    notify(
                        'Failed to open career transition: ' +
                            err.message,
                        'error'
                    );
                }
            }
        );
    }

    // ============================================================
    // ACADEMIC TAB
    // ============================================================

    function bindClassDropdown(container) {
        addSafeDelegatedListener(
            container, '#academic-class-add-btn', 'click',
            function(e) {
                e.preventDefault();

                var select = document.getElementById(
                    'academic-class-select'
                );
                if (!select) {
                    notify('Class dropdown not found.', 'error');
                    return;
                }

                var classId = select.value;
                if (!classId) {
                    notify('Please select a class.', 'error');
                    return;
                }

                handleAddClassById(classId);
            }
        );
    }

    function bindClassTagRemoval(container) {
        addSafeDelegatedListener(
            container, '.remove-class-tag', 'click',
            function(e, target) {
                e.stopPropagation();
                var classId = target.dataset.id;
                if (classId) { handleRemoveClass(classId); }
            }
        );
    }

    function bindStandaloneElimRemoval(container) {
        addSafeDelegatedListener(
            container, '[data-action="remove-standalone-elim"]',
            'click',
            function(e, target) {
                e.preventDefault();
                e.stopPropagation();
                handleRemoveStandaloneElim(target);
            }
        );
    }

    function handleRemoveStandaloneElim(buttonEl) {
        if (!buttonEl || !buttonEl.dataset) { return; }

        var eliminationId = buttonEl.dataset.eliminationId;
        var charId = buttonEl.dataset.characterId;

        if (!eliminationId) {
            notify('Elimination ID missing.', 'error');
            return;
        }
        if (!charId) {
            charId = typeof window.getCurrentEditId === 'function'
                ? window.getCurrentEditId() : null;
        }
        if (!charId) {
            notify('No character selected.', 'error');
            return;
        }

        var AcademyEliminations = getAcademyEliminations();
        if (!AcademyEliminations ||
            typeof AcademyEliminations.removeStandalone !==
            'function') {
            notify('Elimination module not available.', 'error');
            return;
        }

        if (!confirm('Remove this elimination record? The ' +
            'character will be eligible for future exams again.')) {
            return;
        }

        AcademyEliminations.removeStandalone(charId, eliminationId)
            .then(function(result) {
                if (result && result.success) {
                    var refreshed =
                        CharacterQueries.getCharacterById(charId);
                    refreshUI(refreshed || null);
                } else if (result && result.message) {
                    notify(result.message, 'error');
                }
            })
            .catch(function(err) {
                console.warn(
                    '[CharacterEvents] removeStandalone failed:', err
                );
                notify('Failed to remove elimination.', 'error');
            });
    }

    // ============================================================
    // COMBAT
    // ============================================================

    function bindCombatRollButtons(container) {
        addSafeDelegatedListener(
            container, '#roll-stats-btn', 'click', function(e) {
                e.preventDefault();
                handleRollStats();
            }
        );
        addSafeDelegatedListener(
            container, '#roll-magic-btn', 'click', function(e) {
                e.preventDefault();
                handleRollMagic();
            }
        );
        addSafeDelegatedListener(
            container, '#roll-hp-btn', 'click', function(e) {
                e.preventDefault();
                handleRollHP();
            }
        );
        addSafeDelegatedListener(
            container, '#roll-mp-btn', 'click', function(e) {
                e.preventDefault();
                handleRollMP();
            }
        );
    }

    function handleRollStats() {
        if (!CharacterStats ||
            typeof CharacterStats.rollPhysicalStats !== 'function') {
            notify('Stats module not available.', 'error');
            return;
        }

        var rolled = CharacterStats.rollPhysicalStats();
        var statKeys = CharacterStats.STAT_KEYS ||
            ['str', 'dex', 'con', 'int', 'wis', 'cha'];

        for (var i = 0; i < statKeys.length; i++) {
            var key = statKeys[i];
            FormUtils.setField('char-stat-' + key, rolled[key]);
            updateStatModifierDisplay(key, rolled[key]);
        }

        updatePhysicalClassDisplayFromInputs();
        notify('Random stats generated!', 'info');
    }

    function handleRollMagic() {
        if (!CharacterStats ||
            typeof CharacterStats.rollMagicalProficiencies !==
            'function') {
            notify('Magic module not available.', 'error');
            return;
        }

        var rolled = CharacterStats.rollMagicalProficiencies();

        if (MagicConstants) {
            var typeKeys = MagicConstants.getTypeKeys();
            for (var i = 0; i < typeKeys.length; i++) {
                var type = typeKeys[i];
                FormUtils.setField(
                    'char-magic-' + type, rolled[type]
                );
                updateMagicLevelDisplay(type, rolled[type]);
            }
            updateMagicCategoryTotals(rolled);
        }

        updateMagicalClassDisplayFromInputs();
        notify('Random magic generated!', 'info');
    }

    function handleRollHP() {
        if (!CharacterStats ||
            typeof CharacterStats.rollHP !== 'function') {
            notify('Stats module not available.', 'error');
            return;
        }

        var stats = readStatsFromInputs();
        var hp = CharacterStats.rollHP(stats);
        FormUtils.setField('char-hp', hp);
        notify('HP rolled: ' + hp, 'info');
    }

    function handleRollMP() {
        if (!CharacterStats ||
            typeof CharacterStats.rollMP !== 'function') {
            notify('Stats module not available.', 'error');
            return;
        }

        var magic = readMagicFromInputs();
        var mp = CharacterStats.rollMP(magic);
        FormUtils.setField('char-mp', mp);
        notify('MP rolled: ' + mp, 'info');
    }

    function bindCombatClassOverrides(container) {
        addSafeDelegatedListener(
            container, '#physical-class-override', 'change',
            function(e, target) {
                var classId = target.value;
                if (!classId) { return; }

                if (!CharacterStats ||
                    typeof CharacterStats.applyPhysicalClass !==
                    'function') {
                    notify('Stats module not available.', 'error');
                    return;
                }

                var newStats =
                    CharacterStats.applyPhysicalClass(classId);
                if (!newStats) {
                    notify('Could not apply class.', 'error');
                    return;
                }

                var statKeys = CharacterStats.STAT_KEYS ||
                    ['str', 'dex', 'con', 'int', 'wis', 'cha'];
                for (var i = 0; i < statKeys.length; i++) {
                    var key = statKeys[i];
                    FormUtils.setField(
                        'char-stat-' + key, newStats[key]
                    );
                    updateStatModifierDisplay(key, newStats[key]);
                }

                var displayEl = document.getElementById(
                    'derived-physical-class'
                );
                if (displayEl) {
                    displayEl.textContent =
                        CharacterStats.getPhysicalClassLabel(classId);
                }

                target.value = '';
                notify('Stats rewritten to match class.', 'info');
            }
        );

        addSafeDelegatedListener(
            container, '#broad-class-override', 'change',
            function(e, target) {
                var classId = target.value;
                var displayEl = document.getElementById(
                    'derived-broad-class'
                );
                if (!displayEl) { return; }

                if (!classId) {
                    updateMagicalClassDisplayFromInputs();
                    return;
                }

                if (MagicConstants) {
                    var cls = MagicConstants.getBroadClass(classId);
                    if (cls) {
                        displayEl.textContent = cls.label;
                    }
                }
            }
        );

        addSafeDelegatedListener(
            container, '#fine-class-override', 'change',
            function(e, target) {
                var classId = target.value;
                if (!classId) { return; }

                if (!CharacterStats ||
                    typeof CharacterStats.applyFineMagicalClass !==
                    'function') {
                    notify('Stats module not available.', 'error');
                    return;
                }

                var currentMagic = readMagicFromInputs();
                var newMagic =
                    CharacterStats.applyFineMagicalClass(
                        classId, currentMagic
                    );
                if (!newMagic) {
                    notify('Could not apply fine class.', 'error');
                    return;
                }

                if (MagicConstants) {
                    var typeKeys = MagicConstants.getTypeKeys();
                    for (var i = 0; i < typeKeys.length; i++) {
                        var type = typeKeys[i];
                        FormUtils.setField(
                            'char-magic-' + type,
                            newMagic[type]
                        );
                        updateMagicLevelDisplay(
                            type, newMagic[type]
                        );
                    }
                    updateMagicCategoryTotals(newMagic);
                }

                updateMagicalClassDisplayFromInputs();
                target.value = '';
                notify(
                    'Proficiency raised to Expert.', 'info'
                );
            }
        );
    }

    function bindCombatLiveUpdates(container) {
        addSafeDelegatedListener(
            container, '.stat-input', 'input',
            function(e, target) {
                var key = target.dataset.statKey;
                if (!key) { return; }
                var value = parseInt(target.value, 10);
                if (isNaN(value)) { return; }
                updateStatModifierDisplay(key, value);
                updatePhysicalClassDisplayFromInputs();
            }
        );

        addSafeDelegatedListener(
            container, '.magic-input', 'input',
            function(e, target) {
                var type = target.dataset.magicKey;
                if (!type) { return; }
                var value = parseInt(target.value, 10);
                if (isNaN(value)) { return; }
                updateMagicLevelDisplay(type, value);
                var magic = readMagicFromInputs();
                updateMagicCategoryTotals(magic);
                updateMagicalClassDisplayFromInputs();
            }
        );
    }

    function updateStatModifierDisplay(key, value) {
        var form = document.getElementById('character-form');
        if (!form) { return; }
        var el = form.querySelector(
            '[data-modifier-key="' + key + '"]'
        );
        if (!el) { return; }

        var num = parseInt(value, 10);
        if (isNaN(num)) { num = 10; }

        var modifier = Math.floor((num - 10) / 2);
        var display = (modifier >= 0 ? '+' : '') + modifier;
        el.textContent = display;

        if (modifier > 0) {
            el.style.color = 'var(--accent)';
        } else if (modifier < 0) {
            el.style.color = 'var(--danger)';
        } else {
            el.style.color = 'var(--text-dim)';
        }
    }

    function updateMagicLevelDisplay(type, value) {
        var form = document.getElementById('character-form');
        if (!form) { return; }
        var el = form.querySelector(
            '[data-magic-level="' + type + '"]'
        );
        if (!el) { return; }
        if (!MagicConstants ||
            typeof MagicConstants.getProficiencyLevelLabel !==
            'function') {
            return;
        }
        el.textContent =
            MagicConstants.getProficiencyLevelLabel(value);
    }

    function updateMagicCategoryTotals(magic) {
        if (!MagicConstants) { return; }
        var form = document.getElementById('character-form');
        if (!form) { return; }

        var order = (typeof MagicConstants.getCategoryOrder === 'function')
            ? MagicConstants.getCategoryOrder()
            : ['elemental', 'body', 'aether'];

        for (var oi = 0; oi < order.length; oi++) {
            var catId = order[oi];
            var types = MagicConstants.getCategoryTypes(catId);
            var total = 0;
            for (var t = 0; t < types.length; t++) {
                total += Number(magic[types[t]]) || 0;
            }
            var totalEl = form.querySelector(
                '[data-magic-total="' + catId + '"]'
            );
            if (totalEl) {
                totalEl.textContent = String(total);
            }
        }
    }

    function readStatsFromInputs() {
        var result = {};
        var statKeys = CharacterStats && CharacterStats.STAT_KEYS
            ? CharacterStats.STAT_KEYS
            : ['str', 'dex', 'con', 'int', 'wis', 'cha'];
        for (var i = 0; i < statKeys.length; i++) {
            var key = statKeys[i];
            var value = parseInt(
                FormUtils.getField('char-stat-' + key), 10
            );
            result[key] = isNaN(value) ? 10 : value;
        }
        return result;
    }

    function readMagicFromInputs() {
        var result = {};
        if (!MagicConstants) { return result; }
        var typeKeys = MagicConstants.getTypeKeys();
        for (var i = 0; i < typeKeys.length; i++) {
            var type = typeKeys[i];
            var value = parseInt(
                FormUtils.getField('char-magic-' + type), 10
            );
            result[type] = isNaN(value) ? 0 : value;
        }
        return result;
    }

    function updatePhysicalClassDisplayFromInputs() {
        if (!CharacterStats ||
            typeof CharacterStats.derivePhysicalClass !==
            'function') {
            return;
        }

        var stats = readStatsFromInputs();
        var result = CharacterStats.derivePhysicalClass(stats);

        var el = document.getElementById('derived-physical-class');
        if (!el) { return; }

        el.textContent = (result && result.class)
            ? result.class.label : '\u2014';
    }

    function updateMagicalClassDisplayFromInputs() {
        if (!CharacterStats ||
            typeof CharacterStats.deriveMagicalClasses !==
            'function') {
            return;
        }

        var magic = readMagicFromInputs();
        var result = CharacterStats.deriveMagicalClasses(magic);

        var broadEl = document.getElementById('derived-broad-class');
        var fineEl = document.getElementById('derived-fine-class');

        if (broadEl) {
            broadEl.textContent = result.broad
                ? result.broad.label : '\u2014';
        }
        if (fineEl) {
            fineEl.textContent = result.fine
                ? result.fine.label : '\u2014';
        }
    }

    function bindWeaponButtons(container) {
        addSafeDelegatedListener(
            container, '#add-weapon-btn', 'click',
            function(e) {
                e.preventDefault();
                var weaponsContainer = document.getElementById(
                    'weapons-container'
                );
                if (!weaponsContainer) { return; }

                if (CharacterForm &&
                    typeof CharacterForm.addWeaponRow ===
                    'function') {
                    CharacterForm.addWeaponRow(weaponsContainer);
                }

                var lastRow = weaponsContainer.querySelector(
                    '.weapon-entry:last-child'
                );
                if (lastRow) {
                    var nameInput = lastRow.querySelector(
                        '.weapon-name'
                    );
                    if (nameInput) { nameInput.focus(); }
                }
            }
        );

        addSafeDelegatedListener(
            container, '.remove-weapon', 'click',
            function(e, target) {
                e.preventDefault();
                var row = target.closest('.weapon-entry');
                if (!row) { return; }
                row.remove();
            }
        );
    }

    function bindSpecialMoveButtons(container) {
        addSafeDelegatedListener(
            container, '#add-physical-move-btn', 'click',
            function(e) {
                e.preventDefault();
                handleAddMove('physical');
            }
        );

        addSafeDelegatedListener(
            container, '#add-magical-move-btn', 'click',
            function(e) {
                e.preventDefault();
                handleAddMove('magical');
            }
        );

        addSafeDelegatedListener(
            container, '.remove-special-move', 'click',
            function(e, target) {
                e.preventDefault();
                var type = target.dataset.type;
                var moveId = target.dataset.moveId;
                if (!type || !moveId) { return; }
                handleRemoveMove(type, moveId);
            }
        );
    }

    function handleAddMove(type) {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        if (!charId) {
            notify('Please save the character first.', 'error');
            return;
        }

        var nameEl = document.getElementById(type + '-move-name');
        var descEl = document.getElementById(type + '-move-desc');

        var name = nameEl ? String(nameEl.value || '').trim() : '';
        var desc = descEl ? String(descEl.value || '').trim() : '';

        if (!name) {
            notify('Move name is required.', 'error');
            return;
        }

        if (!CharacterMoves ||
            typeof CharacterMoves.addSpecialMove !== 'function') {
            notify('Moves module not available.', 'error');
            return;
        }

        CharacterMoves.addSpecialMove(charId, type, name, desc)
            .then(function(result) {
                if (result && result.success) {
                    if (nameEl) { nameEl.value = ''; }
                    if (descEl) { descEl.value = ''; }

                    var char =
                        CharacterQueries.getCharacterById(charId);
                    if (char &&
                        CharacterStatsView &&
                        typeof CharacterStatsView.renderMovesSection ===
                        'function') {
                        CharacterStatsView.renderMovesSection(char);
                    }
                    return;
                }
                notify(
                    (result && result.message) ||
                    'Failed to add move.',
                    'error'
                );
            })
            .catch(function(err) {
                notify(
                    'Failed to add move: ' +
                    (err && err.message ? err.message : 'Unknown error'),
                    'error'
                );
            });
    }

    function handleRemoveMove(type, moveId) {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        if (!charId) {
            notify('No character selected.', 'error');
            return;
        }

        if (!confirm('Remove this move?')) { return; }

        if (!CharacterMoves ||
            typeof CharacterMoves.removeSpecialMove !== 'function') {
            notify('Moves module not available.', 'error');
            return;
        }

        CharacterMoves.removeSpecialMove(charId, type, moveId)
            .then(function(result) {
                if (result && result.success) {
                    var char =
                        CharacterQueries.getCharacterById(charId);
                    if (char &&
                        CharacterStatsView &&
                        typeof CharacterStatsView.renderMovesSection ===
                        'function') {
                        CharacterStatsView.renderMovesSection(char);
                    }
                    return;
                }
                notify(
                    (result && result.message) ||
                    'Failed to remove move.',
                    'error'
                );
            })
            .catch(function(err) {
                notify(
                    'Failed to remove move: ' +
                    (err && err.message ? err.message : 'Unknown error'),
                    'error'
                );
            });
    }

    // ============================================================
    // SOCIAL TAB
    // ============================================================

    function bindSocialButtons(container) {
        addSafeDelegatedListener(
            container, '#add-char-relationship-btn', 'click',
            function(e) {
                e.preventDefault();
                openRelationshipModal(null);
            }
        );

        addSafeDelegatedListener(
            container, '#view-char-social-graph', 'click',
            function(e) {
                e.preventDefault();
                openCharacterGraphModal();
            }
        );

        addSafeDelegatedListener(
            container, '.relationship-group-header', 'click',
            function(e, target) {
                e.preventDefault();
                var group = target.closest('.relationship-group');
                if (!group) { return; }
                var body = group.querySelector(
                    '.relationship-group-body'
                );
                var caret = group.querySelector(
                    '.relationship-group-caret'
                );
                if (!body) { return; }

                var isHidden = body.style.display === 'none';
                body.style.display = isHidden ? 'block' : 'none';
                if (caret) {
                    caret.textContent = isHidden
                        ? '\u25be' : '\u25b8';
                }
            }
        );

        addSafeDelegatedListener(
            container, '.edit-char-relationship', 'click',
            function(e, target) {
                e.preventDefault();
                e.stopPropagation();
                var relId = target.dataset.relId;
                if (relId) { openRelationshipModal(relId); }
            }
        );

        addSafeDelegatedListener(
            container, '.delete-char-relationship', 'click',
            function(e, target) {
                e.preventDefault();
                e.stopPropagation();
                var relId = target.dataset.relId;
                if (relId) { handleDeleteRelationship(relId); }
            }
        );

        addSafeDelegatedListener(
            container, '#close-char-graph-modal', 'click',
            function(e) {
                e.preventDefault();
                closeCharacterGraphModal();
            }
        );

        addSafeDelegatedListener(
            container, '#character-graph-modal', 'click',
            function(e, target) {
                if (e.target === target) {
                    closeCharacterGraphModal();
                }
            }
        );
    }

    function openRelationshipModal(relId) {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        if (!charId) {
            notify('Please save the character first.', 'error');
            return;
        }

        ensureSocialCoreInitialized();

        var SE = getSocialEvents();
        if (!SE ||
            typeof SE.handleAddRelationship !== 'function') {
            notify('Social module not available.', 'error');
            return;
        }

        try {
            SE.handleAddRelationship(relId || null);
        } catch (err) {
            console.warn(
                '[CharacterEvents] handleAddRelationship threw:', err
            );
            notify(
                'Failed to open relationship form: ' + err.message,
                'error'
            );
            return;
        }

        if (!relId) {
            var c1 = document.getElementById('rel-char1');
            if (c1) {
                c1.value = String(charId);
            }
            if (window.SocialViews &&
                typeof window.SocialViews.refreshClarificationLabels ===
                'function') {
                window.SocialViews.refreshClarificationLabels();
            }
            if (window.SocialViews &&
                typeof window.SocialViews
                    .refreshRelationshipAgePreview === 'function') {
                window.SocialViews.refreshRelationshipAgePreview();
            }
            if (window.SocialViews &&
                typeof window.SocialViews
                    .refreshRomanticOverlapWarning === 'function') {
                try {
                    window.SocialViews
                        .refreshRomanticOverlapWarning();
                } catch (e) {
                    console.warn(
                        '[CharacterEvents] overlap warning threw:', e
                    );
                }
            }
        }
    }

    function handleDeleteRelationship(relId) {
        if (!relId) { return; }

        var SocialCore = window.SocialCore;
        var SocialQueries = getSocialQueries();
        if (!SocialCore || !SocialQueries) {
            notify('Social module not available.', 'error');
            return;
        }

        var rel = SocialQueries.getRelationshipById(relId);
        if (!rel) {
            notify('Relationship not found.', 'error');
            return;
        }

        var name1 = 'Unknown';
        var name2 = 'Unknown';
        var label = 'relationship';

        var SocialConstants = window.SocialConstants;
        if (SocialConstants &&
            typeof SocialConstants.getLabel === 'function') {
            label = SocialConstants.getLabel(rel.typeId);
        }

        if (CharacterQueries) {
            var c1 = CharacterQueries.getCharacterById(
                rel.character1
            );
            var c2 = CharacterQueries.getCharacterById(
                rel.character2
            );
            if (c1) {
                name1 = CharacterQueries.getDisplayName(c1);
            }
            if (c2) {
                name2 = CharacterQueries.getDisplayName(c2);
            }
        }

        if (!confirm(
            'Delete the ' + label + ' relationship between ' +
            name1 + ' and ' + name2 + '?'
        )) {
            return;
        }

        SocialCore.deleteRelationship(relId)
            .then(function(result) {
                if (result && result.success) {
                    refreshCharacterSocialSection();

                    var SE = getSocialEvents();
                    if (SE && typeof SE.refreshUI === 'function') {
                        try { SE.refreshUI(); } catch (e) {}
                    }
                } else {
                    notify(
                        (result && result.message) ||
                        'Failed to delete relationship.',
                        'error'
                    );
                }
            })
            .catch(function(err) {
                console.warn(
                    '[CharacterEvents] delete relationship threw:', err
                );
                notify('Failed to delete relationship.', 'error');
            });
    }

    function refreshCharacterSocialSection() {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        if (!charId) { return; }

        var char = CharacterQueries.getCharacterById(charId);
        if (!char) { return; }

        if (CharacterViews &&
            typeof CharacterViews.renderCharacterSocial ===
            'function') {
            try {
                CharacterViews.renderCharacterSocial(char);
            } catch (e) {
                console.warn(
                    '[CharacterEvents] renderCharacterSocial failed:', e
                );
            }
        }
    }

    function openCharacterGraphModal() {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        if (!charId) {
            notify('Please save the character first.', 'error');
            return;
        }

        var SocialGraph = window.SocialGraph;
        if (!SocialGraph ||
            typeof SocialGraph.renderGraph !== 'function') {
            notify('Graph module not available.', 'error');
            return;
        }

        if (!CharacterViews ||
            typeof CharacterViews.buildGraphModalHTML !==
            'function') {
            notify('Character views module not available.', 'error');
            return;
        }

        var existing = document.getElementById(
            'character-graph-modal'
        );
        if (!existing) {
            var wrapper = document.createElement('div');
            wrapper.innerHTML =
                CharacterViews.buildGraphModalHTML();
            document.body.appendChild(wrapper.firstElementChild);
        }

        var modal = document.getElementById('character-graph-modal');
        if (modal &&
            Modal &&
            typeof Modal.showModal === 'function') {
            Modal.showModal(modal);
        } else if (modal) {
            modal.classList.remove('hidden');
            modal.style.display = 'flex';
        }

        setTimeout(function() {
            if (CharacterViews &&
                typeof CharacterViews.renderCharacterGraph ===
                'function') {
                CharacterViews.renderCharacterGraph(charId);
            }
        }, 50);
    }

    function closeCharacterGraphModal() {
        var modal = document.getElementById('character-graph-modal');
        if (!modal) { return; }

        if (Modal && typeof Modal.hideModal === 'function') {
            Modal.hideModal(modal);
        } else {
            modal.classList.add('hidden');
            modal.style.display = 'none';
        }
    }

    // ============================================================
    // JSON IMPORT / EXPORT
    // ============================================================

    function bindJsonImportExport(container) {
        addSafeDelegatedListener(
            container, '#export-character-json-btn', 'click',
            function(e) {
                e.preventDefault();
                handleCharacterJsonExport();
            }
        );

        addSafeDelegatedListener(
            container, '#import-character-json-btn', 'click',
            function(e) {
                e.preventDefault();
                handleCharacterJsonImport();
            }
        );
    }

    function handleCharacterJsonExport() {
        var JsonIo = getCharacterJSONIO();
        if (!JsonIo ||
            typeof JsonIo.handleExportCurrent !== 'function') {
            notify('JSON export is not available.', 'error');
            return;
        }

        try {
            JsonIo.handleExportCurrent();
        } catch (err) {
            console.warn(
                '[CharacterEvents] JSON export threw:', err
            );
            notify(
                'JSON export failed: ' + err.message,
                'error'
            );
        }
    }

    function handleCharacterJsonImport() {
        var JsonIo = getCharacterJSONIO();
        if (!JsonIo ||
            typeof JsonIo.handleImportIntoForm !== 'function') {
            notify('JSON import is not available.', 'error');
            return;
        }

        var shouldConfirm = false;
        var editId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;

        if (editId) {
            shouldConfirm = true;
        } else {
            var form = document.getElementById('character-form');
            if (form) {
                var first = form.querySelector('#char-firstName');
                var last = form.querySelector('#char-lastName');
                if ((first &&
                     String(first.value || '').trim() !== '') ||
                    (last &&
                     String(last.value || '').trim() !== '')) {
                    shouldConfirm = true;
                }
            }
        }

        if (shouldConfirm) {
            var char = editId
                ? CharacterQueries.getCharacterById(editId)
                : null;
            var name = char
                ? CharacterQueries.getDisplayName(char)
                : 'the current form';

            if (!confirm(
                'Importing will replace ' + name +
                '. The stored record will not change until you ' +
                'click Save. Continue?'
            )) {
                return;
            }
        }

        try {
            JsonIo.handleImportIntoForm();
        } catch (err) {
            console.warn(
                '[CharacterEvents] JSON import threw:', err
            );
            notify(
                'JSON import failed: ' + err.message,
                'error'
            );
        }
    }

    // ============================================================
    // FILLER MANAGER + CHARACTER ROSTER EXPORT
    // ============================================================

    function bindManageFillers(container) {
        var btn = document.getElementById('manage-fillers-btn');
        if (!btn) { return; }

        addSafeEventListener(btn, 'click', function(e) {
            e.preventDefault();

            var FM = getFillerManagerModal();
            if (!FM || typeof FM.openModal !== 'function') {
                notify(
                    'Filler manager is not available.', 'error'
                );
                return;
            }

            try {
                FM.openModal();
            } catch (err) {
                console.warn(
                    '[CharacterEvents] FillerManagerModal threw:', err
                );
                notify(
                    'Failed to open the filler manager: ' +
                        err.message,
                    'error'
                );
            }
        });
    }

    function bindCharacterRosterExport(container) {
        var btn = document.getElementById(
            'export-character-roster-btn'
        );
        if (!btn) { return; }

        addSafeEventListener(btn, 'click', function(e) {
            e.preventDefault();

            var Exporter = getCharacterRosterExport();
            if (!Exporter ||
                typeof Exporter.exportText !== 'function') {
                notify(
                    'Character roster export is not available.',
                    'error'
                );
                return;
            }

            var result;
            try {
                result = Exporter.exportText();
            } catch (err) {
                console.warn(
                    '[CharacterEvents] CharacterRosterExport threw:',
                    err
                );
                notify(
                    'Character roster export failed: ' + err.message,
                    'error'
                );
                return;
            }

            if (result && result.exported) {
                notify(
                    'Exported ' + result.count + ' character' +
                    (result.count === 1 ? '' : 's') + ': ' +
                    result.filename,
                    'success'
                );
                return;
            }

            notify(
                'Character roster export failed: ' +
                    ((result && result.error) || 'Unknown error'),
                'error'
            );
        });
    }

    // ============================================================
    // LIST-LEVEL EXPORT
    // ============================================================

    function bindListExportButton() {
        addSafeDelegatedListener(
            '#tab-characters', '#export-characters-btn', 'click',
            function(e) {
                e.preventDefault();

                var Picker = window.CharacterExportPicker || null;
                if (!Picker ||
                    typeof Picker.openModal !== 'function') {
                    notify(
                        'Character export is not available.',
                        'error'
                    );
                    return;
                }

                var CL = getCharacterList();
                var characterIds = null;

                if (CL &&
                    typeof CL.hasSelection === 'function' &&
                    CL.hasSelection() &&
                    typeof CL.getSelectedIds === 'function') {
                    characterIds = CL.getSelectedIds();
                }

                try {
                    Picker.openModal({
                        characterIds: characterIds
                    });
                } catch (err) {
                    console.warn(
                        '[CharacterEvents] ' +
                        'CharacterExportPicker.openModal threw:',
                        err
                    );
                    notify(
                        'Character export failed: ' + err.message,
                        'error'
                    );
                }
            }
        );
    }

    // ============================================================
    // SELECTION
    // ============================================================

    function bindListSelection() {
        addSafeDelegatedListener(
            '#tab-characters', '.char-list-checkbox', 'change',
            function(e, target) {
                if (e.stopPropagation) {
                    e.stopPropagation();
                }

                var charId = target.dataset
                    ? target.dataset.characterId
                    : null;
                if (!charId) { return; }

                var CL = getCharacterList();
                if (!CL ||
                    typeof CL.toggleSelected !== 'function' ||
                    typeof CL.render !== 'function') {
                    return;
                }

                CL.toggleSelected(charId);
                CL.render();
            }
        );

        addSafeDelegatedListener(
            '#tab-characters', '.char-list-checkbox-cell', 'click',
            function(e) {
                if (e.stopPropagation) {
                    e.stopPropagation();
                }
            }
        );

        addSafeDelegatedListener(
            '#tab-characters',
            '[data-action="char-clear-selection"]',
            'click',
            function(e) {
                e.preventDefault();
                e.stopPropagation();

                var CL = getCharacterList();
                if (!CL ||
                    typeof CL.clearSelection !== 'function' ||
                    typeof CL.render !== 'function') {
                    return;
                }

                CL.clearSelection();
                CL.render();
            }
        );
    }

    // ============================================================
    // CAREER STATUS FILTER TOGGLE
    // ============================================================

    function readCareerStatusCollapsedFromStorage() {
        try {
            var raw = sessionStorage.getItem(
                CAREER_STATUS_TOGGLE_STORAGE_KEY
            );
            if (raw === 'true') { return true; }
            if (raw === 'false') { return false; }
        } catch (e) {
            // Ignore.
        }
        return null;
    }

    function writeCareerStatusCollapsedToStorage(collapsed) {
        try {
            sessionStorage.setItem(
                CAREER_STATUS_TOGGLE_STORAGE_KEY,
                collapsed ? 'true' : 'false'
            );
        } catch (e) {
            // Ignore.
        }
    }

    function readCareerStatusCollapsedFromDOM() {
        var group = document.getElementById(
            'career-status-filter-group'
        );
        if (!group) { return false; }
        return group.dataset.collapsed === 'true';
    }

    function applyCareerStatusCollapsed(collapsed) {
        var group = document.getElementById(
            'career-status-filter-group'
        );
        var body = document.getElementById('char-status-filter');
        var toggle = document.getElementById(
            'career-status-filter-toggle'
        );
        if (!group || !body || !toggle) { return; }

        group.dataset.collapsed = collapsed ? 'true' : 'false';
        toggle.setAttribute(
            'aria-expanded', collapsed ? 'false' : 'true'
        );

        body.style.display = collapsed ? 'none' : 'grid';

        var caret = toggle.querySelector('.status-filter-caret');
        if (caret) {
            caret.textContent = collapsed ? '\u25b8' : '\u25be';
        }
    }

    function bindCareerStatusToggle(container) {
        var stored = readCareerStatusCollapsedFromStorage();
        if (stored === null) {
            _careerStatusCollapsed =
                readCareerStatusCollapsedFromDOM();
            writeCareerStatusCollapsedToStorage(
                _careerStatusCollapsed
            );
        } else {
            _careerStatusCollapsed = stored;
        }

        addSafeDelegatedListener(
            container, '#career-status-filter-toggle', 'click',
            function(e) {
                e.preventDefault();
                _careerStatusCollapsed = !_careerStatusCollapsed;
                writeCareerStatusCollapsedToStorage(
                    _careerStatusCollapsed
                );
                applyCareerStatusCollapsed(
                    _careerStatusCollapsed
                );
            }
        );
    }

    // ============================================================
    // SAVE / DELETE / SELECT
    // ============================================================

    function handleSave() {
        if (_saveInFlight) { return; }

        var dto = CharacterForm.collect();
        if (!dto) {
            notify('Failed to collect form data.', 'error');
            return;
        }

        var editId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        dto._editId = editId;

        _saveInFlight = true;

        CharacterCRUD.save(dto)
            .then(function(result) {
                if (result && result.success) {
                    var savedId = result.data
                        ? result.data.id : editId;
                    if (savedId) {
                        if (typeof window.setCurrentEditId ===
                            'function') {
                            window.setCurrentEditId(savedId);
                        }

                        // The save just committed a domain
                        // mutation. Invalidate the render cache
                        // so the post-save form shows the stored
                        // values rather than the pre-save DOM
                        // snapshot. Without this, "I saved but the
                        // change didn't stick" symptoms appear on
                        // fields the user edited (career entries,
                        // weapons, stats, etc.).
                        invalidateFormRenderCache();
                        CharacterForm.render(savedId);

                        var char =
                            CharacterQueries.getCharacterById(
                                savedId
                            );
                        refreshUI(char);
                        refreshCharacterReportButton();
                    }
                    return;
                }

                if (result && result.message) {
                    notify(result.message, 'error');
                }
            })
            .catch(function(err) {
                notify(
                    'An error occurred while saving: ' +
                    (err && err.message ? err.message : 'Unknown error'),
                    'error'
                );
            })
            .then(function() {
                _saveInFlight = false;
            });
    }

    function handleDelete(id) {
        if (!id) { return; }

        var char = CharacterQueries.getCharacterById(id);
        if (!char) {
            notify('Character not found.', 'error');
            return;
        }

        var name = CharacterQueries.getDisplayName(char);
        if (!confirm('Delete "' + name + '" permanently?')) {
            return;
        }

        CharacterCRUD.delete(id)
            .then(function(result) {
                if (result && result.success) {
                    var CL = getCharacterList();
                    if (CL &&
                        typeof CL.isSelected === 'function' &&
                        CL.isSelected(id) &&
                        typeof CL.toggleSelected === 'function') {
                        CL.toggleSelected(id);
                    }

                    if (typeof window.setCurrentEditId ===
                        'function') {
                        window.setCurrentEditId(null);
                    }
                    CharacterForm.hide();
                    refreshUI(null);
                    refreshCharacterReportButton();
                    notify(
                        'Character deleted successfully!', 'success'
                    );
                }
            })
            .catch(function() {
                notify(
                    'An error occurred while deleting.', 'error'
                );
            });
    }

    function handleCharacterSelect(id) {
        if (!id) { return; }

        var char = CharacterQueries.getCharacterById(id);
        if (!char) {
            notify('Character not found.', 'error');
            return;
        }

        if (typeof window.setCurrentEditId === 'function') {
            window.setCurrentEditId(id);
        }

        CharacterForm.render(id);
        refreshUI(char);
        refreshCharacterReportButton();

        var formContainer = document.getElementById(
            'character-form-container'
        );
        if (formContainer) {
            setTimeout(function() {
                formContainer.scrollIntoView({
                    block: 'nearest',
                    behavior: 'smooth'
                });
            }, 100);
        }

        closeSidebar();
    }

    function handleAddClassById(classId) {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        if (!charId) {
            notify('Please save the character first.', 'error');
            return;
        }

        if (!classId) {
            notify('Please select a class.', 'error');
            return;
        }

        var char = CharacterQueries.getCharacterById(charId);
        if (!char) {
            notify('Character not found.', 'error');
            return;
        }

        if (!AcademyClasses ||
            typeof AcademyClasses.addToClass !== 'function') {
            notify('Academy classes module not available.', 'error');
            return;
        }

        AcademyClasses.addToClass(charId, classId)
            .then(function(result) {
                if (result && result.success) {
                    invalidateFormRenderCache();
                    CharacterForm.render(charId);
                    var refreshedChar =
                        CharacterQueries.getCharacterById(charId);
                    refreshUI(refreshedChar);
                }
            })
            .catch(function(err) {
                notify('Failed to add class.', 'error');
                console.error(
                    '[CharacterEvents] handleAddClassById error:', err
                );
            });
    }

    /**
     * Currently unbound. See the ADD-BY-NAME IS CURRENTLY
     * UNBOUND note in the file header.
     */
    function handleAddClassByName(name) {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        if (!charId) {
            notify('Please save the character first.', 'error');
            return;
        }

        var char = CharacterQueries.getCharacterById(charId);
        if (!char) {
            notify('Character not found.', 'error');
            return;
        }

        if (!AcademyClasses ||
            typeof AcademyClasses.addClassByName !== 'function') {
            notify('Academy classes module not available.', 'error');
            return;
        }

        AcademyClasses.addClassByName(charId, name)
            .then(function(result) {
                if (result && result.success) {
                    invalidateFormRenderCache();
                    CharacterForm.render(charId);
                    var refreshedChar =
                        CharacterQueries.getCharacterById(charId);
                    refreshUI(refreshedChar);
                }
            })
            .catch(function() {
                notify('Failed to add class.', 'error');
            });
    }

    function handleRemoveClass(classId) {
        var charId = typeof window.getCurrentEditId === 'function'
            ? window.getCurrentEditId() : null;
        if (!charId) {
            notify('No character selected.', 'error');
            return;
        }

        if (!AcademyClasses ||
            typeof AcademyClasses.removeClassById !== 'function') {
            notify('Academy classes module not available.', 'error');
            return;
        }

        AcademyClasses.removeClassById(charId, classId)
            .then(function(result) {
                if (result && result.success) {
                    invalidateFormRenderCache();
                    CharacterForm.render(charId);
                    var refreshedChar =
                        CharacterQueries.getCharacterById(charId);
                    refreshUI(refreshedChar);
                }
            })
            .catch(function(err) {
                notify('Failed to remove class.', 'error');
                console.error(
                    '[CharacterEvents] handleRemoveClass error:', err
                );
            });
    }

    // ============================================================
    // PROFESSIONAL STINT BINDING
    // ============================================================

    function bindProfessionalStintActions(container) {
        addSafeDelegatedListener(
            container,
            '[data-action="end-professional-stint"]',
            'click',
            function(e, target) {
                e.preventDefault();
                e.stopPropagation();
                handleEndProfessionalStint(target);
            }
        );

        addSafeDelegatedListener(
            container,
            '[data-action="remove-professional-stint"]',
            'click',
            function(e, target) {
                e.preventDefault();
                e.stopPropagation();
                handleRemoveProfessionalStint(target);
            }
        );
    }

    // ============================================================
    // RANDOM FILL
    // ============================================================

    function fillRandomPhysical() {
        var physical = CharacterGenerator.generatePhysical();
        FormUtils.setField('char-eyes', physical.eyes);
        FormUtils.setField('char-hair', physical.hair);
        FormUtils.setField('char-skin', physical.skin);
        FormUtils.setField('char-height', physical.height);
        FormUtils.setField('char-weight', physical.weight);
        FormUtils.setField('char-build', physical.build);
        notify(
            'Random physical appearance generated!', 'info'
        );
    }

    function fillRandomPersonality() {
        var personality = CharacterGenerator.generatePersonality();

        FormUtils.setField(
            'char-personality-traits', personality.traits
        );
        FormUtils.setField(
            'char-personality-ideals', personality.ideals
        );
        FormUtils.setField(
            'char-personality-bonds', personality.bonds
        );
        FormUtils.setField(
            'char-personality-flaws', personality.flaws
        );
        FormUtils.setField(
            'char-personality-alignment', personality.alignment
        );
        FormUtils.setField(
            'char-personality-likes', personality.likes
        );
        FormUtils.setField(
            'char-personality-dislikes', personality.dislikes
        );
        FormUtils.setField(
            'char-personality-habits', personality.habits
        );
        FormUtils.setField(
            'char-personality-fears', personality.fears
        );
        FormUtils.setField(
            'char-personality-goals', personality.goals
        );

        FormUtils.setField(
            'char-personality-authority', personality.authority
        );
        FormUtils.setField(
            'char-personality-conflictStyle',
            personality.conflictStyle
        );
        FormUtils.setField(
            'char-personality-socialStyle',
            personality.socialStyle
        );
        FormUtils.setField(
            'char-personality-quirks', personality.quirks
        );

        notify('Random personality generated!', 'info');
    }

    // ============================================================
    // EXPOSE
    // ============================================================

    window.CharacterEvents = {
        init: init,
        destroy: destroy,
        removeAllEventListeners: removeAllEventListeners,
        refreshUI: refreshUI,
        handleAddClassById: handleAddClassById,
        handleAddClassByName: handleAddClassByName,
        handleRemoveClass: handleRemoveClass,
        refreshCharacterReportButton: refreshCharacterReportButton,

        openSidebar: openSidebar,
        closeSidebar: closeSidebar,
        toggleSidebar: toggleSidebar
    };

})();
