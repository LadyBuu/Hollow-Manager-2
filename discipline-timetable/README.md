# Discipline Timetable

A standalone, dependency-free weekly timetable builder.

## Run

Open `index.html` in a browser. Data is saved automatically in that browser's local storage.

## Features

- Create, edit and delete disciplines.
- Set a weekly-hours target for each discipline.
- Add sessions to any day of the week with a start time and duration.
- Edit or delete sessions by clicking them in the timetable.
- Prevent overlapping sessions.
- Track scheduled hours against each discipline's weekly target.
- Export the complete timetable as JSON.
- Import JSON by replacing the current timetable or merging it with the current data.

## Data format

Exports contain `version`, `disciplines` and `slots`. A discipline has an `id`, `name`, `weeklyHours` and `color`. A slot has an `id`, `disciplineId`, `day` (Monday = 1 through Sunday = 7), `start` (24-hour HH:MM) and `duration` (hours).

This app intentionally does not implement classes, groups, members, instructors, grades or assignments.
