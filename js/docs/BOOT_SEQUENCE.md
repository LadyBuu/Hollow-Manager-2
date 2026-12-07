# Verified Main-App Boot Sequence

**Source of truth:** `index.html` and `service-worker.js` on `main`. This document records the current checked-in order; the regression test `tests/app-shell-integrity.test.js` verifies asset existence, order contracts and cache coverage against the live files.

## Loading model

The main app currently loads 206 local scripts and 18 local stylesheets through synchronous classic script tags, not ES modules or a bundler. Their order is part of the runtime contract. The bootstrap script is loaded after the domain registrations and before `js/app.js`. `Bootstrap` checks its critical globals before it signals readiness. Do not reorder or mark these scripts `async`/`defer` without revisiting the dependency contract.

## Stylesheets

- `css/shared.css`
- `css/dashboard.css`
- `css/characters.css`
- `css/teams.css`
- `css/social.css`
- `css/missions.css`
- `css/departments.css`
- `css/academy.css`
- `css/academy/modals.css`
- `css/academy/ranking.css`
- `css/academy/exams.css`
- `css/academy/discipline.css`
- `css/academy/location.css`
- `css/academy/weekly-teams.css`
- `css/academy/character-detail.css`
- `css/academy/class-detail.css`
- `css/academy/shared-groups.css`
- `css/calendar.css`

## External scripts in exact HTML order

1. `word-hoard/word-hoard.js`
2. `js/utils/object-utils.js`
3. `js/utils/id-utils.js`
4. `js/utils/validation-utils.js`
5. `js/utils/format-utils.js`
6. `js/utils/dom-utils.js`
7. `js/utils/form-utils.js`
8. `js/utils/timing-utils.js`
9. `js/utils/modal.js`
10. `js/utils/notification.js`
11. `js/utils/theme-manager.js`
12. `js/modules/shared/constants.js`
13. `js/modules/shared/calendar-constants.js`
14. `js/modules/shared/calendar-config.js`
15. `js/modules/characters/character-constants.js`
16. `js/modules/shared/academy-constants.js`
17. `js/modules/shared/magic-constants.js`
18. `js/modules/shared/social-constants.js`
19. `js/modules/teams/team-constants.js`
20. `js/modules/tournaments/tournament-schema.js`
21. `js/modules/shared/tournament-constants.js`
22. `js/modules/missions/mission-constants.js`
23. `js/modules/missions/mission-id.js`
24. `js/utils/calendar-validation.js`
25. `js/utils/range-utils.js`
26. `js/modules/tournaments/tournament-rules.js`
27. `js/modules/characters/character-queries.js`
28. `js/modules/teams/team-queries.js`
29. `js/modules/shared/queries/tournament-queries.js`
30. `js/modules/missions/mission-queries.js`
31. `js/modules/shared/queries/social-queries.js`
32. `js/modules/shared/queries/discipline-queries.js`
33. `js/modules/shared/queries/location-queries.js`
34. `js/modules/tournaments/elimination-queries.js`
35. `js/core/activity-log.js`
36. `js/core/mutation-pipeline.js`
37. `js/import-export/export-utils.js`
38. `js/import-export/import-result.js`
39. `js/import-export/csv-parser.js`
40. `js/import-export/export-schema.js`
41. `js/import-export/export-envelope.js`
42. `js/import-export/format-migrations.js`
43. `js/import-export/cross-domain-validator.js`
44. `js/import-export/import-pipeline.js`
45. `js/import-export/json-io.js`
46. `js/import-export/calendar-import.js`
47. `js/import-export/character-export.js`
48. `js/modules/missions/mission-csv.js`
49. `js/import-export/character-export-picker.js`
50. `js/core/database.js`
51. `js/core/loader.js`
52. `js/core/state.js`
53. `js/core/tab-manager.js`
54. `js/modules/teams/member-manager.js`
55. `js/modules/calendar/calendar-renderer.js`
56. `js/modules/academy/academy-grade-schemes.js`
57. `js/modules/academy/academy-classes.js`
58. `js/modules/academy/academy-grades.js`
59. `js/modules/academy/academy-disciplines.js`
60. `js/modules/academy/academy-locations.js`
61. `js/modules/academy/academy-cascade.js`
62. `js/modules/academy/academy-eliminations.js`
63. `js/modules/academy/academy-settings.js`
64. `js/modules/academy/academy-enrolments.js`
65. `js/modules/academy/academy-social-score.js`
66. `js/modules/academy/academy-performance.js`
67. `js/modules/academy/academy-ranking.js`
68. `js/modules/academy/academy-class-disciplines-queries.js`
69. `js/modules/academy/academy-class-disciplines.js`
70. `js/modules/academy/academy-discipline-sessions-panel.js`
71. `js/modules/academy/academy-teaching-groups.js`
72. `js/modules/academy/academy-teaching-sessions.js`
73. `js/modules/academy/academy-instructor-commitments.js`
74. `js/modules/academy/academy-teaching-projector.js`
75. `js/modules/academy/academy-teaching-collisions.js`
76. `js/modules/academy/academy-teaching-validation.js`
77. `js/modules/academy/academy-schedule.js`
78. `js/modules/academy/academy-calendar-aggregator.js`
79. `js/modules/academy/academy-weekly-teams.js`
80. `js/modules/academy/academy-aggregator.js`
81. `js/modules/academy/academy-ui.js`
82. `js/modules/academy/member-adapter-academy.js`
83. `js/modules/academy/academy-balance-suggestions.js`
84. `js/modules/social/social-core.js`
85. `js/modules/social/social-aggregator.js`
86. `js/modules/social/social-matcher.js`
87. `js/modules/social/social-child-factory.js`
88. `js/modules/social/social-views.js`
89. `js/modules/social/social-graph.js`
90. `js/modules/social/social-events.js`
91. `js/modules/social/index.js`
92. `js/modules/characters/character-generator.js`
93. `js/modules/characters/character-stats.js`
94. `js/modules/characters/character-moves.js`
95. `js/modules/characters/character-crud.js`
96. `js/modules/characters/character-strip.js`
97. `js/modules/characters/filler-manager-modal.js`
98. `js/modules/characters/character-aggregator.js`
99. `js/modules/characters/character-list.js`
100. `js/modules/characters/character-form.js`
101. `js/modules/characters/character-detail.js`
102. `js/modules/characters/character-class-view.js`
103. `js/modules/characters/character-stats-view.js`
104. `js/modules/characters/character-views.js`
105. `js/modules/characters/character-bulk-create.js`
106. `js/import-export/character-json-io.js`
107. `js/modules/characters/career-status-wizard.js`
108. `js/modules/characters/character-events.js`
109. `js/modules/characters/index.js`
110. `js/modules/research/research-queries.js`
111. `js/modules/research/research-view.js`
112. `js/modules/research/research-events.js`
113. `js/modules/research/index.js`
114. `js/modules/tournaments/tournament-elimination-cascade.js`
115. `js/modules/tournaments/tournament-cascade.js`
116. `js/modules/tournaments/tournament-matches.js`
117. `js/modules/tournaments/tournament-core.js`
118. `js/modules/academy/academy-character-detail-aggregator.js`
119. `js/modules/academy/academy-class-detail.js`
120. `js/modules/academy/academy-class-populate.js`
121. `js/modules/academy/academy-grades-editor.js`
122. `js/modules/academy/academy-character-detail.js`
123. `js/modules/academy/academy-discipline-view.js`
124. `js/modules/academy/academy-discipline-schedule-summary.js`
125. `js/modules/academy/academy-location-view.js`
126. `js/modules/academy/academy-ranking-view.js`
127. `js/modules/academy/academy-weekly-teams-view.js`
128. `js/modules/academy/academy-shared-groups-view.js`
129. `js/modules/academy/academy-tournament-view.js`
130. `js/modules/academy/academy-tournament-events.js`
131. `js/modules/academy/academy-tournament-aggregator.js`
132. `js/modules/academy/academy-crud-modals.js`
133. `js/modules/academy/academy-class-disciplines-picker.js`
134. `js/modules/academy/academy-enrollment-modal.js`
135. `js/modules/academy/academy-schedule-assign-modal.js`
136. `js/modules/academy/academy-schedule-instructor-modal.js`
137. `js/modules/academy/academy-session-form-modal.js`
138. `js/modules/academy/academy-session-actions-modal.js`
139. `js/modules/academy/academy-group-management-modal.js`
140. `js/modules/academy/academy-rebalance-modal.js`
141. `js/modules/academy/academy-view.js`
142. `js/modules/teams/team-aggregator.js`
143. `js/modules/teams/team-ui.js`
144. `js/modules/teams/team-render.js`
145. `js/modules/teams/team-core.js`
146. `js/modules/teams/team-naming.js`
147. `js/modules/teams/team-kill-modal.js`
148. `js/modules/teams/team-matchmaking.js`
149. `js/modules/teams/team-matchmaking-view.js`
150. `js/modules/teams/timeline-queries.js`
151. `js/modules/teams/timeline-view.js`
152. `js/modules/teams/team-rankings-view.js`
153. `js/modules/teams/member-adapter-teams.js`
154. `js/modules/teams/team-verifier.js`
155. `js/modules/teams/team-verifier-view.js`
156. `js/import-export/team-export.js`
157. `js/import-export/candidate-export.js`
158. `js/import-export/team-export-picker.js`
159. `js/modules/teams/team-events.js`
160. `js/modules/teams/index.js`
161. `js/modules/departments/department-constants.js`
162. `js/modules/departments/department-schema.js`
163. `js/modules/departments/department-queries.js`
164. `js/modules/departments/department-core.js`
165. `js/modules/departments/department-aggregator.js`
166. `js/modules/departments/department-render.js`
167. `js/modules/departments/department-events.js`
168. `js/modules/departments/index.js`
169. `js/modules/academy/academy-instructor-repair-view.js`
170. `js/modules/academy/controllers/controller-contract.js`
171. `js/modules/academy/controllers/academy-controllers.js`
172. `js/modules/academy/controllers/academy-people-controller.js`
173. `js/modules/academy/controllers/academy-exam-controller.js`
174. `js/modules/academy/controllers/academy-weekly-teams-controller.js`
175. `js/modules/academy/controllers/academy-ranking-controller.js`
176. `js/modules/academy/controllers/academy-discipline-controller.js`
177. `js/modules/academy/controllers/academy-location-controller.js`
178. `js/modules/academy/controllers/academy-repair-controller.js`
179. `js/modules/academy/controllers/academy-shared-groups-controller.js`
180. `js/modules/academy/academy-weekly-teams-operations.js`
181. `js/modules/academy/index.js`
182. `js/modules/missions/mission-schema.js`
183. `js/modules/missions/mission-rules.js`
184. `js/modules/missions/mission-cascade.js`
185. `js/modules/missions/mission-core.js`
186. `js/modules/missions/mission-views.js`
187. `js/modules/missions/mission-export.js`
188. `js/modules/missions/mission-import.js`
189. `js/modules/missions/mission-render.js`
190. `js/modules/missions/mission-aggregator.js`
191. `js/modules/missions/mission-rookie-picker.js`
192. `js/modules/missions/mission-ui.js`
193. `js/modules/missions/index.js`
194. `js/import-export/class-roster-export.js`
195. `js/import-export/schedule-export.js`
196. `js/import-export/graduates-export-picker.js`
197. `js/import-export/ui.js`
198. `js/import-export/index.js`
199. `js/modules/application/application-settings-core.js`
200. `js/modules/application/application-settings-queries.js`
201. `js/modules/dashboard/dashboard-aggregator.js`
202. `js/modules/dashboard/dashboard-render.js`
203. `js/modules/dashboard/dashboard-ui.js`
204. `js/modules/dashboard/index.js`
205. `js/core/bootstrap.js`
206. `js/app.js`

## Critical ordering contracts

- `object-utils.js` and `id-utils.js` load before dependent services.
- `activity-log.js` loads before `mutation-pipeline.js`.
- `database.js` loads before `loader.js` and bootstrap.
- `loader.js` and `tab-manager.js` load before `bootstrap.js`.
- `bootstrap.js` loads immediately before the application shell `js/app.js`.
- All required modules declared in `Bootstrap.REQUIRED_MODULES` must be available before bootstrap runs.

## PWA cache contract

The service worker pre-caches every local script and stylesheet referenced by `index.html`. The shell cache version is `hollow-manager-shell-v12`. It also pre-caches the standalone Word Hoard and Discipline Timetable entry points and their runtime assets. Increment the cache version whenever shell assets or cache semantics change so installed clients replace the previous shell. The service worker uses network-first for same-origin assets and cache fallback when offline; navigation falls back to the cached root `index.html`.

## Verification boundaries

The Node integrity tests verify paths, ordering and declared cache entries against the repository tree. They do not emulate browser script execution, IndexedDB, install/activate lifecycle, GitHub Pages routing or an actual offline browser session. Those require browser/deployment checks.
