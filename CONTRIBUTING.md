# Contributing to StyleTools

Thanks for helping improve StyleTools. Bug reports, feature requests and pull requests are all
welcome.

## Reporting bugs and requesting features

- Search existing issues first; adding detail to an existing issue helps more than a duplicate.
- I encourage using the [bug report](../../issues/new?template=bug_report.yml) or
  [feature request](../../issues/new?template=feature_request.yml) form, though it is not required.
- For feature requests, describe the problem you hit. You don't need to design any solution, though
  solutions are welcome as well!
- Never post security vulnerabilities in public issues. See [SECURITY.md](SECURITY.md).
- Don't include any identifiable tokens, cookies, credentials, personal information or private page
  content in issues, screenshots or logs.

## Development forks and pull requests

1. Fork the repository on GitHub and clone your fork.
2. Create a branch for your change.
3. Make the change, run the checks below, and push the branch to your fork.
4. Open a pull request against the official repository and fill in the template.

For larger changes, open an issue first so you don't spend time just to get rejected.

### Forks and distribution

StyleTools is source-available under the [PolyForm Internal Use License 1.0.0](LICENSE) with
[additional permissions](LICENSE-PERMISSIONS.md). A development fork on GitHub, including one with
modified code, is permitted for experimenting, improving StyleTools and contributing back. A fork
must keep the license files and notices, stay in source form, and not be presented as an official
release or as a product of its own.

A fork is not permission to distribute StyleTools. Publishing builds (release downloads, extension
packages, Chrome Web Store or other store listings), or offering a renamed or modified version as a
separate product, needs written permission. You are free to change your own copy however you like.

### Contributor License Agreement

StyleTools has a single copyright holder for its own code, the licensor named in
[LICENSE-PERMISSIONS.md](LICENSE-PERMISSIONS.md). Contributions are accepted only under the
[StyleTools Contributor License Agreement](CLA.md), which assigns the copyright in your contribution
to the licensor and grants a patent license. Opening or merging a pull request doesn't transfer
anything by itself; signing the CLA does. However pull requests will now be excepted unless the CLA
is signed. Making a modified fork without the intention of making a contribution is against the
license.

On your first pull request, the CLA Assistant bot posts a link to the agreement. Read it, then sign
by replying on the pull request with:

```text
I have read the CLA Document and I hereby sign the CLA
```

You sign once per GitHub account. A pull request can't be merged until its author has signed.
Comment `recheck` if the check doesn't update.

Only submit work you have the right to assign. If your employer or school may own it, get their
written permission first. Point out any third-party code in the pull request; it keeps its own
copyright and license, and its notice goes in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

## Setup

Requirements: [Bun](https://bun.sh) and Chrome 120 or later.

```bash
bun install
```

```bash
bunx playwright install chromium
```

```bash
bun run dev
```

`bun run dev [urls...]` builds to `dist`, watches `src`, and opens Playwright's Chromium on a
temporary profile with the extension loaded and DevTools open. In its terminal, `r` reloads the
extension and open pages and `q` quits. Add `--headless` to run without a window.

To use your build in your own Chrome, run `bun run build` and load `dist` with Load unpacked on
`chrome://extensions`.

## Checks and tests

| Command                                     | What it does                                                                                                                            |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run check`                             | Typecheck, build and dprint check. CI runs the same steps plus the unit tests                                                           |
| `bun run format`                            | Formats with dprint using the repository's `dprint.json`                                                                                |
| `bun run test:unit`                         | Unit tests in `tests/unit`                                                                                                              |
| `bun run test:browser [names...]`           | Browser tests: builds a test extension to `.cache/test-extension` and runs `tests/*.ts`, or only the named files. Takes several minutes |
| `bun run build:test && bun tests/<name>.ts` | One browser test file                                                                                                                   |

`bun run matrix` and `bun run capture:score` run against live third-party websites. They are for
measuring behavior on real sites and are not part of the test suite.

### Regression tests

- Bug fixes should come with a test that fails without the fix, where practical.
- New behavior should come with tests. Browser tests live in `tests/`, one file per feature, with
  fixtures in `tests/fixtures/`. `tests/harness.ts` serves the fixtures, opens DevTools and gives
  helpers to drive the StyleTools panel and the page.
- Wait for conditions rather than fixed sleeps.
- Keep credentials, personal data and captured private website content out of tests and fixtures.

## Project layout

| Path                                   | Contents                                                                                                                                                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/manifest.json`                    | Extension manifest                                                                                                                                                                                                           |
| `src/background.ts`, `src/background/` | Service worker: message routing with per-sender policies, site access, activation, frames, user scripts; `storage/` (persistence, site data, page saves, assets), `engine/` (WASM engine hosts, pixels, profiler, tab shots) |
| `src/bootstrap.ts`                     | The small content script registered for granted sites at document start                                                                                                                                                      |
| `src/content.ts`                       | The page runtime in the top frame: overlay and tools                                                                                                                                                                         |
| `src/frameAgent.ts`                    | Runs in child frames and follows the top frame                                                                                                                                                                               |
| `src/mainWorld/`                       | Main-world hooks: time scaling, color scheme, profiler hooks, shadow roots                                                                                                                                                   |
| `src/core/`                            | The engine: elements, selectors, styles, color, overlay, input, frames, page, tokens, and `capture/` (split into `css/`, `markup/`, `states/`, `motion/`, `interaction/`, `page/`)                                           |
| `src/tools/`                           | Page-side tool logic without UI: `inspect.ts`, ruler (Measure), motion, page, rip (behind Capture)                                                                                                                           |
| `src/ui/`                              | The on-page layer: host, toasts, inline confirm, active tool                                                                                                                                                                 |
| `src/shared/`                          | Typed contracts shared across contexts; `protocol.ts` defines every message. Grouped into `capture/`, `frames/`, `color/`, `motion/`, `tokens/`                                                                              |
| `src/worker/`                          | The engine worker: WASM color and pixel jobs and image shrinking, run off the page                                                                                                                                           |
| `src/pages/app/`                       | The DevTools panel app (Solid): shell, state, UI parts, and views (`inspect/`, `colors/`, `motion/` grouped)                                                                                                                 |
| `src/pages/`                           | DevTools entry points (`devtools/`), report page (`report/`), popup, offscreen document and interactive preview sandbox, and the shared `pageTheme.css`                                                                      |
| `src/gallery/`, `src/library/`         | The Library page and its exports; per-site OPFS storage with an IndexedDB index, and the OPFS archive                                                                                                                        |
| `src/assembly/`                        | AssemblyScript: color math and edge detection                                                                                                                                                                                |
| `scripts/`                             | Build, dev browser, test runner, packaging, site matrix and capture scoreboard                                                                                                                                               |
| `tests/`                               | Browser tests, unit tests, harness and fixtures                                                                                                                                                                              |

## Code conventions

- TypeScript throughout. Bun is the package manager, runner and bundler.
- Format with `bun run format`. CI fails on unformatted code.
- Minimal comments in code. Names and structure carry the meaning; explain reasoning in the pull
  request. If comments are truly needed for clarity then they may be added.
- camelCase for variables, functions and file names. CSS custom properties stay kebab-case.
- Arrow functions. Use the `function` keyword only where it is required, such as AssemblyScript
  exports or overrides that need `this`.
- Solid for extension pages, plain DOM for anything injected into a page.
- Heavy computation goes in AssemblyScript (`src/assembly/`) and runs in the engine worker
  (`src/worker/`), never in the page: a page's Content Security Policy can block WebAssembly even in
  a content script.
- Every message is typed in `src/shared/protocol.ts`, and every request type has a sender policy in
  the background.
- Bundles stay `format: "iife"`. `dist/bootstrap.js` must stay under 5 KB; the build fails
  otherwise.
- No new dependency unless it's really needed. Point it out in the pull request when one comes in.
- Working code matters more than style. If a convention has to bend for something to work, say so in
  the pull request.

## Product principles

Changes should keep to these:

- **DevTools first.** Nothing runs on a page until StyleTools is open in DevTools, except what the
  Premature injection setting covers.
- **Never break the page or weaken its security.** Keep sandboxing and page security intact. Treat
  pages, frames and content-script messages as untrusted and validate everything that crosses from
  them. Everything StyleTools changes on a page must be undone by Reset.
- **Iframes behave like the top page** wherever possible.
- **No hidden modes.** A mode that changes behavior shows on the page and in the panel. Feedback on
  the user's own actions is immediate.
- **Short UI text.** The users are developers: short, precise labels, no explanatory copy. No em
  dashes, en dashes, middle dots or ellipses in UI text. If they wanted AI slop they could have
  one-shot their tool themselves.
- **Performance.** Hover work runs at most once per animation frame, scans are chunked and capped
  with the cap visible, and the bootstrap does no DOM work until StyleTools is activated.

## Pull requests

- Keep each pull request focused on one change. Unrelated fixes and refactors go in separate pull
  requests.
- Describe what changed, why, and how you verified it.
- Include screenshots or recordings for visual changes.
- Note known limitations or anything you couldn't test.
- **Do not be afraid to ask a contributor to do work, but please be reasonable.**
