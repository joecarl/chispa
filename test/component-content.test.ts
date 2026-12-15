/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { component, componentList, onUnmount, signal, computed, appendChild } from '../src';

const el = (tag: string, text = '') => {
	const node = document.createElement(tag);
	node.textContent = text;
	return node;
};
const flush = () => vi.runOnlyPendingTimersAsync();

// A container with a node before and another after what is mounted in it
const mountBetween = (comp: { mount(container: Node, anchor: Node | null): void }) => {
	const container = el('div');
	container.append(el('header', '<'), el('footer', '>'));
	document.body.appendChild(container);
	comp.mount(container, container.lastChild);
	return container;
};
const texts = (container: Element) => Array.from(container.children).map((c) => c.textContent);

describe('What a component returns', () => {
	beforeEach(() => {
		document.body.innerHTML = '';
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('mounts an array of nodes, texts and numbers in order, and removes them all', () => {
		const comp = component(() => [el('p', 'a'), 'text', 7, null, el('p', 'b')])();
		const container = mountBetween(comp);

		expect(container.textContent).toBe('<atext7b>');
		expect(comp.nodes).toHaveLength(4);

		comp.unmount();
		expect(container.textContent).toBe('<>');
		expect(container.childNodes).toHaveLength(2);
	});

	it('mounts a text, a number and nothing', () => {
		const container = el('div');
		component(() => 'hello')().mount(container);
		component(() => 0)().mount(container);
		const nothing = component(() => null)();
		nothing.mount(container);

		expect(container.textContent).toBe('hello0');
		expect(nothing.nodes).toBeNull();
	});

	it('shows nothing for `undefined`, `true` and `false`, wherever they are given', () => {
		for (const value of [undefined, true, false] as any[]) {
			// In an array, as what a component returns, as a reactive value and next to a reactive part
			const comp = component(() => [value, component(() => value)(), () => value, () => [el('p', 'a'), value, () => 'b']])();
			const container = mountBetween(comp);
			expect(container.textContent).toBe('<ab>');

			comp.unmount();
			expect(container.childNodes).toHaveLength(2);
		}
	});

	it('keeps a reactive part of an array up to date, between its neighbours', async () => {
		const open = signal(false);
		const comp = component(() => [el('p', 'a'), () => (open.get() ? [el('p', 'x'), el('p', 'y')] : null), el('p', 'b')])();
		const container = mountBetween(comp);
		expect(texts(container)).toEqual(['<', 'a', 'b', '>']);

		open.set(true);
		await flush();
		expect(texts(container)).toEqual(['<', 'a', 'x', 'y', 'b', '>']);
		// `nodes` follows what it shows now, not what it was mounted with
		expect(comp.nodes!.filter((node) => node instanceof Element).map((node) => node.textContent)).toEqual(['a', 'x', 'y', 'b']);

		open.set(false);
		await flush();
		expect(texts(container)).toEqual(['<', 'a', 'b', '>']);

		open.set(true);
		await flush();
		comp.unmount();
		expect(texts(container)).toEqual(['<', '>']);
		expect(container.childNodes).toHaveLength(2);
	});

	it('takes a reactive value alone: a function, a signal or a computed', async () => {
		const which = signal<'one' | 'two' | null>('one');
		const text = signal('first');
		const byFunction = component(() => () => (which.get() ? el('p', which.get()!) : null))();
		const bySignal = component(() => text)();
		const byComputed = component(() => computed(() => [el('b', text.get()), el('i', text.get())]))();

		const container = el('div');
		container.append(el('header', '<'));
		document.body.appendChild(container);
		for (const comp of [byFunction, bySignal, byComputed]) comp.mount(container);
		container.append(el('footer', '>'));
		expect(container.textContent).toBe('<onefirstfirstfirst>');

		which.set('two');
		text.set('second');
		await flush();
		expect(container.textContent).toBe('<twosecondsecondsecond>');

		// From nothing to something, with other components after it
		which.set(null);
		await flush();
		expect(container.textContent).toBe('<secondsecondsecond>');
		which.set('one');
		await flush();
		expect(container.textContent).toBe('<onesecondsecondsecond>');

		for (const comp of [byFunction, bySignal, byComputed]) comp.unmount();
		expect(container.textContent).toBe('<>');
		expect(container.childNodes).toHaveLength(2);
	});

	it('updates the text of a reactive child in place, and removes it when the value is no longer a text', async () => {
		const value = signal<string | number | Node | null>('one');
		const div = el('div');
		appendChild(div, value);
		const node = div.firstChild;
		expect(div.textContent).toBe('one');

		// De un texto a otro, o a un número, se reutiliza el mismo nodo
		value.set('two');
		await flush();
		expect(div.firstChild).toBe(node);
		expect(div.textContent).toBe('two');
		value.set(3);
		await flush();
		expect(div.firstChild).toBe(node);
		expect(div.textContent).toBe('3');

		// A nada, a otro contenido y de vuelta a un texto
		value.set(null);
		await flush();
		expect(div.textContent).toBe('');
		expect(div.childNodes).toHaveLength(1);
		value.set(el('p', 'node'));
		await flush();
		expect(div.innerHTML).toBe('<p>node</p>');
		value.set('back');
		await flush();
		expect(div.innerHTML).toBe('back');
		expect(div.childNodes).toHaveLength(1);
	});

	it('mounts the components and lists it returns, and unmounts them with it', async () => {
		const childUnmountSpy = vi.fn();
		const itemUnmountSpy = vi.fn();
		const Child = component(() => {
			onUnmount(childUnmountSpy);
			return el('p', 'child');
		});
		const ItemList = componentList<{ id: string }>(
			(item, index, list, props, key) => {
				onUnmount(itemUnmountSpy);
				return el('p', key);
			},
			(item) => item.id
		);
		const items = signal([{ id: 'a' }]);

		// The list first: its items come and go at the very start of the component
		const comp = component(() => [ItemList(items), Child(), [el('p', 'nested'), Child()]])();
		const container = mountBetween(comp);
		expect(texts(container)).toEqual(['<', 'a', 'child', 'nested', 'child', '>']);

		items.set([{ id: 'b' }, { id: 'a' }, { id: 'c' }]);
		await flush();
		expect(texts(container)).toEqual(['<', 'b', 'a', 'c', 'child', 'nested', 'child', '>']);

		items.set([]);
		await flush();
		expect(texts(container)).toEqual(['<', 'child', 'nested', 'child', '>']);
		expect(itemUnmountSpy).toHaveBeenCalledTimes(3);

		items.set([{ id: 'z' }]);
		await flush();
		expect(texts(container)).toEqual(['<', 'z', 'child', 'nested', 'child', '>']);

		comp.unmount();
		expect(childUnmountSpy).toHaveBeenCalledTimes(2);
		expect(itemUnmountSpy).toHaveBeenCalledTimes(4);
		expect(texts(container)).toEqual(['<', '>']);
		expect(container.childNodes).toHaveLength(2);
	});

	it('returns a single component, which may itself return several nodes', async () => {
		const open = signal(false);
		const Inner = component(() => [() => (open.get() ? el('p', 'extra') : null), el('p', 'inner')]);
		const comp = component(() => Inner())();
		const container = mountBetween(comp);
		expect(texts(container)).toEqual(['<', 'inner', '>']);

		open.set(true);
		await flush();
		expect(texts(container)).toEqual(['<', 'extra', 'inner', '>']);

		comp.unmount();
		expect(container.childNodes).toHaveLength(2);
	});

	it('updates the reactive children and the lists at the top level of a fragment, as `tpl.fragment` builds them', async () => {
		const title = signal<string | null>(null);
		const items = signal<{ id: string }[]>([]);
		const ItemList = componentList<{ id: string }>(
			(item, index, list, props, key) => el('li', key),
			(item) => item.id
		);

		const comp = component(() => {
			const fragment = document.createDocumentFragment();
			appendChild(fragment, () => (title.get() ? el('h1', title.get()!) : null));
			appendChild(fragment, ItemList(items));
			appendChild(fragment, el('p', 'end'));
			return fragment;
		})();
		const container = mountBetween(comp);
		expect(texts(container)).toEqual(['<', 'end', '>']);

		title.set('Title');
		items.set([{ id: 'a' }, { id: 'b' }]);
		await flush();
		expect(texts(container)).toEqual(['<', 'Title', 'a', 'b', 'end', '>']);

		title.set('Other');
		items.set([{ id: 'b' }, { id: 'c' }, { id: 'a' }]);
		await flush();
		expect(texts(container)).toEqual(['<', 'Other', 'b', 'c', 'a', 'end', '>']);

		comp.unmount();
		expect(container.childNodes).toHaveLength(2);
	});

	it('does not add nodes to an element: the start is only marked in a fragment', () => {
		const text = signal('x');
		const items = signal([{ id: 'a' }]);
		const ItemList = componentList<{ id: string }>(
			(item, index, list, props, key) => el('li', key),
			(item) => item.id
		);

		const div = el('div');
		appendChild(div, text);
		expect(div.childNodes).toHaveLength(1); // the anchor, which shows the text itself

		const ul = el('ul');
		const list = ItemList(items);
		list.mount(ul);
		expect(ul.childNodes).toHaveLength(2); // the item and the anchor
		list.unmount();
		expect(ul.childNodes).toHaveLength(0);
	});

	it('mounts the lists and the reactive values inside the array of a reactive child', async () => {
		const count = signal(1);
		const items = signal([{ id: 'a' }]);
		const itemUnmountSpy = vi.fn();
		const ItemList = componentList<{ id: string }>(
			(item, index, list, props, key) => {
				onUnmount(itemUnmountSpy);
				return el('li', key);
			},
			(item) => item.id
		);

		const shown = signal(true);
		const comp = component(() => {
			const div = el('div');
			appendChild(div, () => (shown.get() ? [el('h2', 'title'), ItemList(items), [() => el('b', `${count.get()}`)]] : 'hidden'));
			return div;
		})();
		const container = mountBetween(comp);
		expect(container.textContent).toBe('<titlea1>');

		items.set([{ id: 'b' }, { id: 'a' }]);
		count.set(2);
		await flush();
		expect(container.textContent).toBe('<titleba2>');

		shown.set(false);
		await flush();
		expect(container.textContent).toBe('<hidden>');
		expect(itemUnmountSpy).toHaveBeenCalledTimes(2);
	});
});

describe('List items of several nodes', () => {
	beforeEach(() => {
		document.body.innerHTML = '';
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	// A table whose rows unfold two more rows under them
	const table = (itemFactory: (key: string, open: () => boolean) => any) => {
		const items = signal<{ id: string }[]>([]);
		const unfolded = signal(new Set<string>());
		const Rows = componentList<{ id: string }>(
			(item, index, list, props, key) => itemFactory(key, () => unfolded.get().has(key)),
			(item) => item.id
		);
		const tbody = el('tbody');
		const tableEl = el('table');
		tableEl.appendChild(tbody);
		document.body.appendChild(tableEl);
		const list = Rows(items);
		list.mount(tbody);

		const rows = () => Array.from(tbody.children).map((row) => row.textContent);
		const expected = (keys: string[]) => keys.flatMap((key) => (unfolded.get().has(key) ? [key, `${key}.1`, `${key}.2`] : [key]));
		const set = async (keys: string[], open?: string[]) => {
			items.set(keys.map((id) => ({ id })));
			if (open) unfolded.set(new Set(open));
			await flush();
			expect(rows()).toEqual(expected(keys));
		};
		return { tbody, list, rows, set };
	};
	const extra = (key: string) => [el('tr', `${key}.1`), el('tr', `${key}.2`)];

	it('unfolds and folds rows under an item', async () => {
		const { rows, set } = table((key, open) => [el('tr', key), computed(() => (open() ? extra(key) : []))]);

		await set(['a', 'b', 'c']);
		await set(['a', 'b', 'c'], ['b']);
		expect(rows()).toEqual(['a', 'b', 'b.1', 'b.2', 'c']);

		await set(['a', 'b', 'c'], ['a', 'c']);
		expect(rows()).toEqual(['a', 'a.1', 'a.2', 'b', 'c', 'c.1', 'c.2']);

		await set(['a', 'b', 'c'], []);
		expect(rows()).toEqual(['a', 'b', 'c']);
	});

	// prettier-ignore
	const perms = [
		['a', 'b', 'c'], ['a', 'c', 'b'], ['b', 'a', 'c'],
		['b', 'c', 'a'], ['c', 'a', 'b'], ['c', 'b', 'a'],
	];
	// prettier-ignore
	const steps = [
		['a', 'b', 'c'], ['x', 'b', 'a'], ['a', 'x', 'y', 'b'], ['y'],
		['z', 'y'], ['y', 'z'], [], ['a', 'b', 'c'],
	];
	const shapes: [string, (key: string, open: () => boolean) => any][] = [
		['the row and then its reactive rows', (key, open) => [el('tr', key), () => (open() ? extra(key) : [])]],
		[
			'a fragment with the row and its reactive rows',
			(key, open) => {
				const fragment = document.createDocumentFragment();
				appendChild(fragment, el('tr', key));
				appendChild(fragment, () => (open() ? extra(key) : null));
				return fragment;
			},
		],
		['a component that returns the row and its reactive rows', (key, open) => component(() => [el('tr', key), () => (open() ? extra(key) : [])])()],
		['one reactive value with every row', (key, open) => () => (open() ? [el('tr', key), ...extra(key)] : el('tr', key))],
		[
			'a nested list of rows',
			(key, open) => {
				const Sub = componentList<string>(
					(item, index, list, props, subKey) => el('tr', subKey),
					(id) => id
				);
				return Sub(computed(() => (open() ? [key, `${key}.1`, `${key}.2`] : [key])));
			},
		],
	];

	it.each(shapes)('moves, inserts and removes items made of %s', async (name, itemFactory) => {
		const { tbody, list, set } = table(itemFactory);

		for (const open of [[], ['b'], ['a', 'c'], ['a', 'b', 'c']]) {
			for (const from of perms) {
				for (const to of perms) {
					await set(from, open);
					await set(to);
				}
			}
		}
		for (const step of steps) await set(step, ['a', 'y', 'z']);
		// Folding and moving in the same update
		await set(['c', 'b', 'a'], ['b']);
		await set(['b', 'a', 'c'], ['c']);
		await set(['a'], ['a']);

		list.unmount();
		expect(tbody.childNodes).toHaveLength(0);
	});

	it('keeps an item that shows nothing yet in its place', async () => {
		const shown = signal(new Set<string>());
		const items = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
		const Rows = componentList<{ id: string }>(
			(item, index, list, props, key) => () => (shown.get().has(key) ? el('tr', key) : null),
			(item) => item.id
		);
		const tbody = el('tbody');
		Rows(items).mount(tbody);
		const rows = () => Array.from(tbody.children).map((row) => row.textContent);
		expect(rows()).toEqual([]);

		shown.set(new Set(['b']));
		await flush();
		expect(rows()).toEqual(['b']);

		items.set([{ id: 'c' }, { id: 'b' }, { id: 'a' }]);
		await flush();
		shown.set(new Set(['a', 'b', 'c']));
		await flush();
		expect(rows()).toEqual(['c', 'b', 'a']);

		items.set([{ id: 'a' }, { id: 'c' }]);
		await flush();
		expect(rows()).toEqual(['a', 'c']);
	});

	it('unmounts what the reactive rows of an item show: when folded, when the item leaves and with the list', async () => {
		const unmounted: string[] = [];
		const Detail = component<{ key: string }>((props) => {
			onUnmount(() => unmounted.push(props.key));
			return el('tr', `${props.key}.detail`);
		});
		const items = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
		const unfolded = signal(new Set(['a', 'b', 'c']));
		const Rows = componentList<{ id: string }>(
			(item, index, list, props, key) => {
				// Of its own, so that the rows of an item are only rebuilt when it is the one folded or unfolded
				const open = computed(() => unfolded.get().has(key));
				return [el('tr', key), () => (open.get() ? Detail({ key }) : null)];
			},
			(item) => item.id
		);
		const tbody = el('tbody');
		const list = Rows(items);
		list.mount(tbody);
		const rows = () => Array.from(tbody.children).map((row) => row.textContent);
		expect(rows()).toEqual(['a', 'a.detail', 'b', 'b.detail', 'c', 'c.detail']);

		unfolded.set(new Set(['b', 'c']));
		await flush();
		expect(unmounted).toEqual(['a']);

		items.set([{ id: 'c' }, { id: 'a' }]);
		await flush();
		expect(unmounted).toEqual(['a', 'b']);
		expect(rows()).toEqual(['c', 'c.detail', 'a']);

		list.unmount();
		expect(unmounted).toEqual(['a', 'b', 'c']);
		expect(tbody.childNodes).toHaveLength(0);
	});

	it('keeps the start of an item whose first content, a list, is unmounted by hand', async () => {
		const Sub = componentList<string>(
			(item, index, list, props, key) => el('tr', key),
			(id) => id
		);
		const subs = new Map<string, { unmount(): void }>();
		const items = signal([{ id: 'a' }, { id: 'b' }]);
		const Rows = componentList<{ id: string }>(
			(item, index, list, props, key) => {
				const sub = Sub(signal([`${key}.1`, `${key}.2`]));
				subs.set(key, sub);
				return [sub, el('tr', key)];
			},
			(item) => item.id
		);
		const tbody = el('tbody');
		Rows(items).mount(tbody);
		const rows = () => Array.from(tbody.children).map((row) => row.textContent);
		expect(rows()).toEqual(['a.1', 'a.2', 'a', 'b.1', 'b.2', 'b']);

		// The next item is inserted before the first node of `b`, which has to be still there
		subs.get('b')!.unmount();
		items.set([{ id: 'a' }, { id: 'c' }, { id: 'b' }]);
		await flush();
		expect(rows()).toEqual(['a.1', 'a.2', 'a', 'c.1', 'c.2', 'c', 'b']);
	});
});
