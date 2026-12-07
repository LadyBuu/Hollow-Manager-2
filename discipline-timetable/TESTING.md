# Standalone Timetable — Test Strategy

## Phase 0: baseline

**Status:** domain module extracted; 10 executable timetable regression tests pass; 12 browser/persistence/import tests remain TODO. GitHub Actions completed successfully on 2026-12-07: 70 total tests, 58 passed, 0 failed, 12 TODO.

The repository already uses Node's built-in test runner through `npm test`. Existing tests cover selected main-app behaviours (including IndexedDB, migrations, imports/exports and mutation flows), but the standalone timetable previously had no dedicated test file.

Phase 0 adds `tests/discipline-timetable.test.js`. Its TODO cases are the acceptance contract for the rebuild. They are intentionally marked TODO rather than written as brittle checks against private functions inside the current browser IIFE.

### Baseline limitations

- The timetable currently wraps all state, calculations, validation, import and DOM rendering in one immediately invoked browser function.
- Its scheduling rules are not exported as pure functions, so Node cannot test them without a DOM harness or a refactor.
- Static inspection confirms several known defects documented in [the repository audit](../AUDIT.md).
- This phase does not change application behaviour or migrate stored data.

### Required baseline checks

Before Phase 1 changes the implementation:

1. Run `npm test` on the repository's normal Node environment and record the pass/fail/TODO totals.
2. Open `discipline-timetable/index.html` in a clean browser profile and confirm the page boots without console errors.
3. Exercise an existing local-storage backup before testing destructive import/replace paths.
4. Record the current behaviour for semester totals, same-time sessions in different semesters, same-cell sessions, out-of-grid times, autosave refresh, and storage write failure.
5. Keep the existing standalone storage key and version unchanged unless a migration is explicitly designed and tested.

A browser-only baseline cannot be honestly claimed from static source inspection. The automated Node baseline has now been run in GitHub Actions: 70 total tests, 58 passed, 0 failed, 12 TODO. Browser interaction checks remain outstanding.

## Phase 1: domain module and executable tests

**Implemented in part:** `domain.js` now owns time parsing, slot ranges, overlap checks, year/semester scope rules, per-semester progress, ECTS totals, year overview data and slot validation. `app.js` delegates conflict checks and degree calculations to it. Full-year weekly targets appear in both semester views; their ECTS are counted once in the degree total. Unassigned-year disciplines remain visible in year-specific views and are reported separately in the degree overview.

Extract pure functions into a dependency-free module, separate from DOM and browser storage. At minimum, the module should own:

- state normalisation and validation;
- year/semester schedule-context rules;
- overlap detection;
- per-discipline and per-semester hour totals;
- year and degree ECTS totals;
- progress/completion calculations;
- import scope selection and stable identity mapping.

Convert every TODO in `tests/discipline-timetable.test.js` into an executable test against that module. Tests should use small explicit fixtures covering multiple years, both semesters, full-year and unassigned-year disciplines, duplicate names, overlapping and adjacent sessions, and import scopes.

## Phase 2: browser integration checks

After the domain suite passes, verify browser-specific behaviour separately:

- editor open/close and focus stability;
- dependent UI refresh after autosave;
- guarded local-storage failures;
- timetable rendering for all valid session times;
- import preview and replace/merge outcomes;
- export/import round trips;
- responsive layout at desktop and mobile widths.

Use a browser automation dependency only if the repository's existing tooling supports it or the added maintenance cost is justified. Do not introduce a large test framework merely to test a small standalone page.

## Acceptance rule

A fix is not complete because the page looks right once. Each corrected domain rule must have a regression test, and each browser-specific interaction must have a reproducible manual or automated verification note.


## Phase 2: guarded persistence and import transactions

**Implemented:** `persistence.js` provides guarded storage reads/writes with write read-back verification and a pure import planner. The app preserves its existing local-storage key and version 1 data shape. Failed writes are surfaced in the page status; edits remain in memory and can be exported using the existing whole-degree export. Imports are built on a cloned candidate and only committed to live state after storage succeeds.

- Merge and Replace match disciplines by stable IDs rather than names. Different IDs with identical names remain separate.
- Timetable Replace clears only the selected exported year/semester scope and retains sessions outside it.
- Import results report added, updated, matched, removed and conflict-skipped counts.
- Character schedule imports require an explicit semester selection and offer an optional academic year; blank year remains unassigned.
- Discipline autosave refreshes dependent summaries and timetable content. The editor node is detached before the list refresh and reinserted afterwards; the active field and text selection are restored to avoid the previous focus jump.
- The editor starts closed on initial load. Invalid name, hours and year values receive explicit feedback.

**Not claimed as complete:** no browser automation or manual browser verification has been performed. The existing TODOs for actual DOM focus behaviour, timetable collision rendering, legacy out-of-range entries, character import UI and end-to-end export/import remain until browser-level checks are added. The storage key and schema version were deliberately not changed, so no migration was necessary in this phase.


**Phase 2 verification:** GitHub Actions passed on commit `7328e02d06a5830d66331b57ea7449fb10ad1ce2` on 2026-12-07. The suite reported 73 tests, 65 passed, 0 failed and 8 TODO. This verifies the domain and persistence/import helper tests, not browser DOM behaviour. The eight remaining TODOs are browser-specific: same-cell rendering, legacy out-of-range rendering, autosave focus behaviour, invalid editor feedback, in-memory recovery UI, startup editor state, character import mapping UI, and end-to-end degree export/import round-trip.


Final Phase 2 verification: GitHub Actions passed on commit `5b4d3c6d0ec5ee4d1206c2a9193339f168f51da4` on 2026-12-07. The suite reported 76 tests, 68 passed, 0 failed and 8 TODO. New static smoke tests parse the browser controller and persistence module and verify that the standalone HTML loads `domain.js`, `persistence.js` and `app.js` in dependency order. This is not a substitute for interactive browser testing.
