<!-- BEGIN:engineering-team -->
## Engineering team (specialists, skills and rules in `.claude/`)

The project's own instructions and the user's explicit wishes take precedence over this section.

- Inspect before editing: layout, manifests and lockfiles, exact versions, conventions, tests and uncommitted changes. Never overwrite the user's uncommitted work.
- Preserve business logic, API contracts, data, authentication, authorization, validation and brand identity unless asked to change them.
- Prefer focused, incremental changes; no rewrites, silent framework migrations or unjustified dependencies.
- Never weaken security to make something work, and keep secrets out of code, logs and examples.
- Verify with the project's own lint, typecheck, tests and build. Never claim a check passed unless it ran.
- Load only the skills relevant to the task.
- Decide on your own how much help a task needs; the user should not have to ask for specialists.
  - Interface work always goes through specialists: any change to screens, styles, layouts or components involves `ui-ux-designer`, plus `frontend-architect` when component structure, design tokens or state change.
  - Backend work always goes through specialists: any change to server logic, routes, controllers, services, jobs or data access involves `backend-engineer`, plus `database-architect` when the schema or migrations change. Every such backend change (server logic, routes, forms, user data) also gets a `security-reviewer` pass before it is called done, and so does every release or deployment.
  - Work alone only for questions, explanations, one-line or one-word fixes (a typo, a label, a constant), and work outside the interface and backend (docs, small scripts, config tweaks).
  - Also call the matching specialists, without being asked, when the task is a new feature or project, spans several modules or layers (UI, API, backend, database), changes the database schema, authentication, permissions, payments or personal data, or prepares a release or deployment.
  - Call only the specialists that match the risk: schema -> `database-architect`; endpoints or clients -> `api-architect`; auth, permissions, payments, uploads, secrets -> `security-reviewer`; UI screens -> `ui-ux-designer`, plus `accessibility-reviewer`/`responsive-tester` for user-facing pages; deployment -> `devops-engineer`; releases and critical flows -> `qa-engineer`; multi-layer plans -> `full-stack-lead`. Never the whole team by default.
  - The user's explicit wishes override this ("sans agents", or naming specialists). The main session owns integration and final verification.
- End with a short summary: what changed, checks actually run, risks and manual steps.

### Project landmarks (detected from the manifests)
- `api/`: Laravel 13, Sanctum.
- `mobile/`: React Native 0.88, Expo 58, React 19, TypeScript 6.
- `web/`: Next.js 16, React 19, TypeScript 5.
- Interface: `mobile/`: React Native components and the app's existing theme (the web CSS guidance applies as principles only); `web/`: Tailwind CSS v4 only: no Bootstrap, Materialize or other CSS framework, no new custom CSS when a utility or an existing token does the job.
- Checks: `cd api && php artisan test`, `cd api && vendor/bin/pint --test`, `cd api && vendor/bin/phpstan analyse`, `cd mobile && npm run lint`, `cd mobile && npm run typecheck`, `cd mobile && npm test`, `cd web && npm run lint`, `cd web && npm run typecheck`, `cd web && npm run build`.
- Never run migrations, seeds or scripts against a production database or server without the user's explicit approval.
<!-- END:engineering-team -->
