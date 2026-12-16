# Chispa Documentation

**Chispa** is a fully declarative, reactive UI framework for building web applications. It is built around signals for state management and a smart compilation of HTML templates into efficient TypeScript code.

## Installation

```bash
npm install chispa
```

## Project Setup (Vite)

Chispa uses a Vite plugin to turn your HTML files into importable TypeScript modules.

1.  Make sure `vite` (7 or newer) is installed; the plugin relies on Vite's built-in Oxc transformer.
2.  Configure `vite.config.ts`:

```typescript
import { defineConfig } from 'vite';
import { chispaHtmlPlugin } from 'chispa/vite-plugin';

export default defineConfig({
	plugins: [chispaHtmlPlugin()],
});
```

This lets you import `.html` files directly from your `.ts` files.

## Core Concepts

### 1. Signals

State in Chispa is managed through signals.

- **`signal(initialValue)`**: Creates a writable signal.
- **`computed(fn)`**: Creates a read-only signal derived from other signals.
- **`effect(fn)`**: Runs `fn` and re-runs it whenever any of the signals it reads changes.
- **`.get()`**: Returns the current value (and registers the dependency when called inside a reactive context).
- **`.peek()`**: Returns the current value without registering the dependency. Unlike `.get()`, it can be called while a component is being created.
- **`.set(value)`** / **`.update(fn)`**: Updates the value of a writable signal. Writing the value it already holds is not a change (see [Equality](#equality)).
- **`.notify()`**: Marks the dependents of a writable signal as pending without changing its value, for a value mutated in place.

```typescript
import { signal, computed, effect } from 'chispa';

const count = signal(0);
const doubleCount = computed(() => count.get() * 2);

effect(() => console.log('double:', doubleCount.get())); // double: 0

count.update((v) => v + 1);
console.log(count.get()); // 1 — writable signals update immediately
console.log(doubleCount.get()); // 0 — computed signals and effects refresh on the next tick
// ...a moment later the effect runs again: double: 2
```

Propagation to `computed` signals, effects and the DOM is asynchronous and batched; see [Update model](#update-model-asynchronous-batched-refresh).

#### Equality

A write only counts when the value changes. `set` and `update` compare the new value with the current one using `Object.is`, and a `computed` does the same with its result, so nothing is re-evaluated for a value that stayed the same.

Objects and arrays are compared by identity, so a value mutated in place is still the same value. Replace it, or call `notify()` after mutating it:

```typescript
const list = signal<Item[]>([]);

list.update((v) => [...v, item]); // a new array: notifies

list.get().push(item);
list.set(list.get()); // the same array: nothing happens
list.notify(); // notifies without changing the value
```

#### Dependency tracking

The dependencies of a `computed` (and of an `effect`, and of the reactive functions you pass in bindings, which are `computed` internally) are not declared: they are **collected on every evaluation** from the signals read with `.get()`. Only those signals can trigger the next re-evaluation.

The important consequence is that **a `computed` whose evaluation reads no signal will never be re-evaluated**: there is nothing to subscribe to. The typical case is delegating to something that does not exist yet at mount time:

```typescript
// ❌ While `sibling.current` is null the computed reads no signal and is left
//    "dead": even after the sibling mounts and `invalid` changes, `hasError`
//    keeps returning false.
const sibling: { current: { invalid: Signal<boolean> } | null } = { current: null };
const hasError = computed(() => (sibling.current ? sibling.current.invalid.get() : false));

// ✅ Model the late reference as a signal. The first evaluation already reads
//    `siblingRef`, so assigning it re-evaluates the computed, which from then on
//    is also subscribed to `invalid`.
const siblingRef = signal<{ invalid: Signal<boolean> } | null>(null);
const hasError = computed(() => siblingRef.get()?.invalid.get() ?? false);
```

Rule of thumb: anything that can change and must be reflected in a `computed` has to be a signal read inside it — including on the first evaluation.

Because a reactivity that read no signal can never run again, Chispa warns as soon as it creates one (a `computed`, an `effect` or a function-valued binding) whose first evaluation registered no dependency:

```
[chispa] computed did not read any signal on its first evaluation, so it will never re-run: () => sibling.current ? sibling.current.invalid.get() : false. If it must react to state, read the signals it depends on unconditionally (also on the first run); if the value is constant, pass it directly instead of a function.
```

The warning also flags constant functions such as `inner: () => 'Hello'` or `classes: { active: () => true }`: they create a reactivity that will never fire, so pass the value itself (`inner: 'Hello'`). Only the first evaluation is checked; a reactivity that stops reading signals on a later run is left alone. The warning is controlled by `ChispaDebugConfig.enableInertReactivityWarnings`, off by default and turned on by `enableDebugging()` (see [Debugging](#debugging-chispadebugconfig)).

### 2. Components

Components are defined with the `component` function. A component is a function that receives `props` and returns a node structure (usually built from a template).

```typescript
import { component } from 'chispa';
import tpl from './my-component.html';

export const MyComponent = component(() => {
	return tpl.fragment({
		// ... props and bindings
	});
});
```

A component can return anything `appendChild` takes: a node, a text, another component, a list, a function or a signal for content that changes, or an array of them. The nodes of an array are mounted one after another in the parent, with no element around them.

### 3. HTML templates and `data-cb`

Chispa separates structure (HTML) from logic (TS). In your HTML files you use the `data-cb` attribute (Callback Data) to mark the elements you need to control from your code.

**my-component.html**

```html
<div>
	<span data-cb="my-text">Initial text</span>
	<button data-cb="my-button">Click me</button>
</div>
```

The compiler generates a `tpl` object where every `data-cb` becomes a builder function (camelCase).

- `data-cb="my-text"` -> `tpl.myText(...)`
- `data-cb="my-button"` -> `tpl.myButton(...)`

The attribute itself is not rendered, unless you ask for it to select elements in tests (see [Selecting by `data-cb`](#selecting-by-data-cb)).

### The `tpl.fragment` builder

Every compiled HTML file includes a special builder called `fragment`. It represents **the whole content** of the HTML file.

It is the standard, recommended way to create a component's entry point. Using `fragment` guarantees that the full content of the HTML file is rendered.

```typescript
export const MyComponent = component(() => {
	return tpl.fragment({
		myText: { inner: 'Hello' },
		myButton: { onclick: () => console.log('Click!') },
	});
});
```

Unless you need to render only a specific part of the template — because you are building a sub-component or for some other technical reason — you should always return `tpl.fragment(...)`.

## Usage Guide

### Property bindings

You can bind signals or static values to the properties of DOM elements.

- **`inner`**: Controls the content (text or children).
- **`style`**: Object with CSS styles.
- **`classes`**: Switches classes on and off: `{ active: isActiveSignal }`. Use it when the class names are fixed.
- **`addClass`**: Adds one or more classes (`'a b'` or `['a', 'b']`), optionally reactive; when the value changes, the classes it added before are removed. Use it when the name of the class varies (`() => 'size-' + size.get()`).
- **Events**: `onclick`, `oninput`, etc.

Both keep the classes of the `class` attribute in the template. Do not put the same class in both, as each would undo the other.

```typescript
tpl.card({
	addClass: () => 'card-' + size.get(), // card-small, card-large…: the name varies
	classes: { selected: isSelected }, // a fixed name, switched on and off
});
```

```typescript
import { component, computed, signal } from 'chispa';
import tpl from './counter.html';

export const Counter = component(() => {
	const count = signal(0);

	return tpl.fragment({
		myText: {
			inner: count, // Direct signal binding
			style: {
				color: computed(() => (count.get() > 5 ? 'red' : 'black')),
			},
		},
		myButton: {
			onclick: () => count.update((v) => v + 1),
		},
	});
});
```

### Lists (`componentList`)

To render dynamic lists, use `componentList`.

```typescript
import { componentList } from 'chispa';

// List definition
const MyList = componentList<ItemType>(
	// Factory function: creates each item
	(itemSignal, indexSignal, listSignal) => {
		return tpl.listItem({
			nodes: {
				itemName: { inner: () => itemSignal.get().name },
			},
		});
	},
	// Key function: a different value for each item
	(item) => item.id
);

// Usage in a parent component
const items = signal([
	{ id: 1, name: 'A' },
	{ id: 2, name: 'B' },
]);
// ...
return tpl.container({
	inner: MyList(items),
});
```

#### Items of several nodes

An item does not have to be a single element. Its factory can return an array, and a function or a signal in that array is content that changes: what it shows stays next to the rest of the item, moves with it when the list is reordered and is removed with it. For example, a table row that unfolds another row under it:

```typescript
const Orders = componentList<Order>(
	(order) => {
		const open = signal(false);
		const row = tpl.orderRow({
			nodes: {
				customer: { inner: () => order.get().customer },
				toggleBtn: { onclick: () => open.update((v) => !v) },
			},
		});
		const details = () => (open.get() ? tpl.detailsRow({ nodes: { notes: { inner: () => order.get().notes } } }) : null);

		return [row, details];
	},
	(order) => order.id
);
```

### Nested node references (`nodes`)

If an element with `data-cb` contains other `data-cb` elements (descendants), you can reach them through the `nodes` property.

**HTML**

```html
<div data-cb="card">
	<h1 data-cb="title"></h1>
	<p data-cb="content"></p>
</div>
```

**TS**

```typescript
tpl.card({
	nodes: {
		title: { inner: 'Hello World' },
		content: { inner: 'Description...' },
	},
});
```

A nested `data-cb` can also be bound directly in the `fragment` object (or in any ancestor) without following the HTML nesting. Chispa looks up the binding of each `data-cb` starting at its parent's `nodes` and walking up through the ancestors to the `fragment`:

```typescript
// Equivalent to the previous example
tpl.fragment({
	card: {},
	title: { inner: 'Hello World' },
	content: { inner: 'Description...' },
});
```

### Unbound `data-cb`

If a `data-cb` has no binding at any level, **the element is not rendered**: its place is left empty. Since the symptom (a node that simply does not show up) is easy to mistake for other problems, Chispa logs a console warning when it finds a `data-cb` that appears in no bindings object:

```
[chispa] data-cb 'timeline' has no binding, so it will not be rendered. Bind it (e.g. `timeline: {}`) or set it to null explicitly to omit it on purpose.
```

- To render the element exactly as it is in the HTML, bind it to an empty object: `timeline: {}`.
- If the omission is intentional (you do not want that element in this instance), declare it explicitly: `timeline: null`. The warning is only emitted when the key is not declared at any level; an explicit `null`/`undefined` value is treated as a decision and does not warn.
- The warning is controlled by `ChispaDebugConfig.enableMissingBindingWarnings`, off by default and turned on by `enableDebugging()` (see [Debugging](#debugging-chispadebugconfig)):

```typescript
import { enableDebugging } from 'chispa';

if (import.meta.env.DEV) enableDebugging();
```

### Real node reference (`_ref`)

If you need direct access to the DOM element (for example, to use an external library or to focus an input), use the `_ref` property. The function runs as soon as the node is created.

```typescript
tpl.myInput({
	_ref: (el) => {
		console.log('Node created:', el);
		el.focus();
	},
});
```

### Controlled inputs

Chispa provides a `bindControlledInput` utility to handle inputs in a controlled way, allowing real-time transformations and validations.

```typescript
import { component, signal, bindControlledInput } from 'chispa';
import tpl from './my-form.html';

export const MyForm = component(() => {
	const name = signal('');

	return tpl.nameInput({
		_ref: (el) => {
			bindControlledInput(el, name, {
				// Transforms the value before storing it (e.g. force uppercase)
				transform: (val) => val.toUpperCase(),
				// Validates the value. If it returns false, the change is reverted.
				validate: (val) => val.length <= 10,
			});
		},
	});
});
```

## Update model: asynchronous batched refresh

Writing to a signal (`set`/`update`) **does not update the DOM synchronously**. What happens is:

1. The writable signal stores the new value immediately (`signal.get()` already returns it).
2. The `computed` signals, `effect`s and bindings that depend on it are marked as pending.
3. **A single refresh** is scheduled for the next turn of the task queue (`setTimeout(0)`). In that refresh every pending item is re-evaluated in cascade, including those that get marked during the refresh itself. The pending `computed` signals go first, so an effect or a binding always reads them up to date.

This way, several writes in the same tick (for example, inside an `onclick`) are applied to the DOM only once, and effects do not run with intermediate states. Note that until that refresh, `computed` signals also return their previous value.

Practical consequences:

- **In event handlers**, do not read the DOM or a `computed` right after writing a signal expecting to see the new state; derive that state with another `computed`/`effect`, or read it from the writable signal itself.
- **In unit tests** (vitest + jsdom) wait for the next tick before asserting on the DOM. With fake timers: `await vi.runOnlyPendingTimersAsync()`; with real timers: `await new Promise((r) => setTimeout(r, 0))`.
- **In E2E tests** (Playwright, Cypress…) use retrying assertions (`await expect(locator).toHaveText(...)`, `cy.get(...).should(...)`) instead of reading the DOM immediately after a `click()`.

```typescript
// vitest
count.update((v) => v + 1);
expect(span.textContent).toBe('0'); // not refreshed yet
await vi.runOnlyPendingTimersAsync();
expect(span.textContent).toBe('1');
```

As a guard against runaway cascades (reactivities that keep marking each other endlessly), a refresh is aborted with a console warning after `ChispaConfig.maxScheduleIterations` iterations (100 by default).

## Dependency injection (`provide` / `inject`)

Chispa ships a very simple service container to share state and logic between components without passing them through props.

```typescript
import { inject, provide, InjectionToken, signal } from 'chispa';

class CartService {
	items = signal<Item[]>([]);
}

// In any component or service: created on first use, reused afterwards
const cart = inject(CartService);

// For values that are not classes, use an InjectionToken and register it with provide()
const API_URL = new InjectionToken<string>('API_URL');
provide(API_URL, () => 'https://api.example.com'); // before the first inject(API_URL)
const url = inject(API_URL);
```

- **`inject(token)`** returns the singleton associated with the token; if it does not exist yet, it is created (with `new Token()` or with the factory registered through `provide`). Reactivities created in the service constructor are **not** disposed when the component that performed the first `inject` unmounts.
- **`provide(token, factory)`** registers how to build a token. It must be called before the first `inject` of that token (usually in `main.ts`); if the singleton already exists, it throws.
- **`inject(token, { local: true })`** creates a fresh, non-cached instance bound to the component being mounted: its effects are disposed together with it.
- **`resetServices()`** clears the container. Meant for test isolation.

### Scope: the container is global

`provide`/`inject` **have no per-subtree scope**: there is a single container for the whole application and a token always resolves to the same singleton, regardless of which component calls `inject`. It works well for application services (API, session, notifications…), but not for "a different context per instance of a parent component".

To share state within a subtree (a form and its fields, a panel and its sections, a row and its cells…), pass the context explicitly as a prop. It is more explicit, it types without tricks and every parent instance gets its own:

```typescript
// form-context.ts
export interface FormCtx {
	errors: Signal<Record<string, string>>;
	setError: (field: string, message: string | null) => void;
}

export function createFormCtx(): FormCtx {
	const errors = signal<Record<string, string>>({});
	return {
		errors,
		setError: (field, message) =>
			errors.update((prev) => {
				const next = { ...prev };
				if (message) next[field] = message;
				else delete next[field];
				return next;
			}),
	};
}

// form.ts — the parent creates the context and hands it out
export const Form = component(() => {
	const ctx = createFormCtx();
	return tpl.fragment({
		nameField: Field({ ctx, name: 'name' }),
		emailField: Field({ ctx, name: 'email' }),
	});
});

// field.ts — children receive it through props
export const Field = component<{ ctx: FormCtx; name: string }>(({ ctx, name }) =>
	tpl.fragment({
		error: { inner: () => ctx.errors.get()[name] ?? '' },
	})
);
```

Create the context inside the parent component's function (as in the example): every reactivity created there is bound to its lifecycle and released when it unmounts. If you prefer to model it as a class, `inject(FormCtx, { local: true })` in the parent gives you a fresh instance with the same lifecycle, which you likewise hand out through props.

## Translations (`i18n`)

Templates are written in the source language and marked where they need translating. The compiler turns each mark into a reactive text node or attribute, so switching language updates every translated node in place.

### Marking templates

| Marker                                      | Translates                                                                 | Key                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `data-i18n`                                 | the first non-blank text node of the element (`data-i18n-0`)               | the text, with its whitespace normalized                   |
| `data-i18n="home.title"`                    | the same; with child elements, the whole content as a [message](#messages) | `home.title`; the text is shown until a translation exists |
| `data-i18n-1`, `data-i18n-2`…               | the n-th non-blank text node, counting from 0                              | as above                                                   |
| `data-i18n-placeholder`, `data-i18n-title`… | that attribute                                                             | its value, or the value of the marker                      |

```html
<h1 data-i18n>Inicio</h1>
<p data-i18n-0 data-i18n-1>Hola <b>mundo</b> adiós</p>
<input data-cb="name" placeholder="Escribe tu nombre..." data-i18n-placeholder />
<button data-cb="save" data-i18n="actions.save"><i class="icon-save"></i> Guardar</button>
```

- A mark translates a text node, not the content of the element: child elements are left alone, and the whitespace around the text is kept so that `Hola` and `<b>mundo</b>` never get glued together. A missing translation shows the source text.
- On a `data-cb` element `inner` replaces the translated content as usual, and a translated attribute is skipped when TypeScript binds the same property: an explicit binding always wins.
- Compile errors: a text mark on an element without text (use `data-i18n-<attribute>`), an index beyond the text nodes, a mark for an attribute the element does not have, and text with letters left unmarked next to translated text (`<p data-i18n>Hola <b>mundo</b> adiós</p>`: add `data-i18n-1` or wrap it in its own element).
- Text nodes are translated one by one. A sentence that has to be reordered around its child elements is translated as a message instead.

#### Messages

With a key, on an element with child elements and without `data-i18n-<n>` next to it, `data-i18n` translates the whole content of the element as one message in which the child elements are numbered in order, `<0/>`, `<1/>`…, so that a translation can reorder the sentence around them. The children themselves are kept as they are: a word inside the sentence is translated with its own marker.

```html
<li data-i18n="rules.trio">Un <b data-i18n>trío</b> vale <span data-cb="points">0</span> puntos <i class="icon-dice"></i></li>
```

The source of that message is `Un <0/> vale <1/> puntos <2/>`, and a translation can take one of two forms:

```typescript
registerTranslations('en', {
	// With marks: the content is rebuilt from the translation, every child named once
	rules: { trio: '<2/> A <0/> is worth <1/> points' },
	trío: 'triple', // the <b> translates its own text
	// Without marks: replaces the only text with letters, the children stay where they are
	actions: { save: 'Save' }, // `<i class="icon-save"></i> Save`
});
```

- With marks, the children are moved, not rebuilt: their bindings, events and reactive content keep working.
- Without marks, the translation replaces the only text with letters of the source, so a catalog written before messages existed keeps working. It does not fit a source with several texts.
- A translation that does not fit (a child missing, repeated or out of range, or a translation without marks for a source with several texts) shows the source and, with `enableMissingTranslationWarnings`, is reported once together with the numbered source. The warning of a missing translation also shows it, so that the numbers can be read from the console.

### Catalogs and TypeScript

```typescript
import { component, lang, registerTranslations, signal, t, translate } from 'chispa';
import tpl from './greeting.html';

registerTranslations('en', {
	Inicio: 'Home',
	'Escribe tu nombre...': 'Type your name...',
	actions: { save: 'Save' }, // registers `actions.save`
	greeting: 'Hello, {name}',
});
lang.set('en'); // every translated text and attribute updates on the next tick

export const Greeting = component(() => {
	const name = signal('Ana');
	return tpl.fragment({
		title: { inner: t('greeting', { name }) },
		saveBtn: { onclick: () => alert(translate('Guardado')) },
	});
});
```

- **`lang`** is a writable signal with the current language, initially the `lang` attribute of `<html>` (`'en'` when empty).
- **`registerTranslations(locale, catalog)`** can be called at any time and more than once per language. Nested objects flatten into dotted keys; a key that contains dots itself is kept literally. To load one language at a time, `import()` its JSON, register it and set `lang`.
- **`t(key, params?)`** returns a `Signal<string>` re-evaluated when the language, the catalogs or a signal in `params` change. **`translate(key, params?)`** returns a plain string for handlers and effects; it reads `lang`, so inside a `computed` it is tracked, and in a component factory (where signals cannot be read) `t()` is the one to use. Both fill `{name}` placeholders from values, signals or functions.
- **`resetTranslations()`** drops every catalog, for test isolation. With `ChispaDebugConfig.enableMissingTranslationWarnings` (on with `enableDebugging()`) a key missing from the catalog of the current language is reported once.

## Debugging (`ChispaDebugConfig`)

All development diagnostics are **off by default**, so a production bundle never logs anything unless asked to. The recommended way to turn them on is a single call at application start, guarded by your bundler's development flag so that production builds drop it entirely (Chispa itself does not detect the environment):

```typescript
import { enableDebugging } from 'chispa';

if (import.meta.env.DEV) enableDebugging();
```

`enableDebugging()` enables the warnings that are reliable in any application (`enableMissingBindingWarnings`, `enableInertReactivityWarnings`, `enableMissingTranslationWarnings` and `enableDuplicateKeyWarnings`) and keeps the `data-cb` attributes in the DOM (`enableDataCbAttributes`). The noisier diagnostics stay off unless you pass them explicitly, e.g. `enableDebugging({ enableMountLogging: true })`. In particular `enableReactivityWarnings` reports every reactivity created outside a component, which by design includes the effects that services obtained with `inject` set up in their constructors.

For finer control, `ChispaDebugConfig` is a mutable object that can be changed at any time:

| Property                           | Default | Effect                                                                                                                                                                                                                    |
| ---------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enableMissingBindingWarnings`     | `false` | Warns when a `data-cb` has no binding at any level and is therefore not rendered. Enabled by `enableDebugging()`. See [Unbound `data-cb`](#unbound-data-cb).                                                              |
| `enableInertReactivityWarnings`    | `false` | Warns when a `computed`, `effect` or function-valued binding reads no signal on its first evaluation and will therefore never re-run. Enabled by `enableDebugging()`. See [Dependency tracking](#dependency-tracking).    |
| `enableReactivityWarnings`         | `false` | Warns when a reactivity (`computed`, `effect`, binding) is created outside of any component or reactive scope; useful to find subscriptions that will never be released.                                                  |
| `enableMountLogging`               | `false` | Logs every component mount and unmount to the console, together with the component instance (nodes, key, props), to follow the lifecycle of a tree.                                                                       |
| `enableMissingTranslationWarnings` | `false` | Warns once per key and language when the catalog of the current language has no (non-empty) value for a key, so the source text is shown instead. Enabled by `enableDebugging()`. See [Translations](#translations-i18n). |
| `enableDataCbAttributes`           | `false` | Keeps the `data-cb` attribute of the template on the rendered elements. Enabled by `enableDebugging()`. See [Selecting by `data-cb`](#selecting-by-data-cb).                                                              |
| `enableDuplicateKeyWarnings`       | `false` | Warns, on every change of the list, when the key function of a `componentList` returns the same key for two items: only the first one is shown. Enabled by `enableDebugging()`.                                           |

### Selecting by `data-cb`

`data-cb` is a compile-time marker, so by default it does not reach the DOM. With `enableDataCbAttributes` every element built from a `data-cb` keeps the attribute exactly as written in the template, which gives tests and screenshot scripts a selector that does not depend on classes or texts.

## API Reference

### `component<TProps>(factoryFn)`

Creates a component. `factoryFn` receives `props` (typically signals) and returns its content: a node or a template fragment, or anything else `appendChild` takes (several nodes as an array, content that changes as a function or a signal).

### `signal(value)` / `computed(fn)`

Reactivity primitives. A writable signal has `set`, `update` and `notify`; see [Signals](#1-signals). Type guards: `isSignal(value)` and `isWritableSignal(signal)`.

### `componentList<T>(itemFactory, keyFn)`

Creates an optimized list component. Returns a function that accepts a `WritableSignal<T[]>`. `itemFactory` returns the content of an item, as the factory of a component does: see [Items of several nodes](#items-of-several-nodes).

### `mountRoot(component, mountPoint)`

Mounts the application. Empties `mountPoint` (so it can hold a static placeholder until the app takes over), mounts `component` inside it and returns the component; call its `unmount()` to tear the application down. Mounting a root never discards updates already scheduled by other roots or by module-level effects.

```typescript
import { mountRoot } from 'chispa';
import { App } from './app';

const app = mountRoot(App(), document.getElementById('app')!);
// Later, e.g. from a test or when the host page removes the widget:
app.unmount();
```

### `appendChild(parent, child)`

Inserts `child` (a node, text, component, array, signal or function) into `parent` without emptying it. Use it to mount components by hand next to existing content; for the application entry point prefer `mountRoot`.

```typescript
import { appendChild } from 'chispa';
import { Widget } from './widget';

appendChild(document.querySelector('#sidebar')!, Widget());
```

### `bindControlledInput(element, signal, options?)`

Binds an input or textarea to a signal in a controlled way. Supports `transform` and `validate` functions.

### `inject(token, options?)` / `provide(token, factory)` / `InjectionToken` / `resetServices()`

Global service container. See [Dependency injection](#dependency-injection-provide--inject).

### `lang` / `registerTranslations(locale, catalog)` / `t(key, params?)` / `translate(key, params?)` / `resetTranslations()`

Translations: the current-language signal, catalog registration and the reactive and plain message lookups. See [Translations](#translations-i18n).

### `ChispaDebugConfig` / `enableDebugging(overrides?)`

Engine development diagnostics, all off by default; `enableDebugging()` turns on the reliable ones in a single call. See [Debugging](#debugging-chispadebugconfig).

### `ChispaConfig`

Engine settings, mutable like `ChispaDebugConfig`. Its only field is `maxScheduleIterations` (100 by default): the number of passes a refresh may run before it is aborted as a runaway cascade (see [Update model](#update-model-asynchronous-batched-refresh)). Set it before mounting; raising it is only warranted when a legitimate cascade needs more passes.

```typescript
import { ChispaConfig } from 'chispa';

ChispaConfig.maxScheduleIterations = 200;
```

### Internal exports

`getItem`, `getValidProps`, `setAttributes`, `setProps`, `i18nText`, `i18nAttr` and `i18nMessage` are exported because the code generated by the HTML compiler imports them. They are **not** part of the stable public API: they ship in lockstep with the compiler and may change in minor versions. Build on `component`, `mountRoot`, `appendChild`, the template builders and the primitives above instead.
