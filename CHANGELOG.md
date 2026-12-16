# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to [Semantic Versioning](https://semver.org/).

## [1.4.0] - Unreleased

### Added

- `peek()` on signals: returns the current value without subscribing to the signal.
- `ChispaDebugConfig.enableDuplicateKeyWarnings`, enabled by `enableDebugging()`: warns when the key function of a list returns the same key for two items, of which only the first is shown.

### Removed

- **Breaking:** `signal.computed.x`, the experimental shortcut for a computed of one property. Write `() => signal.get().x` in a binding, or `computed(() => signal.get().x)`.

### Fixed

- An effect or a computed that threw left the engine as if it were still running: whatever was created afterwards was tracked and owned by it.
- An effect or a computed that throws during a refresh no longer keeps the rest of the pending ones from running. The error is reported as an uncaught error.
- A list item of several nodes whose key was repeated had its nodes out of order.
- An effect or a binding could run with a computed that was not updated yet, and then run again once it was. A refresh now updates the pending computeds before running any effect.

### Changed

- A list gives each item its `item` and `index` from a single pass, instead of every item searching the array on each change.
- A write to a signal schedules the refresh once, instead of once per dependent.
- Reordering a list moves only the items that changed place: swapping two items moves those two, not every item between them.
- A reactive child whose value is a text or a number shows it in a single text node, updated in place.

## [1.3.0] - 2026-12-10

### Added

- A component or a list item can return more than one node, and content that changes: an array, a function, a signal, a text, another component or a list. See "Items of several nodes" in `DOCUMENTATION.md`.
- The `ChispaContent` type allows functions, signals, lists and other arrays inside an array of content.

### Fixed

- A function, a signal or a list bound to a `data-cb` at the top level of a template (not inside any element) threw `NotFoundError` on its first change.
- A reactive child whose value is an array lost the lists, functions and signals in it, unless the array also held a component.

### Changed

- A reactive child or a list that comes first in a fragment gets an empty text node before it.
- `appendChild` shows nothing for `undefined`, `true` and `false`: it threw on `undefined` and showed the booleans as text.

## [1.2.1] - 2026-12-02

### Fixed

- A component shown by a reactive child (`inner: () => …`, a signal or a computed) was not unmounted with its parent if it had appeared after a change: its `onUnmount` callbacks never ran and its effects stayed subscribed.

## [1.2.0] - 2026-11-30

### Added

- `signal.notify()`: marks the dependents of a writable signal as pending without changing its value, for a value mutated in place.
- `ChispaDebugConfig.enableDataCbAttributes`, enabled by `enableDebugging()`: keeps the `data-cb` attribute of the template on the rendered elements, so that tests and screenshots can select by it.
- Translation messages: `data-i18n="<key>"` alone on an element with child elements translates its whole content as one message in which the children are numbered (`Pulsa <0/> para <1/>.`), so a translation can reorder the sentence around them. A translation without marks still replaces the only text, so existing catalogs keep working. `i18nMessage` is the internal export the generated code uses. See "Messages" in `DOCUMENTATION.md`.

### Changed

- `signal.set(value)` and `signal.update(fn)` no longer notify when the new value is the one the signal already holds, compared with `Object.is`.
- `computed` compares its result with `Object.is` too (it used `!==`), like `set`: a computed that evaluates to `NaN` twice in a row no longer notifies.

### Fixed

- HTML compiler: the `.d.ts` of a deleted or renamed template is removed from `.chispa/types` by `chispa-cli --compile-html`, when Vite starts and when the file is deleted while the dev server is running. It used to stay there until deleted by hand.
- HTML compiler: a `&nbsp;` is kept as written. It was treated as whitespace, so it became a plain space between elements and in the key and text of a `data-i18n` message (keys containing `&nbsp;` change).

## [1.1.0] - 2026-10-29

### Added

- Translations in templates: `data-i18n` marks the first non-blank text node of an element, `data-i18n-<n>` the n-th one and `data-i18n-<attribute>` an attribute; the key is the text itself unless the marker has a value. Marked text and attributes are reactive, so changing language updates them in place; the source text is shown until a translation exists, and a binding from TypeScript wins on a `data-cb` item. See "Translations" in `DOCUMENTATION.md`.
- `lang`, `registerTranslations`, `t`, `translate` and `resetTranslations`, plus `ChispaDebugConfig.enableMissingTranslationWarnings`, enabled by `enableDebugging()`.
- `i18nText` and `i18nAttr`, internal exports used by the generated code of templates with translation marks.

### Changed

- Vite plugin: loading a template compiles it once, writing its `.d.ts` from the same compilation (it used to compile twice, the second time only for the types), and a change to a loaded template is compiled only by the reload of its module (it used to be compiled by the HMR hook as well).
- HTML compiler: removed an unused `isComponent` parameter and the unused `SVG_NS` constant emitted at the top of every compiled template.

## [1.0.3] - 2026-10-20

### Fixed

- HTML compiler: a `data-cb` on a custom element (or any tag TypeScript's `HTMLElementTagNameMap` does not know) produced a `.d.ts` that failed to type-check (`HTMLElementTagNameMap['my-widget']`). The generated types now fall back to `HTMLElement` (`SVGElement`, `MathMLElement`) for unknown tags, through a `TagElement` helper type emitted in each `.d.ts`.
- HTML compiler: the HTML content of an SVG `<foreignObject>` was created as SVG elements (`createElementNS(svg, 'P')`) and typed as `SVGElementTagNameMap['P']`. Every element is now created in the namespace the parser assigned to it, which also covers MathML (`<math>`) elements, created in the HTML namespace until now.
- HTML compiler: a `data-cb` that does not camelize to a valid identifier (`1st`, `my.box`, `a b`…) is rejected with a clear compile error. It used to surface as a syntax error from the code formatter, with a line and column of the generated code.

### Changed

- HTML compiler: a single JSDOM window is shared by every compilation, each template being parsed into its own fragment. Creating a window per template dominated the compile time (~35× slower parsing); the Vite plugin scans and compiles every template at startup and on each change.
- HTML compiler: elements without classes no longer get a `class=""` attribute, and elements without any attribute no longer get a `setAttributes` call in the generated code. Every rendered node used to carry an empty `class` attribute.

## [1.0.2] - 2026-10-13

### Added

- `chispaHtmlPlugin({ exclude })`: paths (directories or files, relative to the Vite root) whose `.html` files are not compiled into `.chispa/types` when the project is scanned. Until now only `node_modules`, `.git`, `dist` and `.chispa` were skipped, so every `.html` under the root (e.g. `public/`) got compiled.
- The generated `.d.ts` of a template now exports its prop types (`CbBoxProps`, `CbFragmentProps`, …), so `import type { CbBoxProps } from './x.html'` works.

### Fixed

- Emitting declarations (`tsc --declaration`) of a module that exports a template, or anything typed after `tpl.fragment`, failed with `TS4023: ... has or is using name 'CbFragmentProps' ... but cannot be named`, because the template prop types were not exported from the generated `.d.ts`.
- Vite plugin: the virtual module ids of compiled templates are now relative to the Vite root. They used to carry the absolute path of the file, which Rollup turns into the output file name when building a library with `preserveModules` (`_virtual/_/home/user/project/src/x.html.chispa.js`), leaking the machine path into `dist`.
- HTML compiler: a repeated `data-cb` in a template (or two that camelize to the same name, like `my-box` and `myBox`) is now a compile error. It used to silently keep the last element's builder, render it in every position and emit a duplicate property in the `.d.ts`. `data-cb="fragment"` is rejected too, as it collides with the whole-template builder.
- HTML compiler: templates are parsed as `<template>` content, so elements that only make sense inside a parent (`<tr>`, `<td>`, `<tbody>`, `<caption>`, `<col>`…) are kept at the root of a file. A root `<tr data-cb="row">` used to be dropped by the parser without any error.
- An exception thrown by a component factory no longer freezes the page: `Component.mount` now always restores the execution and component stacks, so signals keep being readable and the DOM mounted before the failure keeps updating. The exception itself still propagates.
- HTML compiler: a `<svg data-cb="...">` no longer leaks its SVG context into the rest of the template. The elements that followed it were created with `createElementNS` in the SVG namespace instead of as HTML elements.
- `addClass`, `classes`, `style` and `dataset` now work on SVG elements. They were only applied to `HTMLElement`; on an SVG element they fell through to plain property assignment, which ignored `classes` and `style` and threw a `TypeError` for `dataset`.

### Changed

- `Component.mount` and `ComponentList.mount` throw if called on an instance that is already mounted. Mounting twice used to run the factory again and leave the nodes of the first mount orphaned in the DOM. Call `unmount()` first to mount the same instance elsewhere.

## [1.0.1] - 2026-08-29

First stable release. From this version on, Chispa follows semantic versioning: breaking changes only ship in a new major, and anything scheduled for removal is first marked as deprecated in a minor. The public API is what [DOCUMENTATION.md](./DOCUMENTATION.md) documents; `getItem`, `getValidProps`, `setAttributes`, `setProps` are internal and may change in minor versions (see "Internal exports" in the documentation).

### Added

- `mountRoot(component, mountPoint)`: top-level entry point to mount an application. It empties `mountPoint` (so it can hold a static placeholder until the app takes over), mounts the component and returns it, so the application can be torn down with `unmount()`. `README.md`, `DOCUMENTATION.md` and the example app now use it in `main.ts`; `appendChild` remains the way to insert a component into an existing element without touching its content.
- `ChispaConfig`: engine settings object, mutable like `ChispaDebugConfig`. Its only field, `maxScheduleIterations` (100 by default), replaces `globalContext.maxScheduleIterations`.

- `enableDebugging(overrides?)`: turns on the development warnings in a single call. Guard it with your bundler's development flag (`if (import.meta.env.DEV) enableDebugging();`) so that production builds drop it entirely.
- Warning for a `data-cb` that has no binding at any level and is therefore not rendered (`ChispaDebugConfig.enableMissingBindingWarnings`). Bind it to `{}` to render it as-is, or to `null` to omit it on purpose without a warning.
- Warning for a `computed`, `effect` or function-valued binding that reads no signal on its first evaluation and will therefore never re-run (`ChispaDebugConfig.enableInertReactivityWarnings`).
- `ChispaDebugConfig.enableMountLogging`: logs every component mount and unmount.
- `isWritableSignal(signal)` type guard.
- `sideEffects: false`, an `engines` field (Node ≥ 22.22.2, required by the HTML compiler's `jsdom` dependency) and `vite >= 7` declared as an optional peer dependency of the Vite plugin.
- `npm run verify` (format check, type check, tests, build and example app build), plus a GitHub Actions workflow running it on Node 22 and 24.
- Documentation rewritten in English: `README.md` and `DOCUMENTATION.md` now cover the asynchronous batched update model, dependency tracking pitfalls, the global scope of `provide`/`inject`, the debugging flags and the internal exports.

### Changed

- All `ChispaDebugConfig` flags are off by default; a production bundle never logs anything unless `enableDebugging()` (or a flag) is set.
- `npm test` runs the suite once (`vitest run`); `npm run test:watch` starts the watch mode.
- Toolchain: Vite 8, TypeScript 7, Vitest 4, tsdown.

### Removed

- `globalContext` is no longer exported. It was the engine's internal context and only two of its members were documented: `createRoot(factory, mountPoint)` is replaced by `mountRoot(component, mountPoint)` and `maxScheduleIterations` by `ChispaConfig.maxScheduleIterations`.
- `isWriteableSignal` (misspelled) — use `isWritableSignal`.
- `Component.silent` — use `ChispaDebugConfig.enableMountLogging`.
- `ComponentList.disposables` is no longer public.

### Fixed

- Adding items to a `componentList` while reordering could leave the DOM in the wrong order.
- Mounting a root no longer discards the updates already scheduled by other roots or by module-level effects (the former `globalContext.createRoot` cleared the pending reactivities, so a signal written just before mounting could leave its subscribers stale).

## [0.10.3] - 2026-07-23

Last pre-1.0 release. See the git history for earlier changes.
