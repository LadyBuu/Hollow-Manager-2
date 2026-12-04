# Discipline Timetable

A standalone, dependency-free degree planner and weekly timetable builder.

## Run

Open `index.html` in a browser. Data is saved automatically in that browser's local storage.

## Features

- Name and save a complete degree plan containing disciplines from multiple years.
- Create, edit and delete disciplines, with year, semester, common/optional type, ECTS credits, weekly hours and colour.
- Filter the discipline list by year, semester and class type. Disciplines without an assigned year appear in every year filter.
- View a degree-wide ECTS total and per-year ECTS, discipline count and scheduled-hours progress.
- Add sessions to any day of the week with a start time and duration.
- Edit or delete sessions by clicking them in the timetable.
- Prevent overlapping sessions.
- Track scheduled hours against each discipline's weekly target.
- Export the entire degree plan, including every year, as JSON.
- Import JSON by replacing the current plan or merging it with the current data.
- Import Hollow Blades character schedule text exports.

## Data format

Exports contain `degreeName`, `disciplines` and `slots`. A discipline has an `id`, `name`, `year`, `semester`, `classType`, `credits`, `weeklyHours` and `color`. A slot has an `id`, `disciplineId`, `day` (Monday = 1 through Sunday = 7), `start` (24-hour HH:MM) and `duration` (hours).

This app intentionally does not implement groups, members, instructors, grades or assignments.
