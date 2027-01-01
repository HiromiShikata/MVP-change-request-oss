# Change request MVP

A prototype for managing change requests. Customers submit change requests; the app organizes them with AI, using the tenant's specifications and past change records as material. Engineers review each item and confirm it.

## Stack

| Area           | Choice                                                                 |
| -------------- | ---------------------------------------------------------------------- |
| Language       | TypeScript                                                             |
| UI             | React, Vite, Tailwind CSS, shadcn/ui (`src/components/ui`)             |
| Runtime        | Cloudflare Workers (`src/worker`) and static assets                    |
| Data           | D1 (`DB` binding); original files in R2 (`FILES` binding)              |
| Lint and format | Biome                                                                 |
| Tests          | Vitest (unit tests sit next to the code as `src/**/*.test.ts(x)`)      |

## Run locally

Node.js 22.18 or later is required.

```sh
npm ci
npm run db:migrate:local
SEED_PASSWORD='<at least 8 characters>' SUPERADMIN_EMAIL='<SuperAdmin email address>' npm run seed:local
printf 'OPERATOR_EMAIL=operator@example.com\nAPP_ORIGIN=http://localhost:8787\nCLOUDFLARE_API_TOKEN=...\n' > .dev.vars
npm run start:local
```

- `seed:local` writes only to the local D1 database. It registers a sample tenant, sample users, and a SuperAdmin. Running it more than once does not create duplicates.
- `start:local` runs with `ENVIRONMENT=local`. It does not send invitation or password-reset mail; it prints the URL to the terminal log as `[mail] to=... url=...`.
- `start:local` uses the local Wrangler Queue `mvp-change-request-drafts`. Drafts are created with Cloudflare Workers AI by default (`AI` binding; the model can be changed with `WORKERS_AI_DRAFTING_MODEL`). Because the `AI` binding in `wrangler.local.jsonc` runs remotely on Cloudflare, `.dev.vars` needs a `CLOUDFLARE_API_TOKEN` that can use Workers AI. Setting both `DRAFTING_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` makes drafts use Anthropic's Claude instead. `OPERATOR_EMAIL` receives failure notifications: draft failures and unhandled errors. Notifications for the same place and error type are sent at most once per 24 hours. R2 `FILES` is emulated locally.
- With Workers AI drafting, every submitted item is checked before it is saved. A method check, which asks for each requirement or affected-scope item whether it names a way to make the change that the request does not name, drops that item unless a cited section states the same way word for word. A conflict check, given one request sentence (a quoted test name or behaviour when the request has one), drops an item whose expected state contradicts that sentence. A citation is kept only when its quote appears in the cited section. One draft makes at most 11 model calls; a draft that exceeds the limit fails.
- `src/test/trialWorkersAiDrafting.ts` is the repeatable live trial. It drafts the given request files N times with the drafting code the product runs and prints each run as JSON (items, citations, dropped items with reasons, calls, and Neurons). It calls Workers AI and uses Neurons. Run it from the repository root:
  - Command: `npx tsx --tsconfig tsconfig.worker.json src/test/trialWorkersAiDrafting.ts --runs 2 --document <reference document path>[:<kind>] <request file> [<request file> ...]`.
  - A request file is JSON: `{"title": string, "body": string, "systemLabel"?: string}`. A reference document is registered with the product's `documentCreate` path, so its sections are found by the same section search the product uses. Kind is `specification` (default), `change_record` or `public_notice`.
  - Environment: `CLOUDFLARE_ACCOUNT_ID` (required, the account that runs the model); `CLOUDFLARE_API_TOKEN_FILE` (required, a file that holds only the API token, which is never printed); `NEURON_LIMIT` (default 9000, the run stops before any model call once this many Neurons are used); `NEURONS_ALREADY_USED` (default 0, counted against `NEURON_LIMIT`); `WORKERS_AI_DRAFTING_MODEL` (default: the product's drafting model).
  - Output: one JSON record per run on stdout, with the saved items and their citations, the dropped items with the reason, the model calls, the Neurons, and any model error.
- The failure-notification URL for the draft Queue is built from `APP_ORIGIN`. It is used only for Queue mail.
- Wrangler connects the producer and consumer of `mvp-change-request-drafts` locally. After a change request is created, the Queue runs `changeRequestDraftRun`.
- Sending mail outside local development requires `AWS_SES_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `MAIL_FROM`. If they are not set, operations that send mail fail.

## Tests

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run build-storybook
```

## Screens

| URL                                                                 | Content                                    | Who can use it                          |
| ------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------- |
| `/login`, `/password-reset`, `/password-reset/{token}`              | Sign-in and password reset                 | Everyone                                |
| `/invitations/{token}`, `/privacy`                                  | Accept an invitation; privacy notice       | Everyone                                |
| `/profile`, `/notifications`                                        | Profile and notifications                  | Signed-in users                         |
| `/users`, `/users/invite`, `/users/{id}`                            | User management and account issuance       | Owner; users and role management        |
| `/roles`, `/organizations`, `/organizations/import`                 | Roles, organizations, file import          | Owner; users and role management        |
| `/settings`                                                         | Tenant settings                            | Owner; tenant settings management       |
| `/admin/tenants`, `/admin/tenants/new`                              | Tenant list and creation                   | SuperAdmin                              |
| `/change-requests`, `/change-requests/new`, `/change-requests/{id}` | Receive, organize, and confirm requests    | Users with the matching permission      |
| `/documents`, `/documents/new`, `/documents/{id}`                   | Register documents and cited passages      | Users who manage documents              |
| `/customers`, `/customers/new`, `/customers/{id}`                   | Customers and introduced systems           | Users who manage customers              |

This repository has no Storybook hosting, and no pull request deploys a preview. For a pull request that changes the UI, include in the pull request body the story IDs listed in `storybook-static/index.json` (built by `npm run build-storybook`), plus a Before / Figma Design / After screenshot table. If a public Storybook exists, use its URL instead.

## Deployment

- Cloudflare production resources (D1 database, R2 bucket) are not created yet. `database_id` in `wrangler.jsonc` remains `NOT_PROVISIONED`, so deployment is not possible yet.
- The deploy workflow is `.github/workflows/cloudflare-deploy.yml`. It runs only through `workflow_dispatch` (manual run); merging to main does not deploy. It requires the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, which are supplied through the GitHub Actions secret store and are never written to the repository. The deploy job also runs only when the repository variable `PRODUCTION_DEPLOY_ENABLED` is `true`; it is unset in a fresh copy of this repository, so the workflow cannot deploy until it is set.
- The color tokens are defined in `src/web/designTokens.css`, and `src/web/index.css` maps them to role-based variables. Screens use only the variables from these two files.
- Local runs also do not use production resources or secrets.

## Next steps

- Create the real D1, R2, and Queue resources and configure deployment.
- Verify the flow from document import to confirmed output in a review environment with an Anthropic API key set.
- Verify screen and API permission boundaries for roles with different customer scopes.
