# Standalone Timetable — Testing Guide

## Current status

The timetable has executable domain and persistence/import tests in `tests/discipline-timetable.test.js`. The browser controller and persistence module are also syntax-checked, and the standalone HTML script dependency order is checked.

The latest repository-wide GitHub Actions run, on 2026-12-07, passed with **84 tests total, 76 passed, 0 failed and 8 TODO**. The automated suite also guards the startup initialization order that previously caused an `EMPTY_STATE` temporal-dead-zone crash. The eight TODOs below are deliberately outstanding browser-level acceptance checks. They are not passing tests.

Run the suite from the repository root:

```sh
npm install
npm test
```

## Automated coverage

The timetable tests cover:

- Independent weekly targets and completion for each academic year and semester.
- Full-year disciplines contributing to both semester progress views while ECTS are counted once.
- Unassigned-year disciplines in year views and the degree overview.
- Year/semester conflict rules, including full-year sessions and unassigned-year sessions.
- Under- and over-scheduled weekly hours.
- Supported session time validation.
- Guarded local-storage reads and writes, including read-back verification.
- Stable-ID import matching, same-name discipline separation, replacement scope, conflict reporting and transactional candidate preparation.
- Rejection of unsupported data schema versions.
- JavaScript syntax for the standalone controller and persistence module.
- Correct script dependency order in the standalone HTML.
- `EMPTY_STATE` is initialised before the startup call to `loadState()`.

The main application also has `tests/app-shell-integrity.test.js`, which verifies local entry-point assets, service-worker cache coverage, critical script ordering and Bootstrap dependency registration.

## Outstanding browser acceptance checks

These eight checks remain TODO in `tests/discipline-timetable.test.js`:

1. Render every stored session, or visibly report invalid collisions instead of hiding entries.
2. Render valid sessions outside 07:00–23:00 without clamping them to misleading positions.
3. Refresh dependent summaries after discipline autosave without moving focus or collapsing the editor.
4. Report invalid editor input instead of leaving a stale saved status.
5. Preserve recoverable in-memory edits and offer export after storage failure.
6. Start with the discipline editor closed on a fresh page load.
7. Import a character schedule without silently assigning an academic year or semester.
8. Round-trip a whole-degree export across all years and semesters.

These require DOM/browser behaviour. Static parsing and pure-function tests cannot prove them.

## Manual verification procedure

Before testing destructive import or storage paths, export a whole-degree backup.

1. Open `discipline-timetable/index.html` through a local static HTTP server.
2. Open browser developer tools and check for startup errors.
3. Create disciplines across at least two years, both semesters, and one full-year discipline.
4. Check that the editor opens and closes by clicking its discipline card. Edit fields and confirm focus remains stable.
5. Schedule sessions in each semester, including a full-year session. Confirm conflicts follow the documented year/semester rules.
6. Import a timetable export using both Merge and Replace. Confirm sessions outside a timetable export's scope remain unchanged.
7. Import a Hollow Blades character schedule. Confirm a semester is explicitly selected and a blank year remains unassigned.
8. Export the whole degree, clear only a disposable test profile, import the export, and compare all years, disciplines and sessions.
9. Simulate unavailable or quota-limited local storage if the browser tooling permits it. Confirm the UI does not claim a successful save and that the current in-memory plan can be exported.
10. Repeat the key layout and editor checks at desktop and mobile viewport widths.

Record browser name/version, viewport, steps and outcome when closing a TODO. Do not mark a browser check complete based only on the Node suite.

## Data compatibility

The active storage key remains `discipline-timetable-v1` and the stored schema remains version 1. No migration is currently required. Unknown, zero and malformed schema versions are rejected. Keep the existing key and shape unless a separately reviewed migration is introduced with backup and regression coverage.
