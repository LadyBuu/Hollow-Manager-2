import test from 'node:test';

// Phase 0 regression contract.
//
// These tests are intentionally TODO until the timetable's domain rules are
// extracted from its browser IIFE into a testable module. Do not turn these
// into implementation-shaped assertions: each test should describe user-visible
// behaviour and remain valid if the internals are redesigned.

test.todo('calculates weekly targets and completion independently for each year and semester');
test.todo('includes full-year disciplines in both semester progress views without doubling degree ECTS');
test.todo('shows unassigned-year disciplines and credits in a clearly labelled overview group');
test.todo('does not report a semester as complete because sessions from the other semester were added');
test.todo('detects overlaps between sessions in the same year and same semester');
test.todo('detects a full-year session overlapping either semester in the same year');
test.todo('allows Semester 1 and Semester 2 sessions to share a time without treating them as simultaneous');
test.todo('applies one documented and consistent conflict rule to unassigned-year disciplines');
test.todo('renders every stored session or visibly reports an invalid collision instead of hiding entries');
test.todo('renders valid sessions before 07:00 and after 23:00 without clamping them to false positions');
test.todo('rejects or clearly handles sessions extending beyond the supported timetable range');
test.todo('calculates under-scheduled and over-scheduled hours per discipline and semester');
test.todo('refreshes dependent summaries after discipline autosave without moving focus or collapsing the editor');
test.todo('reports invalid editor input instead of leaving a stale saved status');
test.todo('handles local-storage write failures without claiming that changes were saved');
test.todo('preserves recoverable in-memory edits and offers an export path after a storage failure');
test.todo('starts with the discipline editor closed on a fresh page load');
test.todo('imports matching disciplines by stable identity where available, not name alone');
test.todo('previews or reports imported disciplines and sessions that are added, updated, skipped or removed');
test.todo('replaces only the selected timetable scope and preserves data outside that scope');
test.todo('imports a character schedule without silently assigning an academic year or semester');
test.todo('keeps exported degree data round-trippable across all years and semesters');
