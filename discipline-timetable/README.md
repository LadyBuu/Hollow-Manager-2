# Discipline Timetable

A standalone, dependency-free degree planner and weekly timetable builder.

## Run

Open `index.html` in a browser. Data is saved in that browser's local storage, independently of Hollow Manager 2. Use the export controls to create backups or move a plan to another browser/device.

## Features currently implemented

- Name a degree plan and store disciplines across multiple academic years.
- Create, edit and delete disciplines with year, semester, common/optional type, ECTS credits, weekly hours and colour.
- Filter the discipline list by year, semester and class type. Disciplines without an assigned year appear in year filters.
- Show a degree-wide ECTS total and a year overview with separate Semester 1, Semester 2 and full-year credit figures.
- Switch the timetable view by academic year and semester.
- Add sessions to any day with a start time and duration; edit or delete sessions by clicking them.
- Validate session overlaps according to the current year/semester rules.
- Track scheduled duration against weekly-hour targets.
- Export the selected timetable scope or the whole degree plan.
- Import timetable/degree JSON exports and Hollow Blades character schedule text exports.

## Known limitations under audit

The current implementation is under review. Until the issues in the repository [audit](../AUDIT.md) are fixed:

- Browser interaction, local-storage failure handling and import/replace workflows still need dedicated regression coverage.
- The timetable grid is fixed to 07:00–23:00; newly saved sessions are now validated against that same range, but legacy/imported out-of-range entries still need rendering treatment.
- Multiple sessions starting in the same grid cell are not all guaranteed to be visible.
- Import matching is name-based and conflicting imported sessions may be skipped without a detailed report.
- Storage errors are not consistently surfaced to the user, despite the automatic-save status text.

These are known audit findings, not intended behaviour.

## Scheduling rules

The shared rules live in `domain.js` and are used by both the browser app and Node regression tests. Weekly targets and scheduled hours are calculated in the selected semester context. Full-year disciplines count in both semester views, while their ECTS count once in the degree total. Unassigned-year disciplines appear in year-specific views and have a separate row in the degree overview. Sessions conflict only when their year scope and semester scope overlap; full-year sessions overlap either semester. New sessions must fit within 07:00–23:00 and start on a half-hour boundary.

## Regression tests

The standalone timetable has a dedicated Node test file at `tests/discipline-timetable.test.js`. The first 10 domain regression tests now run against the shared `domain.js` module. The latest GitHub Actions run passed: 70 total tests, 58 passed, 0 failed and 12 TODO. Remaining TODO cases cover browser interactions, storage failure handling and import/export.

Run the repository test suite with:

```sh
npm test
```

Phase 1 will extract the scheduling/domain logic into a dependency-free module and convert the TODO contract into executable tests. The browser UI will remain a thin consumer of that module.

## Data format

Exports contain `degreeName`, `disciplines` and `slots`, plus `exportScope`. Timetable exports also record `scopeYear` and `scopeSemester`; degree exports contain every year.

A discipline has an `id`, `name`, `year`, `semester`, `classType`, `credits`, `weeklyHours` and `color`. A slot has an `id`, `disciplineId`, `day` (Monday = 1 through Sunday = 7), `start` (24-hour HH:MM) and `duration` (hours).

This app intentionally does not implement groups, members, instructors, grades or assignments. Its data format is separate from the main Hollow Manager JSON format.
