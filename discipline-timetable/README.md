# Discipline Timetable

A standalone, dependency-free degree planner and weekly timetable builder.

## Run

Open `index.html` in a browser. Data is saved in that browser's local storage, independently of Hollow Manager 2. Use the export controls to create backups or move a plan to another browser/device.

## Features currently implemented

- Manage multiple independent degree plans in the degree library. Create, reopen and delete plans without mixing their disciplines or sessions. Existing single-degree browser data is migrated into the library on first load.
- Name each degree plan and store disciplines across multiple academic years.
- Create, edit and delete disciplines with year, semester, common/optional type, ECTS credits, weekly hours and colour.
- Filter the discipline list by year, semester and class type. Disciplines without an assigned year appear in year filters.
- Show a degree-wide ECTS total and a year overview with separate Semester 1 and Semester 2 totals (including full-year disciplines in each semester), plus a degree total that counts full-year credits only once.
- Switch the timetable view by academic year and semester.
- Add sessions to any day with a start time and duration; edit or delete sessions by clicking them.
- Validate session overlaps according to the current year/semester rules.
- Track scheduled duration against weekly-hour targets.
- Export the selected timetable scope, the currently open degree, or all saved degree plans in one backup file.
- Import timetable/degree JSON exports and Hollow Blades character schedule text exports.

## Known limitations

The domain and persistence logic is covered by Node tests, but these browser-level issues remain open and are tracked in the repository [audit](../AUDIT.md):

- The fixed 07:00–23:00 grid can still misrepresent legacy/imported sessions outside its supported range.
- Multiple sessions beginning in the same grid cell still need a rendering-level fix.
- Browser interaction, editor focus and responsive behaviour have not yet been verified in a real browser.
- Import is prepared transactionally and reported. The confirmation dialog previews the detected scope, incoming counts, replacement impact and merge conflicts before applying; it does not list every individual conflicting record.

## Scheduling rules

The shared rules live in `domain.js` and are used by both the browser app and Node regression tests. Weekly targets and scheduled hours are calculated in the selected semester context. Full-year disciplines count in both semester credit totals, so each semester shows its actual credit load. The degree-wide annual total still counts full-year credits only once; the two semester totals are workload views and should not be added together. Unassigned-year disciplines appear in year-specific views and have a separate row in the degree overview. Sessions conflict only when their year scope and semester scope overlap; full-year sessions overlap either semester. New sessions must fit within 07:00–23:00 and start on a half-hour boundary.

## Persistence and imports

The degree library is stored separately from the active plan in browser local storage. The `Degrees` control opens the library, where plans can be created, switched and deleted. `Export current degree` exports only the open plan; `Export all data` exports every saved plan and records which one was active. The first library load migrates the existing single-plan storage into a one-entry library without discarding it.\n\n`persistence.js` centralises guarded local-storage reads/writes and import planning. Writes are read back before being reported as successful. A failed write leaves the current in-memory plan intact and displays a warning; the existing Export whole degree control remains available as a recovery route. The storage key and data version remain `discipline-timetable-v1` / version 1, so existing plans are not migrated or rewritten into a new schema. Unknown, zero and malformed schema versions are rejected rather than silently normalised.

Imports are prepared against a cloned candidate state. Degree Replace replaces the whole plan; timetable Replace removes sessions only from the exported year/semester scope while preserving other years and semesters. Merge/replace matching uses stable discipline IDs, not names, so distinct same-name disciplines remain distinct. The result reports added, updated, matched, removed and conflict-skipped records. The candidate is persisted and verified before it replaces the live in-memory state.

Hollow Blades character schedule text has no academic year or semester metadata. The import dialog now requires an explicit semester and allows the year to remain unassigned. It does not infer either from the character or week label.

## Regression tests

The standalone timetable has a dedicated Node test file at `tests/discipline-timetable.test.js`. Domain and persistence/import helper tests run with the repository's built-in Node test runner. The latest verified GitHub Actions run (Phase 3, 2026-12-07) passed: 84 total tests, 76 passed, 0 failed and 8 TODO. The eight TODOs are browser-facing checks listed in `TESTING.md`; they are not counted as passing. Browser-only behaviour still requires a real browser check.

Run the repository test suite with:

```sh
npm test
```

Phase 1 extracted scheduling/domain logic into a dependency-free module. Phase 2 added a separate persistence/import module; the browser controller consumes both modules. Phase 3 added main-app boot/cache integrity tests and extended offline precaching to this standalone utility.

## Data format

Current-degree exports contain `degreeName`, `disciplines` and `slots`, plus `exportScope`. All-data exports use `exportScope: all-data` and contain a `degrees` array of independently stored plans plus `activeDegreeId`. Timetable exports also record `scopeYear` and `scopeSemester`; degree exports contain every year.

A discipline has an `id`, `name`, `year`, `semester`, `classType`, `credits`, `weeklyHours` and `color`. A slot has an `id`, `disciplineId`, `day` (Monday = 1 through Sunday = 7), `start` (24-hour HH:MM) and `duration` (hours).

This app intentionally does not implement groups, members, instructors, grades or assignments. Its data format is separate from the main Hollow Manager JSON format.
