# Hollow Manager 2

A browser-based world and character management application, with separate utilities for degree scheduling and word collection.

## Applications

- **Hollow Manager 2:** the main application, opened from `index.html`.
- **Discipline Timetable:** a standalone degree planner and weekly timetable builder at [discipline-timetable/](discipline-timetable/). It has its own data store and does not depend on the main app.
- **Word Hoard:** a standalone word collection utility at [word-hoard/](word-hoard/).

## Run locally

This is a static browser application. You can open `index.html` directly for basic use. For service-worker/PWA behaviour and consistent local routing, serve the repository root through a local static HTTP server.

The Discipline Timetable can be opened directly from `discipline-timetable/index.html`. Its data is stored in that browser's local storage, separately from the main app. Export backups regularly; browser-local data is not automatically synchronised between devices.

## Tests

Requirements: Node.js with the dependencies in `package.json` installed.

```sh
npm install
npm test
```

The test suite uses Node's built-in test runner. The standalone timetable currently has no dedicated automated test suite; this is tracked in [AUDIT.md](AUDIT.md).

## Data and backups

The main application uses its own persistence layer and JSON import/export tools. The standalone timetable uses local storage and provides separate timetable and whole-degree JSON exports. These formats are not interchangeable. Do not import a main-app backup into the timetable utility.

## Project structure

- `index.html`: main app entry point and script loading.
- `js/`: application logic, core services, domain modules, and documentation.
- `css/`: main app styles and theme rules.
- `discipline-timetable/`: independent degree planner.
- `word-hoard/`: independent word collection utility.
- `tests/`: automated regression tests.
- `service-worker.js` and `manifest.webmanifest`: PWA support.

## Current maintenance status

See [AUDIT.md](AUDIT.md) for the repository audit, priority findings, limitations, and phased remediation plan. The audit is a code review baseline, not a claim that all listed fixes have already been applied.
