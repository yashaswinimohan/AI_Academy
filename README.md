# AI Academy

## Course AI assistant

A floating chat button on course detail and lesson pages opens course summaries
and questions with linked source references. The backend indexes all chapters'
Editor.js teaching text and professor notes, plus readable public webpages from
course/chapter resources and inline links. Quizzes, coding tests, submissions,
PDFs, images, videos, and other files are excluded.

Retrieval uses BM25 text ranking without a paid embedding service. Questions send
relevant excerpts to Gemini; summaries sample every indexed source. Public pages
are fetched with validated, pinned public DNS, redirect checks, time and size
limits, and HTML boilerplate removal. Up to 12 linked pages are cached for six
hours; course text edits invalidate the cache immediately. The chat explains
unavailable/shortened materials. JavaScript-only and login-protected pages may
not have usable text. Answers are generated and should be checked against sources.

Set `GEMINI_API_KEY` in `backend/.env.development` and restart the backend.
`GEMINI_MODEL` defaults to `gemini-3.5-flash-lite` and can be changed server-side.
The key never belongs in a frontend environment variable. Use the local startup
steps below. Chat history stays in memory for the course session, not Firestore.
Only the instructor/admin or an enrolled learner of a published course can use
the assistant. Requests are limited to 10 per minute and 100 per rolling day
per user. Missing credentials/provider failures produce a visible error.

For deployment, set `firebase functions:secrets:set GEMINI_API_KEY`; the backend
function binds this secret. Deny direct client reads/writes to
`courseAssistantIndexes/{courseId}` and `courseAssistantUsage/{userId}` in the
deployed Firestore rules. The backend alone manages these records. Verify the
production rules (not included in this checkout), particularly broad recursive
allow rules, before deploying. Deploy backend and frontend together.

Provider reference: [Gemini API pricing](https://aistudio.google.com/docs/pricing).

The existing production targets are the `backend` function in `us-central1` and
App Hosting backend `aivra-frontend` in project `project-aivra`. `firebase.json`
supports deploying this checkout directly without pushing a Git branch:
`firebase deploy --only functions:backend --project project-aivra`, followed by
`firebase deploy --only apphosting:aivra-frontend --project project-aivra`.
The frontend archive excludes backend files, local environment files, generated
reports, and temporary files. Check both rollout completion and a signed-in
course chat after deployment.

## Coding assessments

In the course curriculum editor, open a chapter and select **Coding Assessment**.
Enable the assessment, enter the Python starter code and problem statement, and
define standard-input/expected-output tests. At least one test must be an example
visible to students; the others can be private. The default example asks students
to implement a completion-percentage function, including a zero-total edge case.

Students use **Run examples** for practice and **Submit assessment** for grading.
Every test must pass: Pass earns the configured points and Fail earns zero.
Failed attempts can be retried; an accepted submission is preserved. Only a
server-verified pass unlocks coding chapter completion and course certificates.
Grades appear in the existing course gradebook as coding assignments.

The backend sends Python to OneCompiler's hosted execution API. It does not run
student code in the Express process or trust grades calculated in the browser.
Each user can execute 5 times per minute and 50 times per rolling 24 hours; each
request runs up to 10 tests. Provider failures leave the previous grade unchanged.

### Local setup

- Add `ONECOMPILER_API_KEY` to the existing `backend/.env.development` file. Keep
  this key on the backend; do not use a `NEXT_PUBLIC_` variable.
- Start the backend with `npm run dev` from `backend` (port 5000).
- Set `NEXT_PUBLIC_API_URL=http://127.0.0.1:5000` in the frontend process and run
  `npm run dev -- --webpack --port 3001` from `frontend`.
- Sign in as the course instructor and edit the chapter. When the key is absent,
  the learner panel explains that execution is not configured and disables Run
  and Submit. No mocked grading is enabled in the application.
- Run `npm test` from `backend` for grading, access-control, and runner tests.

### Deployment requirements

Before deploying the backend, create the Firebase secret with
`firebase functions:secrets:set ONECOMPILER_API_KEY`. The function binds this
secret in `backend/index.js`. Deploy the backend and frontend together because
course editing now retrieves full tests from an instructor-only API endpoint.

The Firestore subcollection `courses/{courseId}/codingAssessments/{chapterId}`
and all its descendants contain private tests and authoritative submissions.
`codingExecutionQuotas/{userId}` contains server-managed quotas. **Direct client
reads and writes must be denied for both paths by the project's deployed
Firestore rules.** Firebase Admin accesses them through the backend. This checkout
does not contain the deployed Firestore rules; verify the production rules before
using private tests. A broad recursive client-access rule must be removed or
restricted; adding a narrower deny does not override a broader allow.

Public course documents contain only starter code and example tests. Editing
retrieves full definitions after checking course ownership/admin access. Changes
to the problem, starter code, points, or tests invalidate previous coding passes.

Provider references: [OneCompiler execution API](https://onecompiler.com/apis/code-execution)
and [Firebase secret configuration](https://firebase.google.com/docs/functions/config-env).

The AI Academy project was an initiative at San José State University to develop an AI-powered learning platform that enables students to access AI courses, complete assessments, track learning progress, and eventually earn certifications. The goal was to create a scalable platform that could support AI education across different departments while providing an engaging learning experience for students.

As the Technical Program Manager, I was responsible for coordinating the entire program from planning through MVP delivery. I worked closely with faculty, engineering, design, and student teams to define the product roadmap, gather requirements, prioritize the backlog, and manage project execution. I facilitated Agile ceremonies including sprint planning, daily stand-ups, sprint reviews, and retrospectives while tracking milestones, risks, dependencies, and overall project progress.

One of the biggest challenges was balancing the different priorities of stakeholders. Faculty wanted rich learning features, engineers focused on technical feasibility, and leadership wanted an MVP delivered within the semester. To address this, I translated business goals into user stories and technical requirements, prioritized features based on business value and engineering effort, and maintained clear communication through regular status updates and sprint reviews.

The MVP included features such as a course catalog, course detail pages, learner onboarding, quizzes, progress tracking, feedback collection, and analytics. I also established project governance by maintaining project plans, RAID logs, sprint documentation, and delivery dashboards. We successfully prepared the platform for the pilot launch of the AI Fundamentals course, with a target of achieving 70%+ student engagement. The project strengthened my skills in technical program management, stakeholder communication, roadmap planning, Agile delivery, and cross-functional leadership.
