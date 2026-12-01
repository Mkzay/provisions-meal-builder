# Provisions: Codebase Audit (P0.1)

Audited 2026-11-17 at commit `7e8c129` (branch `master`). No source files were changed.
Everything below was read from the code or produced by running the checks locally. Production, the Neon database and Vercel settings were not inspected.

## 1. Summary

The app builds and all 197 tests pass, but it does not yet match several things `PROJECT.md` treats as already true. The ten findings that matter most, in order:

| # | Severity | Finding | Where |
|---|---|---|---|
| F1 | Critical | **Owner leak.** `GET /api/notion/log?owner=<name>` returns any owner's rated meals to any signed-in user. The client sends this parameter on every load | `src/app/api/notion/log/route.ts:72` |
| F2 | Critical | **Hard-coded fallback auth secret** committed to the repo. If `AUTH_SECRET` is ever unset in an environment, anyone with the repo can forge a session for any owner | `src/auth.config.ts:3-6` |
| F3 | High | **Private data goes to the AI provider.** The note prompt includes the owner's name and their goal ("Lose weight", "Gain weight") | `src/lib/openrouter.ts:93-102`, `src/app/api/companion/route.ts:36` |
| F4 | High | **The model changes the meal.** `/api/curate` returns `validSides` and the UI removes any selected side the model left out. It also replaces the dish title | `src/components/PairingCustomizer.tsx:78-83`, `src/lib/meal-sanitizer.ts` |
| F5 | High | **Staples drawer writes only to `localStorage`**, never to the database (invariant 10, trap W5) | `src/lib/useMealBuilder.ts:255-269` |
| F6 | High | **Identity is the display name.** All data is keyed on `owner_name` text, compared case-insensitively. Two accounts with the same owner name share everything; there is no user id on any table | `src/lib/db-schema.ts`, all `db-*.ts` |
| F7 | Medium | **Suggestions are not deterministic.** "Suggest for me" picks randomly within the top score band | `src/lib/nutrient-curation.ts:335` |
| F8 | Medium | **Blueprint count is 25, not 15.** Which 15 are the verified ones is not recorded anywhere in the repo | `dish-blueprints-core.ts` (13), `dish-blueprints-extended.ts` (12) |
| F9 | Medium | **Companion note reads the profile from Notion**, while the profile is saved to Neon. With Notion keys present it reads stale data; without them the goal is silently absent | `src/app/api/companion/route.ts:3,29` |
| F10 | Medium | **Typecheck fails (20 errors) and lint is not configured**, so two of the four Section 10.1 checks cannot pass today | Section 6 below |

`PROJECT.md` and `PROGRESS.md` are not in the repo root. The file says they live there.

## 2. Assumptions from PROJECT.md Section 2

| Assumption | Actual |
|---|---|
| Next.js + TypeScript + Tailwind on Vercel | Yes. Next 15.5.25 (App Router), React 19.3, TypeScript 5.9, Tailwind 3.4 |
| Neon Postgres for everything, Notion retired | Neon for all stored data. **Notion is not fully retired:** `/api/companion` still calls `fetchMealProfile` from `notion-profile.ts`, and `/api/health` reports only Notion configuration. See Section 8 |
| Auth.js, manual accounts, no sign-up route | Auth.js `next-auth@5.0.0-beta.32`, credentials provider, JWT sessions, bcrypt. Accounts via `scripts/create-user.mjs`. **A `/signup` page exists**: it is a mock form that opens a `mailto:` to the developer; it creates nothing |
| OpenRouter with a Gemini Flash model, id in an env var | `OPENROUTER_MODEL` is read, but both AI modules fall back to a hard-coded `google/gemini-2.0-flash-exp:free` |
| How the app talks to the database | Raw SQL through `@neondatabase/serverless` tagged templates. No ORM, no migrations: `CREATE TABLE IF NOT EXISTS` runs on the first request of each server instance |
| Production domain | Not in the repo. Code references `provisions-meal-builder.vercel.app` (`layout.tsx`) and `provisions.kitchen` (OpenRouter referer header) |

## 3. Routes

| Route | Type | Auth | State |
|---|---|---|---|
| `/` | Static landing page with an interactive demo | Public; signed-in users redirect to `/app` | Done |
| `/login` | Credentials form | Public | Done |
| `/signup` | Mock form, `mailto:` only | Public | Works as designed, but contradicts "no sign-up route" and has a password field that goes nowhere |
| `/app` | The whole product: one client page (254 kB first load) | Middleware | Done |
| `/api/auth/[...nextauth]` | Auth.js handlers | Public | Done |
| `/api/notion/catalogue` | GET catalogue, POST seed starter pantry | Session owner | Done |
| `/api/notion/supplies` | POST, PATCH, DELETE ingredient or ready meal | Session owner | Done. Input is cast, not validated |
| `/api/notion/log` | POST log, PATCH rating, GET ratings | Session, **but GET honours `?owner=`** | **Broken (F1)** |
| `/api/notion/leftovers` | POST leftover decision | Session owner | Done |
| `/api/notion/profile` | GET, POST Meal Profile | Session owner | Done. Save reports success even when the database write fails (`db-profile.ts:113`) |
| `/api/notion/progress-log` | GET, POST, DELETE weight entries | Session owner | Done |
| `/api/notion/recipes` | GET, POST, PATCH, DELETE Saved Recipes | Session owner | Done. Name lookups are not owner-filtered (Section 5) |
| `/api/companion` | GET AI note | Session | Partial (F3, F9, Section 7) |
| `/api/curate` | POST AI "sanitizer" | Session | Violates the engine rule (F4) |
| `/api/health` | GET | Middleware (401 when signed out) | Stale: reports Notion configuration only |

All data routes are still named `/api/notion/*` although they talk to Neon. There are no server actions. Middleware (`src/middleware.ts`) returns 401 for unauthenticated `/api/*` and redirects pages to `/login`.

## 4. Features and their real state

| Feature | State | Notes |
|---|---|---|
| Ingredient catalogue, availability | Done | Single and bulk add, edit, delete, toggle. Optimistic with a `localStorage` cache |
| Meal builder (suggest, craving mode, swap) | Done | Flow: meal type, ready meal, mode select, manual pick, pairing, confirm. Swap in `PairingCustomizer` |
| Ready Meals and leftovers | Done | `resolveLeftoverAction` in `flow-logic.ts`, tested |
| Meal Log | Done | Ingredients are stored as free text (`main_ingredient`, `protein`, `supplementary` as a comma-joined string), not relations. This is the mistake Section 6.3 says was fixed. There is no screen that reads the log back apart from ratings |
| Meal Profile | Done | Stored in Neon, cached in `localStorage` (includes goal, height, weight). The profile table has its own `weight` column in addition to the Progress Log |
| Progress Log | Done | Neon `weight_logs` |
| Dish blueprints | Done | 25 live (F8) |
| Compatibility rules | Category-based rules are live | `ingredient-categories.ts` (`isSideCompatibleWithBase`) is used by both `pairings.ts` and `nutrient-curation.ts`. No per-dish compatibility lists remain. D1 looks finished; it has no golden snapshot |
| Feedback scoring | Live, not flagged | `calculateFeedbackScore`: liked +1.5 to +2.0, disliked -2.0 to -3.0, zero with no history. Never excludes. Ratings are fetched per owner (but see F1) |
| Saved Recipes | Live, not flagged | Full create, edit, delete, cook. A matching saved recipe adds +8.0 to the suggestion score. Has a `source_url` column although URL import was decided against |
| Upgrade Ideas | Done | `MissingUpgradesCard.tsx` |
| AI note | Partial | Section 7 |
| AI dish "sanitizer" | Live | Not in `PROJECT.md` at all (F4) |
| Staples drawer | Broken persistence | F5 |
| Starter pantry seed | Done | Opt-in, writes to Neon |
| Reminders / notifications | Live | `NotificationModal`, `notifications.ts`, `useNotificationRunner`. Settings in `localStorage`. `PROJECT.md` Section 4.4 lists notifications and reminders as "No" |
| Offline outbox and service worker | Live | Queues log, leftovers and supplies writes in `localStorage` and replays on reconnect. Ratings, edits and deletes fail silently when offline |
| Walkthrough, dark mode, food ideas modal, confetti | Live | Not mentioned in `PROJECT.md` |
| Demo kitchen, About page, Sentry, feature flags file | Do not exist | The landing page has a client-only interactive demo, which is not the read-only demo account described in D5 |

Scoring numbers as found (recorded, not changed): nutrient priority match 10 each, recommended protein +4, recommended side +3, saved recipe +8.0, feedback -3.0 to +2.0, random pick among candidates within 0.5 of the top score.

## 5. Where data lives, and owner isolation

**Neon tables** (`src/lib/db-schema.ts`): `users`, `pantry_ingredients`, `ready_meals`, `meal_profiles`, `weight_logs`, `saved_recipes`, `meal_logs`, `user_pantry_settings`. Every data table has an `owner TEXT` column; none has a foreign key to `users`.

**Browser `localStorage`:** catalogue cache per owner, offline outbox, Meal Profile cache (goal, height, weight), AI note cache, reminder settings, two-meal schedule choice (`meal_builder_two_meal_schedule`, a real preference that is not in the database), walkthrough-seen flag, theme. None of it is cleared on sign-out, so a shared device keeps the previous person's profile cache.

**Isolation review, query by query:**

| Check | Result |
|---|---|
| Owner comes from the session on every route | Yes, except `GET /api/notion/log` (F1) |
| Every query filters by owner | Yes for reads, updates and deletes on owned tables |
| `db-recipes.ts` ingredient name lookups | **Not owner-filtered** (lines 112, 119, 127, 225, 231, 240). A guessed ingredient id returns another owner's ingredient name into your own recipe. Ids contain the owner name and a timestamp, so the risk is low, but it is a gap |
| `updateDbMealRating` | Has a branch that updates by id with no owner when `owner` is not passed. The route always passes it; the branch should not exist |
| Default owner | Many server paths fall back to the literal `"Esther"` when owner is missing (46 occurrences in `src`). `getCurrentOwner()` in `profile-storage.ts` always returns `"Esther"`, and `getDefaultGoalForOwner` hard-codes a goal for that name. A real person's name and goal are in source |
| Client sends `?owner=` | On catalogue, log, profile and progress-log fetches. Ignored by the server everywhere except the log route |
| `createUser` | Upserts on username conflict, so re-running the script for an existing username silently replaces the password and owner name |

No isolation test exists. `owner-authorization.test.ts` covers only the two helper functions.

## 6. Baseline checks (Section 10.1)

| Check | Result |
|---|---|
| `npm run typecheck` | **Script does not exist.** `npx tsc --noEmit` reports **20 errors**, all in `src/tests/dish-blueprints.test.ts` (fixtures missing `mealTypes` and `owner`) |
| `npm run lint` | **Cannot run.** No ESLint config or dependency; `next lint` opens an interactive setup prompt and is deprecated in this Next version |
| `npm run test` | Pass. 19 files, 197 tests, 4.5s |
| `npm run build` | Pass. `/app` is 254 kB first load, landing 173 kB, middleware 87.5 kB |

Code hygiene against Section 8.4: 39 uses of `any` outside tests; no `@ts-ignore` or `eslint-disable`; `src/lib/notion-ratings.ts` starts with a byte-order mark.

**Not done in this audit:** Lighthouse scores for the three main screens and the screen recording of the meal flow. Both need a running signed-in session against real or demo data, and no demo account exists yet.

**Existing tests** (`src/tests/`): auth, components (import-only smoke checks), culinary-classifier, curate-validation, dish-blueprints, flow-logic, food-ideas, meals-per-day-logic, neon-db (runs with no database URL, so it exercises only the no-connection branches), notifications, notion-parser, nutrient-curation, offline-replay, openrouter, owner-authorization, pairings, profile-storage, saved-recipes, update-notification. There is no golden snapshot, no isolation test, no Playwright.

## 7. AI note against Section 6.4

| Rule | Actual |
|---|---|
| Explains, never decides | Note: yes. `/api/curate`: no (F4) |
| Never blocks the meal | Yes, fetched client-side after render |
| 4 second timeout | 6 seconds for the note, 2.5 for curate |
| Fallback built from nutrient tags | Yes (`getDefaultFallbackNote`), tested |
| Sent: dish, ingredients, tags, meal type only | **Owner name and goal are sent** (F3). Ingredient names are not sent to the note at all, only an optional title |
| No health claims, no weight language | The prompt asks for "zero diet culture", but then says "their goal of Lose weight". Several fallback lines make health claims ("keeps your blood sugar even", "steady digestion", "support your strength", "clean protein", "healthy fats") |
| Server output check (length, banned words, numbers) | None. Raw model text is returned after stripping quotes |
| Injection handling | `mealTitle` comes straight from the query string into the prompt, quoted but unvalidated. Curate inputs are length-checked |
| Cache per dish and ingredient set | No server cache. Client caches one generic note per meal type per day; notes with a title or tags are never cached |
| Per-account daily cap | None. `PairingCustomizer` calls `/api/curate` on every protein or side change |
| Model from `OPENROUTER_MODEL` | Read, with a hard-coded default in two files |
| Works with the key removed | Yes for both paths (fallback note; curate returns nothing and the rule-built title stays) |
| Response | Echoes `owner` back in the JSON |

## 8. Notion leftovers (trap W10)

| Item | Still used at runtime? |
|---|---|
| `src/lib/notion-profile.ts` | **Yes**, by `/api/companion` (F9) |
| `src/lib/notion.ts`, `notion-parser.ts` | Only through `notion-profile.ts` and tests |
| `src/lib/notion-ratings.ts`, `notion-recipes.ts` | No. Re-exported by `notion.ts`, imported by nothing else |
| `src/components/NotionSettingsModal.tsx` | No importers |
| `src/components/MealProfileModal.tsx`, `ProgressLogModal.tsx`, `src/lib/useCurrentOwner.ts` | No importers (not Notion-related, but dead) |
| `/api/health` | Reports Notion configuration only |
| `scripts/migrate-notion-to-neon.ts`, `scripts/wipe-notion.mjs`, `db:migrate-notion` script | One-off migration tools. `wipe-notion` archives Notion pages |
| `@notionhq/client` dependency | Needed only by the above |
| `.env.example` | Lists only `NOTION_*` and `NEXT_PUBLIC_APP_OWNER=Esther`. Does not mention `DATABASE_URL`, `AUTH_SECRET` or `OPENROUTER_*` |
| Local `.env` | Still holds seven `NOTION_*` values alongside the Neon, auth and OpenRouter ones. `.env` is gitignored and has never been committed |

## 9. Dependencies (installed versions)

| Package | Version | Note |
|---|---|---|
| next | 15.5.25 | |
| react, react-dom | 19.3.0 | |
| next-auth | 5.0.0-beta.32 | Beta |
| @neondatabase/serverless | 1.1.0 | |
| @notionhq/client | 2.3.0 | See Section 8 |
| bcryptjs | 3.0.3 | `@types/bcryptjs` is listed under dependencies, not devDependencies |
| framer-motion | 12.43.0 | |
| @phosphor-icons/react | 2.1.10 | |
| lucide-react | 1.45.0 | Second icon library |
| canvas-confetti | 1.9.4 | |
| clsx, tailwind-merge | 2.1.1, 3.6.0 | |
| tailwindcss | 3.4.19 | dev |
| typescript | 5.9.3 | dev |
| vitest | 3.2.7 | dev |

Not installed: `eslint`, `@playwright/test`, `@sentry/nextjs`, `zod`.

`npm audit --omit=dev` reports 4 advisories (1 critical, 3 high) in transitive packages including `postcss` (bundled in Next), `sharp` and `source-map-js`; `npm audit fix` is offered for all of them. Package name is still `meal-builder-esther`.

## 10. Other observations

- **Design tokens differ from Section 7.** The code uses `#FAF8F5` / `#FDFBF7` backgrounds, stone and amber accents, pastel sticker colours and a neo-brutalist shadow style, not ink `#0D0D0B`, `#F7F5F0` and green `#1C4532`. Either the file or the app is out of date.
- **Schema setup runs in the request path.** Each `db-*.ts` module runs fourteen `CREATE` statements on its first query per server instance, on top of Neon's cold start.
- **Database URL discovery** (`db.ts`) falls back to scanning every environment variable for a value that starts with `postgres://`. On a preview deployment this could pick up a connection string nobody intended.
- **Silent failures.** Most write paths swallow errors (`catch {}`) and the UI stays optimistic, so a failed rating, edit or delete is invisible. Only network failures on three write types are queued; an HTTP 500 is dropped.
- **Service worker** caches `/` only. Signed-in users are redirected from `/` to `/app`, so the offline navigation fallback serves the landing page.
- **Sign-up page** shows the developer's personal email address in the page source.
- **Docs in the repo root** (`DESIGN.md`, `PRODUCT.md`, `.pipeline/`, `.kombai/`, `docs/superpowers/`) are gitignored working files. `README.md` is tracked.

## 11. Questions for Mkzay before Phase 1

1. **F1 and F2** are live risks to real users. Fix them first, ahead of the build order?
2. **F4:** remove `/api/curate` entirely, or keep it for the title and note only and stop it touching sides?
3. **F8:** which 15 of the 25 blueprints are the verified set, or are all 25 verified now?
4. **F7:** should "Suggest for me" stay random within the top band (the golden test would then need a seeded random source), or become deterministic?
5. **F6:** moving from owner name to user id is a schema change on live data. In this pass, or parked with a uniqueness check on `owner_name` for now?
6. **D2 and D3:** feedback scoring and Saved Recipes are both fully live. Keep both?
7. **Reminders** are live but listed as "No" in Section 4.4. Keep or flag off?
8. Is `AUTH_SECRET` set in Vercel for production and preview?

## 12. Hardening pass (2026-11-17, branch `security-hardening`, uncommitted)

Sections 1 to 11 describe commit `7e8c129`. This section records what changed afterwards.

Checks after the pass: `npm run typecheck` 0 errors, `npm run test` 237 passing in 20 files, `npm run build` passing. `npm run lint` is still not configured (needs an `eslint` dependency, which is not on the allowed list).

### Fixed

| Finding | What changed |
|---|---|
| F1 owner leak | `GET /api/notion/log` takes no request and reads the session owner only. The client no longer sends `?owner=` anywhere. A source guard test fails if any file reads an owner from the query string |
| F2 auth secret | The hard-coded fallback is gone. The secret comes from `AUTH_SECRET` only; without it Auth.js refuses sessions. Session lifetime is now 14 days |
| F3 private data to the AI | The note prompt receives meal type, meal title and the meal's own nutrient tags. Owner name and goal were removed from the input type, so they cannot be passed. The response no longer echoes the owner |
| F4 model changing the meal | `/api/curate` returns a title and a one-line note only. `validSides` is removed from the prompt, the route and the UI |
| F5 staples drawer | Writes to the database (new items are created, existing ones marked available), with the offline queue as fallback |
| F6 shared owner name | Mitigated, not solved: `scripts/create-user.mjs` refuses a username that exists and an owner name already in use, and needs `--reset-password` to change a password. The schema still keys data on owner name |
| F9 and Section 8, Notion | All Notion code, the settings modal, the two migration scripts, their tests and the `@notionhq/client` dependency are removed. The AI route reads nutrient priorities from Neon |
| F10 typecheck | `typecheck` script added; the 20 test-fixture errors are fixed |
| Section 5 gaps | Saved-recipe ingredient name lookups are owner-filtered. The rating update with no owner filter is removed. Database functions reject a missing owner instead of defaulting to a named person. New row ids use random UUIDs |
| Input validation | Every route parses its body through `src/lib/api-validation.ts`: enums for meal type, role, source, rating and goal, length limits, number ranges for height and weight, real calendar dates, `http(s)` only for recipe links. Unknown fields are dropped |
| AI note (6.4) | 4 second timeout, server output check (length, numbers, banned words, markup), server cache per meal, 60 AI calls per account per day, model id from `OPENROUTER_MODEL` only, user-typed names quoted. Fallback lines rewritten without health claims |
| Sign-in | Five failed attempts per username pause that username for 15 minutes. Unknown usernames take as long to reject as wrong passwords. Username and password length are capped |
| Device data | Sign-out clears the catalogue, profile, note and offline-queue copies in `localStorage`. The app page waits for the session before reading or caching anything, so nothing is keyed on a placeholder owner |
| Profile save | Reports failure when the database write fails (it reported success before). Profile and progress routes log errors without payloads |
| Response headers | `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS and a limited CSP (`frame-ancestors`, `base-uri`, `form-action`, `object-src`) |
| Other | Sign-up mock no longer has a password field. `/api/health` reports status only. `.env.example` lists the variables the app uses. Patch updates applied (`next` 15.5.25 to 15.5.29). A person's name-specific default goal was removed from the source: the starting goal is "Eat healthier" for everyone |

New tests: `owner-isolation.test.ts` (forged owner in query and body on every route, signed-out access, invalid input), `security-hardening.test.ts` (output check, limiter, parsers, source guards), and a rewritten `openrouter.test.ts` covering every AI failure case.

### Verified by hand

Against a local production build with the database and AI variables blanked: security headers present on responses; every data route answers 401 when signed out or with a junk session cookie; `/app` redirects to `/login`; repeated bad sign-ins are rejected. **Signed-in flows were not exercised**, because the only database available locally is the one in `.env` and nothing was run against it.

### Still open

| Item | Why it is open |
|---|---|
| Data keyed on owner name, not user id (F6) | Needs a schema change and backfill on live data. Requires a yes and a restore point |
| Random pick in "Suggest for me" (F7), 25 blueprints against 15 (F8) | Engine behaviour and blueprint data: Mkzay's decisions |
| Lint | Needs `eslint` added |
| Rate limits and the AI cache live in server memory | Per server instance, so they slow abuse rather than cap it exactly. A hard cap needs a table (schema change) or an external store. Keep the spending limit on the OpenRouter key |
| Two remaining `npm audit` advisories in `next` | Fix requires a major version upgrade, which Section 5 rules out for this pass |
| No CSP for scripts and styles | The app uses inline bootstrap scripts; a strict policy needs nonces and browser testing |
| Meal log ingredients stored as text; routes still named `/api/notion/*`; 39 `any`; unused `MealProfileModal`, `ProgressLogModal`, `useCurrentOwner`; two-meal schedule preference in `localStorage`; database URL discovery that scans all environment variables | Not security fixes; left for the polish tasks |

### Before deploying this branch

1. Confirm `AUTH_SECRET` is set in Vercel for production and preview. If it was not set, production has been signing sessions with the secret that is in the git history: set a new value. Either way the old literal should be treated as public.
2. Everyone will be signed out once if the secret changes. Tell the users first.
3. Confirm `OPENROUTER_MODEL` is set. Without it the app now shows built-in notes instead of calling a default model.
4. Run the manual QA script (Section 10.4 of `PROJECT.md`) on a preview deployment with a Neon branch.

## 13. Second pass (2026-11-17, uncommitted on `security-hardening`)

Decisions from Mkzay that this pass acts on: remove the AI dish title; move data to user ids; add ESLint; do the Next major upgrade now. Also recorded: calories per 100g may now be introduced (this reverses the earlier "decided against" entry), and suggestions should lean on the person's nutrient preferences. Neither of those two is built yet.

Checks: `npm run typecheck` 0 errors, `npm run lint` 0 errors (71 warnings), `npm run test` 246 passing in 19 files, `npm run build` passing, `npm audit` 0 advisories.

| Item | What changed |
|---|---|
| AI dish title | `/api/curate`, `meal-sanitizer.ts` and `curate-validation.ts` are deleted. The only model call left is the note. The meal screen's title and sides come from rules and blueprints alone; a test fails if any other file calls the provider |
| Data identity (F6) | Every data table gets a `user_id` column and every query filters on it. The owner name is kept as a display label. `meal_profiles` is keyed on `user_id` (its primary key on the owner name is dropped). `user_pantry_settings` is no longer written; it was never read |
| Migration | Runs automatically, once, on the first request after deploy (`src/lib/db-schema.ts`), recorded in a new `schema_migrations` table. A row is linked to an account only when exactly one account has that owner name. Rows with no matching account, or more than one, are left unlinked: they stay in the database but no account can see them. Nothing is deleted. `npm run db:check-user-ids` prints a read-only report of what will be, or was, linked |
| Schema setup cost | Was up to four runs of fourteen statements per cold start; now one batched round trip plus one lookup |
| Next | 15.5.29 to 16.4.6. `middleware.ts` renamed to `proxy.ts` as the bundled upgrade guide requires. Next rewrote `tsconfig.json` (`jsx: react-jsx`) |
| Lint | ESLint 9 with `eslint-config-next` (core web vitals and TypeScript). All `any` types removed. One real bug fixed (a ref written during render in `useNotificationRunner`). The fourteen "set state in an effect" findings are set to warn in the config for the UI pass; the other warnings are unused imports and variables |
| Test runner | `vitest` 3 to 5, which clears the last two advisories |

**How the migration was checked.** There is no test database, so the real SQL was run against PGlite (Postgres compiled to WebAssembly), installed temporarily and not added to the project. Starting from a copy of the old schema with two normal accounts, two accounts sharing an owner name, rows with no account, and one person's profile saved twice with different casing, six checks passed: rows link to the right account; ambiguous and orphan rows stay unlinked; running it again changes nothing and a later account cannot inherit orphan rows; each account reads only its own data; one account cannot change another's rows even with the exact id; every write path works; and an empty database is created correctly. PGlite is not Neon: the Neon driver's parameter handling was not exercised, so the first run on a Neon branch still matters.

**Live check of the Next 16 build** (database blanked): pages load, six security headers present, every data route 401 when signed out or with a junk cookie, `/app` redirects to `/login`, bad sign-in rejected. Signed-in flows are still unverified.

### Deploy order for this branch

1. Run `npm run db:check-user-ids` against a Neon branch copied from production. If it lists rows that will stay unlinked, decide who they belong to first.
2. Note the time (Neon can restore to it), then deploy to a preview pointed at that branch and sign in as each account.
3. Only then deploy to production. The migration runs on the first request.

## 14. UI pass (2026-11-17, uncommitted on `security-hardening`)

Works through the UI and UX audit, except the product-direction question (calm personal tool or public product), which is Mkzay's call.

Checks: `npm run typecheck` 0 errors, `npm run lint` 0 errors and 0 warnings (was 71), `npm run test` 275 passing in 22 files, `npm run build` passing, `npm audit` 0 advisories.

| Item | What changed |
|---|---|
| Dead Tailwind classes | 22 class names copied from Tailwind 4 (`shadow-xs`, `backdrop-blur-xs`, `border-3`, `z-60`, `w-13`, the `xs:` breakpoint...) compiled to nothing on Tailwind 3. The intended ones are now in `tailwind.config.ts` (shadows, a 475px `xs` screen); one-offs use arbitrary values. `tailwind-classes.test.ts` compiles the real stylesheet and fails on any class that produces no CSS |
| Type | No text below 12px (161 uses of 9 to 11px). Fonts load through `next/font`, self-hosted, so visitors make no request to Google; Outfit and Plus Jakarta Sans are variable, so `font-black` now renders heavier than `font-bold` |
| Tap targets | Every button, link and text input in the app is at least 44px. Pantry rows put their controls on a second line on phones so item names are readable. The walkthrough step dots keep their thin look inside a 44px button |
| Flow | "Decide (meal) for me" on the home screen: ready food first, otherwise straight to a suggested plate, skipping the meal type and mode screens. The Kitchen tab scrolls to the top instead of discarding a meal in progress |
| Login, signup, landing | The login card and landing headline render before JavaScript loads (they started at opacity 0). Signup is reframed as a request-access form with one working button. The landing nav switches to the menu below 1280px, where the links wrapped. Decorative stickers show only from 1536px, where they no longer cover the copy |
| Accessibility | Labels linked to their inputs; labels that captioned a set of buttons are now group names. Reduced motion respected (framer-motion and CSS). The dialog Tab cycle includes the toast's Undo. Selected tabs and walkthrough steps are announced. Theme hydration warning fixed |
| Offline | Edits, stock toggles and deletes made offline are queued and kept on screen instead of rolled back. A rating given after an offline-logged meal is sent with that meal |
| Bugs found on the way | The Hub's "Save Profile & Weight" button saved the form's first values, so a typed weight was not sent. A delete's Undo was unreachable by keyboard while the pantry was open |
| Lint | All 71 warnings resolved, including the 14 "set state in an effect": dialogs now mount only while open and read their starting values on mount |

**How it was checked.** The signed-in app was run in the browser against mock API responses with a throwaway auth secret (never the real one or the real database), at 375, 500, 800, 1100 and 1400px, light and dark: every dialog, the full meal flow, failed saves, Undo, offline queue and replay, keyboard focus. Not checked: real Neon data, real phones, screen readers (only the markup was checked).

## 15. Public product, calories, sync (2026-11-17, uncommitted on `security-hardening`)

Decisions from Mkzay: Provisions is a public product; calories come from a public food database; then fix the small items from section 14.

| Area | What changed | Where |
| --- | --- | --- |
| Product docs | PRODUCT.md and DESIGN.md rewritten for a public, multi-account product and the neo-brutalist system as built. Calories are information on an item, never a target | `PRODUCT.md`, `DESIGN.md` |
| Calories per 100 g | Nullable `kcal_per_100g` and `kcal_source` on pantry items and ready meals. Set in the edit dialog by typing or by "Look up" (USDA FoodData Central, Foundation and SR Legacy only, per 100 g). Shown on inventory rows. Validation 0 to 950 | `src/lib/food-energy.ts`, `src/app/api/food-energy/route.ts`, `src/components/CaloriesField.tsx`, `db-supplies.ts`, `api-validation.ts` |
| Lookup safety | Signed-in only, 40 lookups per account per hour, results cached a day, key sent in a header, only the item name leaves. `FDC_API_KEY` needed in production (free); development falls back to the shared `DEMO_KEY` | `.env.example`, `rate-limit.ts` |
| Offline-created items | New items get their id on the device (`ing-<uuid>`, `ready-<uuid>`), the server keeps it (idempotent insert, ownership-checked), so edits and deletes queued offline reach the right item. Leftover ready meals too | `offline-storage.ts` (`newItemId`), `db-supplies.ts` (`insertWithClientId`) |
| Sync badge | Shows when offline, when showing the device copy, or when changes are waiting, with "Sync now". Replays one run at a time and reloads the kitchen after reconnecting | `SyncStatusBadge.tsx`, `useSyncStatus.ts`, `useMealBuilder.ts` |
| Silent failure: empty kitchen | A database error made the catalogue API answer 200 with an empty kitchen, which replaced the device copy. It now answers 503 | `db-supplies.ts`, `catalogue/route.ts` |
| Silent failure: writes | Database errors inside write helpers returned 200 `{success:false}`, read by the app as saved, so nothing was queued. Errors now throw (5xx, queued and retried); not found answers 404 (undone with a message) | `api-response.ts`, all `src/lib/db-*.ts`, `src/app/api/notion/*` |
| Copy | "No calorie counting" and "<name>'s instance" removed; "Esther" fallbacks replaced with neutral defaults; profile save failures now say they stayed on the device | `PersonalHubModal.tsx`, `ProfileMetricsInputs.tsx`, `flow-logic.ts`, `seed-data.ts`, `profile-storage.ts` |

Tests: `src/tests/food-energy.test.ts` (lookup parsing, validation, energy updates, device ids) and an add-edit-remove case in `offline-queue.test.ts`.

**Incident.** While checking this in the browser, a local preview reached the database named in `.env` through `POSTGRES_URL` (the preview config only blanked `DATABASE_URL`). As test account 990001 it made only GET requests, but the first one ran `ensureSchema()`: it added the four kcal columns and applied migration `owner-to-user-id-v1` (42 rows linked to Mkzay, 28 Esther rows left unlinked, `meal_profiles_pkey` on `owner` dropped, unique index on `user_id` created). No rows were deleted or inserted. `master` upserts profiles with `ON CONFLICT (owner)`, so if that database is production, profile saves on the live site fail until this branch is deployed or the key is restored. The preview configs now blank every database variable.

**Repair and rerun (2026-12-01).** Production confirmed as the `.env` database. `npm run db:repair-early-migration -- --apply` restored `meal_profiles_pkey` on `owner` and removed the migration marker. Esther's account was then created (#16, owner name "Esther"). A local `npm run dev` on this branch, still reading `.env`, ran the migration again at 17:30 UTC: every row, including Esther's 28, is now linked, and the `owner` key is dropped again. Production now matches this branch, so the fix is to deploy it; `master` cannot save profiles until then. Local development should use a Neon branch, not production.
