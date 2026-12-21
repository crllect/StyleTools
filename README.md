# StyleTools

A CSS debugger for Chrome that lives in DevTools.

StyleTools is a Chrome extension (Manifest V3) that adds a StyleTools panel to Chrome DevTools and a
StyleTools pane to the Elements panel. It brings inspection, measurement, component capture, color
picking, motion control and page-level debugging into one place, next to the tools developers
already use.

StyleTools is in early development (version 0.0.1). There are no published builds yet; install it
from source.

## DevTools first

DevTools is where StyleTools lives. It does nothing on a page until you open its DevTools panel. The
one exception is the Premature injection setting in the toolbar popup (on by default): on sites you
have granted access to, it lets Keep on reload, user scripts and early page hooks run from page
start. Closing DevTools hides StyleTools on that tab; changes it made to the page stay until you
reset them or reload without Keep on reload.

## Features

The panel has a tool rail with four pointer tools (Select, Measure, Capture, Pick color) and three
switches (Motion settings, Pause, light and dark flip), plus these views:

| View       | What it does                                                                                                                                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inspect    | The selected element's size, position, layout, appearance, text and effects, its CSS variables (editable, with revert), element tree, text contrast and stacking context. Hold Alt for distances to other elements              |
| Measure    | Rectangles, lines and circles on the page, snapping to element edges, centers, a grid and pixel edges, with px and rem readouts                                                                                                 |
| Components | Captures a component as HTML and nested CSS, with its states (hover, focus, pressed, disabled), variants, tokens, fonts and images. An optional recording turns its motion into keyframes. Drag to capture a region as an image |
| Colors     | The magnifier settings and the copy format (hex, rgb, hsl or oklch), a color converter, recently picked colors, the page palette, its text contrast pairs and a color vision simulation                                         |
| Motion     | CSS, Web Animations and scripted motion: speed, pause, frame stepping, scrubbing and easing curves                                                                                                                              |
| Page       | Color scheme, element outlines, page CSS off, closed shadow roots, a baseline grid, z-index and stacking contexts, fonts and horizontal overflow                                                                                |
| Tokens     | CSS variables and design tokens on the page, with Tailwind, Bootstrap, shadcn and MUI detection, and export to W3C design tokens JSON, CSS, Tailwind and SCSS                                                                   |
| Site       | Cookies, local and session storage, IndexedDB, Cache Storage, service workers and storage buckets for the current site                                                                                                          |
| Scripts    | User scripts for one site or every site                                                                                                                                                                                         |
| Record     | Records a session for replay, and records performance profiles you can compare in a report page                                                                                                                                 |
| Home       | Keep on reload, Reset, panel settings, tab order and keyboard shortcuts                                                                                                                                                         |

The Library, an extension page, holds saved components and screenshots by site and exports a spec
page, tokens JSON and component images.

Selection and measurement work inside iframes. Some features still work in the top frame only.
Component capture is accurate for many components but not all; complex components may not capture
exactly yet.

## Permissions and data

StyleTools asks for the access it needs and makes the rest optional.

| Permission                                    | Used for                                                              |
| --------------------------------------------- | --------------------------------------------------------------------- |
| `activeTab`, `scripting`                      | Running StyleTools on the page you are debugging                      |
| `storage`                                     | Preferences and Keep on reload state                                  |
| `clipboardWrite`                              | Copying colors, code and values                                       |
| `alarms`                                      | Clearing old profiles from the local archive                          |
| Site access (optional, per site or all sites) | Working across frames and reloads, Premature injection, asset capture |
| `cookies`, `browsingData` (optional)          | The Site view                                                         |
| `userScripts` (optional)                      | The Scripts view                                                      |

Everything StyleTools saves stays in your browser (extension storage, IndexedDB and the origin
private file system). StyleTools has no analytics and loads no remote code. The requests it makes
are for resources the page references: stylesheets, captured assets and, for recorded motion,
scripts and their source maps.

## Install a development build

Requirements: [Bun](https://bun.sh) and Chrome 120 or later.

```bash
bun install
```

```bash
bun run build
```

Then load the extension:

1. Open `chrome://extensions` and turn on Developer mode.
2. Click Load unpacked and select the `dist` folder.
3. Open DevTools on any page and choose the StyleTools tab. Grant site access when asked.

The Scripts view also needs Chrome's per-extension Allow User Scripts switch, on the extension's
details page in `chrome://extensions`.

After pulling changes, run `bun run build` again and click the reload button on the extension in
`chrome://extensions`.

## Development

The dev browser and browser tests use Playwright's Chromium:

```bash
bunx playwright install chromium
```

| Command                 | What it does                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `bun run dev [urls...]` | Builds to `dist`, watches `src`, and opens Chromium with the extension and DevTools. `r` reloads, `q` quits |
| `bun run dev:build`     | Builds to `dist` and rebuilds on changes, without a browser                                                 |
| `bun run build`         | Builds the extension to `dist`                                                                              |
| `bun run check`         | Typecheck, build and formatting check                                                                       |
| `bun run format`        | Formats the code with dprint                                                                                |
| `bun run test:unit`     | Unit tests                                                                                                  |
| `bun run test:browser`  | Browser tests against local fixtures (several minutes)                                                      |
| `bun run package`       | A production `.zip` and signed `.crx` in `artifacts/`                                                       |

See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout, conventions and how to submit
changes.

## Feedback and contributing

- [Report a bug](../../issues/new?template=bug_report.yml)
- [Request a feature](../../issues/new?template=feature_request.yml)
- [Contributing guidelines](CONTRIBUTING.md); contributions need the
  [Contributor License Agreement](CLA.md), signed once on your first pull request
- [Report a security vulnerability](SECURITY.md) privately. Please don't open a public issue for
  security problems.

## License

Copyright (c) 2026 Leonardo Glorioso

StyleTools is source-available, not open source in the OSI sense. It is licensed under the
[PolyForm Internal Use License 1.0.0](LICENSE) with
[additional permissions](LICENSE-PERMISSIONS.md). In short:

- You may read, audit, build, install and use StyleTools for personal, educational, professional and
  commercial development work.
- You may modify, rename or rebrand your own copy, share it inside your company for internal use,
  keep a development fork on GitHub, and contribute changes back.
- What you make with StyleTools is yours to use; third-party rights in captured content still apply.
- You may not distribute StyleTools or a modified version as a product of your own, publish
  unofficial builds to the Chrome Web Store or elsewhere, sell it, or include its code in other
  distributed software, without written permission.

Leonardo Glorioso is the licensor. This summary is not the license. [LICENSE](LICENSE) and
[LICENSE-PERMISSIONS.md](LICENSE-PERMISSIONS.md) are the terms, and contributions are made under the
[Contributor License Agreement](CLA.md). Third-party components (Lucide icons, Solid, the
AssemblyScript runtime) keep their own licenses, listed in
[THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

### Why source-available

Developers should be able to understand the tools they install, especially a browser extension with
access to page content, storage and cookies. StyleTools' source is public so that anyone can inspect
it, audit it for security problems, experiment with it, adapt it to their own needs and contribute
improvements.

StyleTools also represents substantial engineering work, and making the source available should not
by itself grant permission to repackage, redistribute or commercialize that work as another product.
The license keeps public distribution with the project while leaving you free to use and modify your
own copy as much as you like. The aim is to keep the transparency and collaboration of open source
while protecting the project's independence and identity.
