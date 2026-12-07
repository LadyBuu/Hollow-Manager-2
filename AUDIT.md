# Hollow Manager 2 — Repository Audit

**Baseline audit date:** 2026-12-05  
**Branch reviewed:** `main`  
**Scope:** Repository structure, app entry point, package/test setup, documentation, and a focused code review of the standalone Discipline Timetable.

## Executive summary

> **Status update (2026-12-07):** This document began as a baseline audit. Phases 1–3 have since been implemented in part or in full; the historical findings and original action plan below are not a statement of current unresolved defects. See the implementation updates at the end of this file and the current [testing guide](discipline-timetable/TESTING.md). The latest CI run passed: 84 tests, 76 passed, 0 failed and 8 browser-level TODOs.

The repository is a substantial browser application with a modular JavaScript layout, IndexedDB-oriented persistence, a regression test suite, a PWA shell, and two separately hosted utilities (Word Hoard and Discipline Timetable). It is not a cleanly separated application yet: the main app still loads a large number of classic scripts in a fixed order, documentation has drifted from the actual entry point, and the standalone timetable has accumulated several correctness problems in its data model and calculations.

**At the time of the baseline audit, the standalone timetable was the highest-priority area.** Its interface and feature list promised degree-wide planning, per-year/per-semester schedules, ECTS accounting, conflict detection, import/replace/merge, and automatic saving. The original implementation did not consistently preserve those semantics; Phases 1 and 2 have since corrected the domain and persistence/import logic. In particular, semester-specific weekly hours are aggregated as though they occur in the same week, full-year and semester views can produce misleading completion totals, and timetable rendering has no robust handling for sessions outside its fixed grid or multiple sessions beginning in the same cell.

This is a static code audit, not a claim that every browser interaction or deployment path was manually exercised. Findings below distinguish direct code observations from regression risks and areas requiring runtime verification.

## Original priority summary (baseline findings, not current status)

| Priority | Area | Finding |
|---|---|---|
| P0 | Standalone timetable | Degree/year progress totals combine semester schedules and can report false completion |
| P0 | Standalone timetable | Grid rendering can hide sessions sharing a start cell and clips sessions outside its fixed 07:00–23:00 grid |
| P1 | Standalone timetable | Conflict rules and the combined-semester view do not have one consistent definition of simultaneity |
| P1 | Standalone timetable | Import replacement/merge has ambiguous scope semantics and silently skips conflicting imported sessions |
| P1 | Standalone timetable | Local-storage writes are not guarded; “saved automatically” can be shown without verified persistence |
| P1 | Standalone timetable | ECTS and weekly-hour summaries are incomplete for unassigned-year disciplines and semester-level progress |
| P1 | Main app | Script-order/global dependency architecture is fragile and difficult to validate |
| P1 | Documentation | Architecture documentation describes paths and modules that do not consistently match the current HTML script loading order |
| P2 | Main app | Test coverage is useful but does not currently protect the standalone timetable |
| P2 | PWA / packaging | The project has a PWA shell but no clear user-facing root README or documented release/verification workflow |

---

# 1. Standalone Discipline Timetable

Files reviewed:
- `discipline-timetable/index.html`
- `discipline-timetable/app.js`
- `discipline-timetable/style.css`
- `discipline-timetable/README.md`

The utility is correctly separated from the main app and does not import the main app's data model. It has a compact schema (`degreeName`, `disciplines`, `slots`) and uses its own local-storage keys. That separation is worth preserving.

## 1.1 Data model and degree semantics

### P0 — Weekly progress is calculated across incompatible semesters

The degree overview currently calculates:

- target hours as the sum of every discipline's `weeklyHours` in a year;
- scheduled hours as the sum of every slot attached to those disciplines;
- completion by comparing those two totals.

That is incorrect when a year contains Semester 1 and Semester 2 disciplines. They are separate teaching periods, not simultaneous weekly obligations. A year with 20 weekly hours in each semester can therefore be compared as if 40 hours were expected in one week. Conversely, combining semester slots can make a year appear complete even when one semester is not.

The top-level scheduled/target/remaining summaries have the same conceptual problem: they aggregate the currently visible discipline set without separating semester contexts. The all-semesters view is useful for browsing, but it must not pretend that semester-specific sessions all belong to one timetable week.

**Required correction:** calculate progress independently for each year and semester. Full-year disciplines must participate in both semester views, but their ECTS must be counted only once in the degree total. Define explicitly how full-year weekly hours are represented in semester progress, then use the same rule in the dashboard, year overview, and completion indicators.

### P1 — Unassigned-year disciplines disappear from the degree overview

Unassigned-year disciplines are intentionally shown in every year filter and are included in the global ECTS total. However, the year overview only iterates years found on explicitly assigned disciplines. It therefore omits unassigned-year credits and hours from every per-year row, while the global total includes them.

**Required correction:** show an explicit “Unassigned year” group in the degree overview, or clearly separate unassigned credits from year totals. Do not silently make the global and per-year totals appear inconsistent.

### P1 — ECTS summaries need clearer semester semantics

The current year overview separates Semester 1, Semester 2, and full-year credits, and adds each category once to the year total. That is a sound basis. However, the interface lacks a clear per-semester total/progress view in the main summary, and full-year credits can be misunderstood when users compare semester totals.

**Required correction:** retain the single-count degree total; show semester totals with full-year credits labelled separately or apportioned only if the user explicitly chooses such a convention. Never duplicate full-year ECTS into the degree total.

### P1 — Discipline identity is name-based during import

Import matching uses case-insensitive discipline names, with year and semester added for timetable-scope imports. Two genuinely distinct disciplines with the same name can be merged. Conversely, a renamed discipline can be imported as a new one.

**Required correction:** use stable IDs within an export/import lineage where possible, and provide a deterministic duplicate-resolution strategy. At minimum, surface matching decisions to the user rather than silently merging by name.

## 1.2 Timetable rendering and scheduling

### P0 — Multiple sessions beginning in the same grid cell are silently hidden

The renderer groups sessions by day and half-hour row, but when rendering a cell it selects only the first item in that group. Any additional session with the same start cell is not rendered as a second visible item. The conflict validator should normally prevent true same-context overlaps, but the current semester/year rules permit some overlapping records by design. Existing imported or legacy data can also contain collisions.

**Required correction:** render all entries or flag the cell as invalid. The renderer must never silently discard a stored session.

### P0 — The grid is fixed to 07:00–23:00 but input validation accepts a wider range

The grid creates 32 half-hour rows beginning at 07:00. Session validation accepts any valid 24-hour time, and only checks that the session ends by midnight. Starts before 07:00 are clamped into the first row; late sessions can be clamped into the last row or extend beyond the rendered table. This makes the visual position inaccurate and can make a saved session impossible to inspect properly.

**Required correction:** either generate grid rows from the earliest start/latest end in the selected view, or validate and communicate the supported time range. Never clamp a session into a misleading row.

### P1 — Conflict rules do not fully define “same timetable”

The current conflict check treats two sessions as conflicting only when their disciplines have the same assigned year and their semesters are equal or at least one is full-year. This means:
- Semester 1 and Semester 2 sessions may occupy the same time;
- a full-year session conflicts with either semester;
- two unassigned-year disciplines conflict with each other because both have `year === null`;
- an unassigned-year discipline does not conflict with a year-assigned discipline.

The first two rules are defensible only if the user is editing one semester at a time. However, the “all semesters” calendar can display both semester-specific sessions together, so the combined view may show overlaps that are not simultaneous in reality. The unassigned-year rule is also implicit rather than a documented policy.

**Required correction:** define a single schedule-context function (year + semester) and use it for validation, rendering, import, and progress calculations. An “all semesters” overview should distinguish semester layers rather than imply they compete for the same week. Decide and document whether unassigned-year sessions conflict with each other, and how they interact with year-specific sessions.

### P1 — Timetable completeness is based on summed duration, not coverage

The code compares the total duration of all sessions against the discipline's weekly target. It does not report over-scheduling, distinguish duplicate sessions, or make clear whether a weekly-hours target is per semester or for a full-year discipline. A discipline can exceed its target without a warning.

**Required correction:** calculate scheduled hours per discipline and applicable semester; show under- and over-scheduled states. Validate against the relevant schedule context.

## 1.3 Persistence and editor behaviour

### P1 — Local-storage writes can fail without a useful recovery path

Writes call `localStorage.setItem` directly. Quota errors, disabled storage, private browsing restrictions, or browser storage failures can throw and interrupt the interaction. The editor status text is updated to “Saved automatically” without a read-back or guarded persistence result.

**Required correction:** centralise persistence in a guarded save function. Show a visible error state if saving fails, preserve the unsaved in-memory state where possible, and provide an export/retry route. The UI must not claim a successful save after a failed write.

### P1 — Autosave updates data but does not consistently refresh dependent UI

Discipline input autosaves the underlying object and local-storage value, but does not rerender the discipline list, degree overview, progress totals, or timetable. Editing a discipline's year, semester, name, or weekly hours can therefore leave displayed values stale until another action triggers a render.

**Required correction:** after a valid autosave, update dependent UI without destroying the active editor state or moving focus. Debouncing may reduce excessive writes, but must not introduce data loss on navigation or page close.

### P2 — Invalid/incomplete editor values are silently ignored

Autosave returns early for a blank name or invalid year/hours. The user receives no validation message explaining why the change was not stored. Since the status can still contain an earlier “Saved automatically” message, it may imply that the latest edit was saved.

**Required correction:** distinguish saved, pending, and invalid states. Explain the field that needs correction.

### P2 — Initial page load opens a blank discipline editor

Startup calls `render(); openDiscipline();`, which opens the editor on initial load. This is inconsistent with a browse-first view and can be especially intrusive on a small screen.

**Required correction:** start with the editor closed. Open it only after the user selects Add or an existing discipline.

## 1.4 Import/export

### P1 — Replace and merge behaviour needs explicit, testable scope rules

The app supports whole-degree exports and year/semester timetable exports. It also imports Hollow Blades character schedule text. The current import flow normalises imported data and then:
- replaces all state for a degree-scope Replace;
- replaces timetable slots in a calculated scope for timetable-scope Replace;
- merges by matching discipline names;
- silently skips imported sessions that conflict with existing sessions.

There are edge cases around full-year disciplines in a semester-scoped replacement, name collisions, and the treatment of imported sessions that are rejected. The user is not given a report of what was added, reused, replaced, or skipped.

**Required correction:** make import a preview/transaction:
1. Parse and validate the entire file without mutating live state.
2. Show the detected scope and affected year/semester.
3. Show discipline matches and conflicts.
4. Apply the operation atomically.
5. Report imported, updated, skipped, and removed counts, with reasons.
6. Keep the existing state unchanged if validation or application fails.

The scope rules for full-year disciplines must be explicit. Replacing Semester 1 must not unexpectedly delete unrelated Semester 2 sessions, and must not leave stale sessions attached to a discipline whose metadata has changed.

### P2 — Character schedule conversion loses context

The text importer creates new unassigned-year, full-year, common disciplines with zero ECTS. It uses the character name and week only as a temporary alert label. This is a useful conversion path, but the user cannot assign the imported schedule to a student/year/semester before applying it.

**Required correction:** retain the current non-destructive import path, but add an explicit import mapping step for year and semester. Do not import this format into the main Hollow Manager data model or silently infer a year.

## 1.5 Standalone timetable testing

There are no timetable-specific automated tests in the current `tests/` directory. The package script runs Node's built-in test runner, but the existing suite focuses on the main application's modules and IndexedDB workflows.

Add tests before or alongside the fixes. Minimum coverage:

- year/semester conflict matrix, including full-year and unassigned-year disciplines;
- per-year and per-semester ECTS totals, including full-year credits counted once;
- per-semester weekly target and scheduled-hour calculations;
- all-years overview behaviour;
- sessions at the earliest/latest supported times and sessions crossing the grid boundary;
- multiple sessions with the same start cell;
- import degree Replace, timetable Replace, merge, duplicate names, and conflict reporting;
- malformed/legacy export normalisation;
- local-storage unavailable/quota failure;
- autosave updates to rendered summaries without losing editor focus.

Extract pure domain functions from the DOM controller so these calculations can be tested without a browser.

---

# 2. Main Hollow Manager application

## 2.1 Architecture and script loading

The main app is built from many browser-global scripts loaded in a manually maintained order in `index.html`. This is a workable legacy architecture, but it creates implicit dependencies and makes load-order regressions easy. The repository also contains architecture documentation with a script order and module tree that do not fully match the current entry point. For example, the documented calendar module structure and the current application script list should not be assumed to be interchangeable.

**Recommendation:** do not attempt a wholesale module-system rewrite as the first cleanup. First generate/maintain an accurate dependency inventory, add a script-load smoke test, and document the actual boot sequence. Then migrate high-change modules incrementally behind stable public APIs.

## 2.2 Persistence and mutation pipeline

The repository has a central IndexedDB database layer, mutation pipeline, import/export tests, migration tests, and an IndexedDB integration test. This is a good foundation. The risk is the number of global services and the complexity of coordinating state, rollback, persistence, and UI updates.

**Recommendation:** keep domain mutations behind the mutation pipeline. Add explicit failure-path tests for save errors and ensure UI success notifications only occur after persistence resolves successfully.

## 2.3 UI and CSS

The application has separate stylesheets for major domains, but some shared stylesheets are very large. This increases the chance of selector leakage and makes theme regressions harder to isolate. The standalone timetable has its own stylesheet and theme selector, which is appropriate, but its theme compatibility needs a documented source of truth.

**Recommendation:** avoid a broad CSS rewrite. Start by identifying duplicate selectors, global element selectors, and theme overrides that affect unrelated modules. Add visual smoke checks for narrow/mobile layouts and every theme family before consolidating styles.

## 2.4 PWA and offline behaviour

The root app includes a web manifest and service worker. This means cache invalidation and offline fallback are part of the application contract, not optional polish.

**Recommendation:** audit the service worker cache list against the actual entry point and every linked standalone utility. Ensure new or changed files are not trapped behind stale cached assets. Add a deployment smoke test for the root app, Word Hoard, and Discipline Timetable paths.

## 2.5 Tests and package configuration

The repository has a Node test suite and uses `node --test`. The current tests cover several important main-app behaviours, but there are no standalone timetable tests. The package description says “Regression test tooling” rather than describing the application, and there is no root README to explain the project, local run instructions, test command, data storage, or standalone tools.

**Recommendation:** add a root README, keep the test command documented, and make the timetable a first-class test target.

---

# 3. Documentation drift

Documentation is not currently a reliable single source of truth.

- `discipline-timetable/README.md` describes intended functionality but does not disclose known calculation/rendering limitations.
- `js/architecture2.md` and `js/docs/architecture.md` describe a broad architecture, but the documented module paths and loading order should be checked against the actual current `index.html`.
- `js/migration.md` is a migration note for a particular refactor period, not a current application guide.
- There is no root-level README explaining how the repository is organised or how to run its tests.

The documentation changes accompanying this audit add a root project guide and clarify the standalone timetable's current behaviour and known limitations. The architecture documents should be reconciled during the architecture phase rather than rewritten from assumptions.

---

# 4. Recommended action plan

## Phase 0 — Establish a trustworthy baseline

1. Add a root README with app layout, run instructions, storage model, test command, and standalone utility links.
2. Add timetable-specific test scaffolding and extract pure calculations.
3. Add a browser smoke test for the root app and both standalone utilities.
4. Record the current test baseline and any known failing checks.

**Exit criteria:** the repository can be launched and its core routes checked; tests can exercise timetable domain logic without a DOM.

## Phase 1 — Repair timetable correctness

1. Define canonical schedule contexts: academic year + semester.
2. Fix weekly-hour and completion calculations per year and semester.
3. Fix ECTS presentation, including unassigned-year credits and single-count full-year credits.
4. Fix conflict detection and all-semesters rendering semantics.
5. Make the grid render every stored session and handle its actual time range.
6. Add over-scheduling and invalid-session feedback.

**Exit criteria:** no false completion states, no silently hidden sessions, and conflict results match the documented schedule-context rules.

## Phase 2 — Make data safe

1. Centralise guarded local-storage reads/writes.
2. Add a visible save state and storage-failure recovery.
3. Ensure autosave refreshes all derived UI while preserving focus.
4. Add schema versioning and explicit normalisation/migration tests.
5. Make imports previewable and transactional, with a complete result report.

**Exit criteria:** failed saves/imports do not masquerade as success or partially corrupt the current plan.

## Phase 3 — Main-app reliability

1. Verify the actual script dependency order against the architecture docs.
2. Add startup smoke tests for missing scripts/globals and failed initialisation.
3. Audit mutation-pipeline failure handling and persistence notifications.
4. Audit service-worker cache coverage and stale-cache behaviour.
5. Fix only confirmed high-impact CSS/theme/mobile regressions.

**Exit criteria:** boot and deployment failures are detectable, and architecture documentation reflects the shipped app.

## Phase 4 — Consolidation and quality

1. Reduce duplicated helpers and stale documentation.
2. Split large high-change modules only where boundaries are clear.
3. Add regression coverage for critical workflows across themes and mobile widths.
4. Update the root README and module docs as implementation changes land.

**Exit criteria:** maintainable boundaries, repeatable tests, and documentation that describes current behaviour rather than aspirations.

---

# 5. Audit limitations and verification status

This review inspected the current default-branch source and repository structure through GitHub. It did not execute the application in a real browser, inspect the user's local browser storage, or verify a deployed hosting environment. No claim is made that every main-app feature is broken. Findings about the standalone timetable's arithmetic and rendering are based on direct inspection of its current implementation; runtime-only issues should be confirmed with the regression tests added in Phase 0.

**Historical note:** this warning applied when the baseline audit was first written. Implementation updates are recorded below. Current completion and verification status is summarised at the top of this document.


## Phase 1 implementation update (2026-12-07)

The first domain extraction is now committed. `discipline-timetable/domain.js` is a dependency-free module loaded before the browser UI and imported by Node tests. The app now delegates session conflict checks, semester progress calculations, ECTS totals and year overview calculations to this shared module.

Implemented rules:

- Semester 1 and Semester 2 weekly targets are calculated independently.
- Full-year disciplines contribute their weekly target and scheduled hours to both semester views, but their ECTS are counted once in the degree total.
- Unassigned-year disciplines remain included in year-specific views, and their credits are now shown in a separate overview row.
- Semester 1 and Semester 2 sessions at the same time do not conflict. A full-year session conflicts with either semester in the same year.
- Unassigned-year sessions conflict with other unassigned-year sessions, but do not block year-assigned schedules.
- New sessions are validated against the displayed 07:00–23:00 range and half-hour start boundaries.

Ten executable domain tests now cover the rules above. Twelve TODO tests remain for browser rendering, autosave, storage failures, editor startup and import/export behaviour. The GitHub Actions regression workflow is being used to run the suite; the final run result must be checked before treating this phase as verified.

Remaining Phase 1/2 work: make legacy out-of-range sessions visible or report them, avoid hiding multiple sessions in one grid cell, refresh summaries on autosave, harden storage writes, and make import matching/scoping transactional and report skipped records. No stored-data schema or local-storage key was changed.


Phase 1 verification update: GitHub Actions completed successfully on 2026-12-07. The repository test run reported 70 tests total, 58 passed, 0 failed and 12 TODO. This includes 10 executable timetable domain tests. The existing theme-count test was also corrected from 20 to 21 to match the currently supported theme list. Browser-level verification has not yet been performed.


## Phase 2 implementation update (2026-12-07)

The standalone timetable now has `discipline-timetable/persistence.js`, a dependency-free helper used by the browser app and Node tests.

Implemented:

- Centralised guarded local-storage reads and writes. Writes are verified by reading the stored value back; unavailable storage, quota errors and mismatched read-back are reported instead of being presented as successful saves.
- The existing `discipline-timetable-v1` key and version 1 state shape are unchanged. No destructive migration was introduced.
- Autosave now refreshes the list, ECTS/progress summaries and timetable. The editor is detached before the list is rebuilt, then reinserted with the active field and text selection restored.
- Invalid discipline names, weekly hours and academic years receive visible feedback. The blank editor no longer opens on page load.
- Imports are prepared against a cloned candidate. Degree Replace, scoped timetable Replace and Merge are handled before live state is changed. The candidate is written and verified before it replaces the in-memory state; failed import persistence leaves the existing plan untouched.
- Discipline matching uses stable export IDs rather than names. Different same-name disciplines are kept distinct. The import result reports added, updated, matched, removed and conflict-skipped counts.
- Character schedule text imports require an explicit semester selection and allow an optional year. The importer does not infer academic context from a character name or week number.

Regression tests were added for guarded storage, write verification, same-name identity handling, degree replacement isolation, timetable replacement scope and conflict reporting. GitHub Actions must be checked on the final Phase 2 commit before calling the automated suite green.

Remaining browser-level work: visually verify editor focus restoration, import dialog mapping, status feedback, mobile layout, same-cell session rendering and legacy out-of-range sessions. The fixed grid and same-cell rendering findings from Phase 1 are not claimed as resolved by this phase.


Phase 2 verification update: GitHub Actions passed on the final Phase 2 code commit (`7328e02d06a5830d66331b57ea7449fb10ad1ce2`) on 2026-12-07. The regression suite reported 73 tests, 65 passed, 0 failed and 8 TODO. This covers the pure domain and persistence/import helper tests. It does not substitute for browser verification; the eight remaining TODO cases are browser-facing checks, including timetable rendering, editor focus, startup state, character import mapping and end-to-end export/import.


Final Phase 2 verification: GitHub Actions passed on commit `5b4d3c6d0ec5ee4d1206c2a9193339f168f51da4` on 2026-12-07. The suite reported 76 tests, 68 passed, 0 failed and 8 TODO. Static smoke tests now parse the browser scripts and verify standalone script dependency order. Version 1 remains the active data schema; unknown, zero and malformed versions are rejected. No schema migration was needed because the stored format and key were preserved.


## Phase 3 implementation update (2026-12-07)

Phase 3 targeted main-app boot reliability, mutation failure handling and PWA shell coverage.

Implemented:

- Added `tests/app-shell-integrity.test.js`. It checks that all local scripts/stylesheets referenced by the root `index.html` exist, are unique, are included in the service-worker shell, and that every declared cache path exists.
- Added explicit ordering checks for ActivityLog → MutationPipeline → Database → DataLoader/TabManager → Bootstrap → app shell, plus checks that every `Bootstrap.REQUIRED_MODULES` file is loaded before bootstrap and that dependency scripts remain synchronous.
- Audited the service-worker shell against the live entry point: all 206 local scripts and 18 stylesheets are covered. Extended offline precaching to the standalone Discipline Timetable assets and bumped the cache from `hollow-manager-shell-v11` to `v12` so installed clients refresh the shell.
- Reviewed the existing mutation pipeline and its regression harness. Added tests proving that `saveData()` returning `false` rolls back and never emits a success notification, and that a post-save UI callback failure does not roll back data that has already persisted.
- Added `js/docs/BOOT_SEQUENCE.md` as the current source of truth for script/style order and PWA cache coverage. Replaced stale script-order blocks in both architecture documents with references to that verified sequence.
- Corrected the root README's obsolete statement that the standalone timetable has no automated tests.

Verification: GitHub Actions passed on the Phase 3 implementation commit `d6756f41748f7ce7dc74973e8b8af267637418a5`, with 84 tests total, 76 passed, 0 failed and 8 existing browser-level TODOs. This is static repository integrity and unit-test verification. It does not claim that a real browser install/offline cycle or visual mobile/theme review has been performed.


## Current status summary

| Area | Status | Evidence / remaining work |
|---|---|---|
| Timetable domain calculations and year/semester rules | Implemented | `domain.js` plus executable domain tests |
| Timetable guarded persistence and transactional import planning | Implemented | `persistence.js` plus storage/import regression tests |
| Main-app script order and asset/cache integrity | Implemented as automated checks | `tests/app-shell-integrity.test.js` and `js/docs/BOOT_SEQUENCE.md` |
| Mutation persistence failure handling | Regression-tested | `tests/mutation-pipeline.test.js` covers false save results and post-save callback failure |
| PWA offline shell coverage | Updated, not browser-verified | Cache v12 includes all main entry-point assets and both standalone utilities; real install/offline lifecycle still needs browser verification |
| Timetable browser rendering/editor behaviour | Outstanding | Eight explicit browser TODOs in `tests/discipline-timetable.test.js` |
| Main-app visual/mobile/theme review | Not performed in this phase | Requires real browser and viewport checks |

**Latest verification:** GitHub Actions run [47931399808](https://github.com/LadyBuu/Hollow-Manager-2/actions/runs/47931399808) passed on 2026-12-07: 84 tests, 76 passed, 0 failed and 8 TODO. This verifies automated tests and static repository contracts, not actual browser rendering, IndexedDB interaction in a user session, service-worker installation or a deployed GitHub Pages environment.
