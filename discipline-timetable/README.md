# Discipline Timetable

A standalone, dependency-free degree planner and weekly timetable builder.

## Run

Open `index.html` in a browser. Data is saved automatically in that browser's local storage.

## Features

- Name and save a complete degree plan containing disciplines from multiple years.
- Create, edit and delete disciplines, with year, semester, common/optional type, ECTS credits, weekly hours and colour.
- Filter the discipline list by year, semester and class type. Disciplines without an assigned year appear in every year filter.
- View the degree-wide ECTS total, global semester totals, and per-year ECTS split into Semester 1, Semester 2 and full-year credits, alongside discipline count and scheduled-hours progress.
- Switch the timetable view by academic year and semester; the all-years view directs you to the per-year timetable selector when schedules would overlap.
- Add sessions to any day of the week with a start time and duration. Different academic years and non-overlapping semesters can use the same time slot.
- Edit or delete sessions by clicking them in the timetable.
- Prevent overlapping sessions.
- Track scheduled hours against each discipline's weekly target.
- Export the currently selected year/semester timetable on its own, or export the entire degree plan across all years.
- Import either export type by replacing the whole degree, replacing only the matching timetable scope, or merging into the current plan.
- Import Hollow Blades character schedule text exports.

## Data format

Exports contain `degreeName`, `disciplines` and `slots`, plus `exportScope`. Timetable exports also record `scopeYear` and `scopeSemester` so they can be imported independently. Degree exports contain every year. A discipline has an `id`, `name`, `year`, `semester`, `classType`, `credits`, `weeklyHours` and `color`. A slot has an `id`, `disciplineId`, `day` (Monday = 1 through Sunday = 7), `start` (24-hour HH:MM) and `duration` (hours).

This app intentionally does not implement groups, members, instructors, grades or assignments.
