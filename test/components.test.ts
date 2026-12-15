/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { component, onUnmount, componentList, signal, appendChild, ChispaDebugConfig } from '../src';

describe('Component Creation, Mounting, and Unmounting', () => {
	beforeEach(() => {
		document.body.innerHTML = '';
	});

	it('should create a component instance', () => {
		const MyComponent = component(() => {
			const div = document.createElement('div');
			div.textContent = 'Hello';
			return div;
		});

		const comp = MyComponent();
		expect(comp).toHaveProperty('mount');
		expect(comp).toHaveProperty('unmount');
		expect(comp.props).toBeNull();
	});

	it('should mount a component to a container', () => {
		const MyComponent = component(() => {
			const div = document.createElement('div');
			div.textContent = 'Mounted';
			return div;
		});

		const comp = MyComponent();
		const container = document.createElement('div');
		document.body.appendChild(container);

		comp.mount(container);

		expect(container.innerHTML).toContain('Mounted');
		expect((comp as any).nodes).toHaveLength(1);
		expect((comp as any).nodes![0].textContent).toBe('Mounted');
	});

	it('should unmount a component and remove from DOM', () => {
		const MyComponent = component(() => {
			const div = document.createElement('div');
			div.textContent = 'To Unmount';
			return div;
		});

		const comp = MyComponent();
		const container = document.createElement('div');
		document.body.appendChild(container);

		comp.mount(container);
		expect(container.innerHTML).toContain('To Unmount');

		comp.unmount();
		expect(container.innerHTML).toBe('');
		expect((comp as any).nodes).toBeNull();
		expect((comp as any).container).toBeNull();
	});

	it('should call onUnmount callback when unmounting', () => {
		const unmountSpy = vi.fn();

		const MyComponent = component(() => {
			onUnmount(unmountSpy);
			const div = document.createElement('div');
			div.textContent = 'Unmount Test';
			return div;
		});

		const comp = MyComponent();
		const container = document.createElement('div');
		document.body.appendChild(container);

		comp.mount(container);
		expect(unmountSpy).not.toHaveBeenCalled();

		comp.unmount();
		expect(unmountSpy).toHaveBeenCalledTimes(1);
	});

	it('should handle component with props', () => {
		const MyComponent = component<{ message: string }>((props) => {
			const div = document.createElement('div');
			div.textContent = props.message;
			return div;
		});

		const comp = MyComponent({ message: 'Props Test' });
		const container = document.createElement('div');
		document.body.appendChild(container);

		comp.mount(container);
		expect(container.innerHTML).toContain('Props Test');
	});

	it('should mount component with anchor', () => {
		const MyComponent = component(() => {
			const div = document.createElement('div');
			div.textContent = 'Anchored';
			return div;
		});

		const comp = MyComponent();
		const container = document.createElement('div');
		const anchor = document.createElement('span');
		container.appendChild(anchor);
		document.body.appendChild(container);

		comp.mount(container, anchor);
		expect(container.children[0].textContent).toBe('Anchored');
		expect(container.children[1]).toBe(anchor);
	});

	it('should unmount nested components when parent is unmounted', () => {
		const childUnmountSpy = vi.fn();
		const parentUnmountSpy = vi.fn();

		const ChildComponent = component(() => {
			onUnmount(childUnmountSpy);
			const div = document.createElement('div');
			div.textContent = 'Child';
			return div;
		});

		const ParentComponent = component(() => {
			onUnmount(parentUnmountSpy);
			const div = document.createElement('div');
			div.textContent = 'Parent';
			const child = ChildComponent();
			child.mount(div);
			return div;
		});

		const comp = ParentComponent();
		const container = document.createElement('div');
		document.body.appendChild(container);

		comp.mount(container);
		expect(container.innerHTML).toContain('Parent');
		expect(container.innerHTML).toContain('Child');
		expect(childUnmountSpy).not.toHaveBeenCalled();
		expect(parentUnmountSpy).not.toHaveBeenCalled();

		comp.unmount();
		expect(childUnmountSpy).toHaveBeenCalledTimes(1);
		expect(parentUnmountSpy).toHaveBeenCalledTimes(1);
		expect(container.innerHTML).toBe('');
	});

	it('should throw when mounting an already mounted component, but allow remounting after unmount', () => {
		const factory = vi.fn(() => {
			const div = document.createElement('div');
			div.textContent = 'Once';
			return div;
		});
		const MyComponent = component(factory);

		const comp = MyComponent();
		const container = document.createElement('div');
		document.body.appendChild(container);

		comp.mount(container);
		expect(() => comp.mount(container)).toThrow('Component is already mounted');
		expect(factory).toHaveBeenCalledTimes(1);
		expect(container.children.length).toBe(1);

		comp.unmount();
		expect(container.innerHTML).toBe('');

		comp.mount(container);
		expect(factory).toHaveBeenCalledTimes(2);
		expect(container.innerHTML).toContain('Once');
	});

	it('should throw when mounting an already mounted ComponentList', () => {
		const ItemList = componentList<{ id: string }>(
			(item) => {
				const div = document.createElement('div');
				appendChild(div, () => item.get().id);
				return div;
			},
			(item) => item.id
		);

		const container = document.createElement('div');
		document.body.appendChild(container);
		const list = ItemList(signal([{ id: 'a' }]));

		list.mount(container);
		expect(() => list.mount(container)).toThrow('ComponentList is already mounted');
		expect(container.children.length).toBe(1);

		list.unmount();
		expect(container.innerHTML).toBe('');
		list.mount(container);
		expect(container.children.length).toBe(1);
	});

	it('should restore the execution context when the factory throws, so signals keep working', async () => {
		vi.useFakeTimers();
		try {
			const container = document.createElement('div');
			document.body.appendChild(container);

			// A healthy component mounted before the failure
			const count = signal(0);
			const Counter = component(() => {
				const div = document.createElement('div');
				appendChild(div, () => 'count:' + count.get());
				return div;
			});
			Counter().mount(container);
			expect(container.textContent).toBe('count:0');

			const Broken = component(() => {
				throw new Error('boom');
			});
			const broken = Broken();
			expect(() => broken.mount(container)).toThrow('boom');
			expect(broken.nodes).toBeNull();
			expect(container.textContent).toBe('count:0');

			// Reading signals must not be blocked by a stale "createComponent" context...
			expect(() => count.get()).not.toThrow();

			// ...and the DOM mounted earlier must keep updating
			count.set(1);
			await vi.runOnlyPendingTimersAsync();
			expect(container.textContent).toBe('count:1');

			// Nor should the failed component remain as the current component context
			expect(() => onUnmount(() => {})).toThrow('onUnmount must be called within a component context');
		} finally {
			vi.useRealTimers();
		}
	});

	it('should remove ComponentList items with falsy keys (empty string, 0)', async () => {
		vi.useFakeTimers();
		try {
			const ItemList = componentList<{ id: string | number }>(
				(item) => {
					const div = document.createElement('div');
					appendChild(div, () => 'Item:' + item.get().id);
					return div;
				},
				(item) => item.id
			);

			const container = document.createElement('div');
			document.body.appendChild(container);
			const listSignal = signal<{ id: string | number }[]>([{ id: '' }, { id: 0 }, { id: 'x' }]);
			ItemList(listSignal).mount(container);
			expect(container.children.length).toBe(3);

			listSignal.set([{ id: 'x' }]);
			await vi.runOnlyPendingTimersAsync();
			expect(container.children.length).toBe(1);
			expect(container.textContent).toBe('Item:x');
		} finally {
			vi.useRealTimers();
		}
	});

	it('should keep the item and the index of each list item up to date, refreshing only the ones that changed', async () => {
		vi.useFakeTimers();
		try {
			type Row = { id: number; name: string };
			const runs: Record<number, number> = {};
			const RowList = componentList<Row>(
				(item, index) => {
					const div = document.createElement('div');
					appendChild(div, () => {
						const row = item.get();
						runs[row.id] = (runs[row.id] ?? 0) + 1;
						return index.get() + ':' + row.name;
					});
					return div;
				},
				(item) => item.id
			);

			const container = document.createElement('div');
			document.body.appendChild(container);
			const a = { id: 1, name: 'a' };
			const b = { id: 2, name: 'b' };
			const c = { id: 3, name: 'c' };
			const rows = signal<Row[]>([a, b, c]);
			RowList(rows).mount(container);
			const texts = () => Array.from(container.children).map((el) => el.textContent);
			expect(texts()).toEqual(['0:a', '1:b', '2:c']);
			expect(runs).toEqual({ 1: 1, 2: 1, 3: 1 });

			// Un item sustituido por otro con la misma key: solo se refresca ese
			rows.set([a, { id: 2, name: 'B' }, c]);
			await vi.runOnlyPendingTimersAsync();
			expect(texts()).toEqual(['0:a', '1:B', '2:c']);
			expect(runs).toEqual({ 1: 1, 2: 2, 3: 1 });

			// Quitar uno cambia el índice de los items que van detrás, no de los de delante
			rows.set([a, c]);
			await vi.runOnlyPendingTimersAsync();
			expect(texts()).toEqual(['0:a', '1:c']);
			expect(runs).toEqual({ 1: 1, 2: 2, 3: 2 });

			// Mover uno cambia los dos índices
			rows.set([c, a]);
			await vi.runOnlyPendingTimersAsync();
			expect(texts()).toEqual(['0:c', '1:a']);
			expect(runs).toEqual({ 1: 2, 2: 2, 3: 3 });

			// Mutado en el sitio: los items son los mismos objetos, así que no se refresca nada
			rows.get().push({ id: 4, name: 'd' });
			rows.notify();
			await vi.runOnlyPendingTimersAsync();
			expect(texts()).toEqual(['0:c', '1:a', '2:d']);
			expect(runs).toEqual({ 1: 2, 2: 2, 3: 3, 4: 1 });
		} finally {
			vi.useRealTimers();
		}
	});

	it('should give a repeated key the first item with it, and its index', async () => {
		vi.useFakeTimers();
		try {
			type Row = { id: number; name: string };
			const RowList = componentList<Row>(
				(item, index) => {
					const div = document.createElement('div');
					appendChild(div, () => index.get() + ':' + item.get().name);
					return div;
				},
				(item) => item.id
			);

			const container = document.createElement('div');
			document.body.appendChild(container);
			const rows = signal<Row[]>([
				{ id: 1, name: 'first' },
				{ id: 2, name: 'other' },
				{ id: 1, name: 'second' },
			]);
			RowList(rows).mount(container);
			const texts = () => Array.from(container.children).map((el) => el.textContent);
			expect(texts()).toEqual(['0:first', '1:other']);

			rows.set([
				{ id: 2, name: 'other' },
				{ id: 1, name: 'second' },
				{ id: 1, name: 'first' },
			]);
			await vi.runOnlyPendingTimersAsync();
			expect(texts()).toEqual(['0:other', '1:second']);
		} finally {
			vi.useRealTimers();
		}
	});

	it('should warn of every repeated key, only with enableDuplicateKeyWarnings', async () => {
		vi.useFakeTimers();
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			type Row = { id: number | string };
			const RowList = componentList<Row>(
				(item) => {
					const div = document.createElement('div');
					appendChild(div, () => String(item.get().id));
					return div;
				},
				(item) => item.id
			);
			const container = document.createElement('div');

			// Desactivado por defecto
			RowList(signal<Row[]>([{ id: 1 }, { id: 1 }])).mount(container);
			expect(warnSpy).not.toHaveBeenCalled();

			ChispaDebugConfig.enableDuplicateKeyWarnings = true;
			const rows = signal<Row[]>([{ id: 1 }, { id: 'a' }, { id: 1 }, { id: 'a' }]);
			RowList(rows).mount(container);
			expect(warnSpy).toHaveBeenCalledTimes(2);
			expect(warnSpy.mock.calls[0][0]).toContain('the key 1 is repeated at index 2');
			expect(warnSpy.mock.calls[1][0]).toContain("the key 'a' is repeated at index 3");

			// Se vuelve a avisar en cada cambio mientras siga repetida
			rows.set([{ id: 'a' }, { id: 'a' }]);
			await vi.runOnlyPendingTimersAsync();
			expect(warnSpy).toHaveBeenCalledTimes(3);
			expect(warnSpy.mock.calls[2][0]).toContain("the key 'a' is repeated at index 1");
		} finally {
			ChispaDebugConfig.enableDuplicateKeyWarnings = false;
			warnSpy.mockRestore();
			vi.useRealTimers();
		}
	});

	it('should keep list items before sibling nodes appended after the list', async () => {
		vi.useFakeTimers();
		try {
			const ItemList = componentList<{ id: string }>(
				(item) => {
					const div = document.createElement('div');
					appendChild(div, () => item.get().id);
					return div;
				},
				(item) => item.id
			);

			const container = document.createElement('div');
			document.body.appendChild(container);
			const listSignal = signal([{ id: 'a' }]);
			appendChild(container, ItemList(listSignal));

			// Sibling appended after the list (like a footer card)
			const footer = document.createElement('footer');
			container.appendChild(footer);

			const order = () => Array.from(container.children).map((c) => (c.tagName === 'FOOTER' ? '<footer>' : c.textContent));
			expect(order()).toEqual(['a', '<footer>']);

			// Growing the list must insert the new items before the sibling
			listSignal.set([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
			await vi.runOnlyPendingTimersAsync();
			expect(order()).toEqual(['a', 'b', 'c', '<footer>']);

			// Even when every original item has been replaced
			listSignal.set([{ id: 'x' }, { id: 'y' }]);
			await vi.runOnlyPendingTimersAsync();
			expect(order()).toEqual(['x', 'y', '<footer>']);
		} finally {
			vi.useRealTimers();
		}
	});

	it('should reorder items correctly when inserting a new item and moving existing ones', async () => {
		vi.useFakeTimers();
		try {
			const ItemList = componentList<{ id: string }>(
				(item) => {
					const div = document.createElement('div');
					appendChild(div, () => item.get().id);
					return div;
				},
				(item) => item.id
			);

			const container = document.createElement('div');
			document.body.appendChild(container);
			const listSignal = signal([{ id: 'a' }, { id: 'b' }]);
			ItemList(listSignal).mount(container);

			listSignal.set([{ id: 'x' }, { id: 'b' }, { id: 'a' }]);
			await vi.runOnlyPendingTimersAsync();
			expect(Array.from(container.children).map((c) => c.textContent)).toEqual(['x', 'b', 'a']);
		} finally {
			vi.useRealTimers();
		}
	});

	it('should handle every permutation transition and mixed insert/remove/reorder steps', async () => {
		vi.useFakeTimers();
		try {
			const ItemList = componentList<{ id: string }>(
				(item) => {
					const div = document.createElement('div');
					appendChild(div, () => item.get().id);
					return div;
				},
				(item) => item.id
			);

			const container = document.createElement('div');
			document.body.appendChild(container);
			const listSignal = signal<{ id: string }[]>([]);
			ItemList(listSignal).mount(container);

			const apply = async (keys: string[]) => {
				listSignal.set(keys.map((id) => ({ id })));
				await vi.runOnlyPendingTimersAsync();
				expect(Array.from(container.children).map((c) => c.textContent)).toEqual(keys);
			};

			// All transitions between permutations of [a, b, c]
			const perms = [
				['a', 'b', 'c'],
				['a', 'c', 'b'],
				['b', 'a', 'c'],
				['b', 'c', 'a'],
				['c', 'a', 'b'],
				['c', 'b', 'a'],
			];
			for (const from of perms) {
				for (const to of perms) {
					await apply(from);
					await apply(to);
				}
			}

			// Mixed inserts, removals and reorders
			// prettier-ignore
			const steps = [
				['a', 'b', 'c'],
				['x', 'b', 'a'],
				['a', 'x', 'y', 'b'],
				['y'],
				['z', 'y'],
				['y', 'z'],
				[],
				['a', 'b', 'c'],
			];
			for (const step of steps) {
				await apply(step);
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it('should move only the items that changed place when the list is reordered', async () => {
		vi.useFakeTimers();
		try {
			const ItemList = componentList<{ id: number }>(
				(item, index, list, props, key) => {
					const div = document.createElement('div');
					div.textContent = String(key);
					return div;
				},
				(item) => item.id
			);

			const container = document.createElement('div');
			const base = Array.from({ length: 100 }, (_, id) => ({ id }));
			const listSignal = signal(base);
			ItemList(listSignal).mount(container);
			const insertSpy = vi.spyOn(container, 'insertBefore');

			// Cuántos nodos se mueven al pasar del orden inicial a `next`
			const movesTo = async (next: { id: number }[]) => {
				listSignal.set(base);
				await vi.runOnlyPendingTimersAsync();
				insertSpy.mockClear();
				listSignal.set(next);
				await vi.runOnlyPendingTimersAsync();
				expect(Array.from(container.children).map((c) => c.textContent)).toEqual(next.map((item) => String(item.id)));
				return insertSpy.mock.calls.length;
			};

			const swapped = base.slice();
			[swapped[1], swapped[98]] = [swapped[98], swapped[1]];
			expect(await movesTo(swapped)).toBe(2);
			expect(await movesTo([base[99], ...base.slice(0, 99)])).toBe(1);
			expect(await movesTo([...base.slice(1), base[0]])).toBe(1);
			// Con quitar e insertar a la vez: se mueve solo el que cambia de sitio
			expect(await movesTo([base[50], ...base.slice(2, 50), { id: 500 }, ...base.slice(51)])).toBe(2);
			// Al invertir no hay dos items que sigan en orden: se mueven todos menos uno
			expect(await movesTo(base.slice().reverse())).toBe(99);
		} finally {
			vi.useRealTimers();
		}
	});

	it('should keep the nodes of an item of several nodes in order when its key is repeated', async () => {
		vi.useFakeTimers();
		try {
			const ItemList = componentList<{ id: string }>(
				(item, index, list, props, key) => {
					const first = document.createElement('p');
					first.textContent = key + '1';
					const second = document.createElement('p');
					second.textContent = key + '2';
					return [first, second];
				},
				(item) => item.id
			);

			const container = document.createElement('div');
			const listSignal = signal([{ id: 'a' }, { id: 'a' }]);
			ItemList(listSignal).mount(container);
			const texts = () => Array.from(container.children).map((c) => c.textContent);
			expect(texts()).toEqual(['a1', 'a2']);

			listSignal.set([{ id: 'b' }, { id: 'a' }, { id: 'b' }, { id: 'a' }]);
			await vi.runOnlyPendingTimersAsync();
			expect(texts()).toEqual(['b1', 'b2', 'a1', 'a2']);
		} finally {
			vi.useRealTimers();
		}
	});

	it('should unmount the component a reactive child shows when its parent is unmounted, also one shown after a change', async () => {
		vi.useFakeTimers();
		try {
			const childUnmountSpy = vi.fn();
			const isOpen = signal(false);

			const ChildComponent = component(() => {
				onUnmount(childUnmountSpy);
				const div = document.createElement('div');
				div.textContent = 'Child';
				return div;
			});

			const ParentComponent = component(() => {
				const div = document.createElement('div');
				appendChild(div, () => (isOpen.get() ? ChildComponent() : null));
				return div;
			});

			const comp = ParentComponent();
			const container = document.createElement('div');
			document.body.appendChild(container);
			comp.mount(container);
			expect(container.innerHTML).not.toContain('Child');

			// Out of any component, as from an event handler
			isOpen.set(true);
			await vi.runOnlyPendingTimersAsync();
			expect(container.innerHTML).toContain('Child');

			comp.unmount();
			expect(childUnmountSpy).toHaveBeenCalledTimes(1);
			expect(container.innerHTML).toBe('');
		} finally {
			vi.useRealTimers();
		}
	});

	it('should unmount the component a reactive child shows once, when it changes and when its parent is unmounted', async () => {
		vi.useFakeTimers();
		try {
			const firstUnmountSpy = vi.fn();
			const secondUnmountSpy = vi.fn();
			const which = signal<'first' | 'second'>('first');

			const First = component(() => {
				onUnmount(firstUnmountSpy);
				return document.createTextNode('First');
			});
			const Second = component(() => {
				onUnmount(secondUnmountSpy);
				return document.createTextNode('Second');
			});

			const ParentComponent = component(() => {
				const div = document.createElement('div');
				appendChild(div, () => (which.get() === 'first' ? First() : Second()));
				return div;
			});

			const comp = ParentComponent();
			const container = document.createElement('div');
			document.body.appendChild(container);
			comp.mount(container);

			which.set('second');
			await vi.runOnlyPendingTimersAsync();
			expect(container.textContent).toBe('Second');
			expect(firstUnmountSpy).toHaveBeenCalledTimes(1);

			comp.unmount();
			expect(firstUnmountSpy).toHaveBeenCalledTimes(1);
			expect(secondUnmountSpy).toHaveBeenCalledTimes(1);
			expect(container.innerHTML).toBe('');
		} finally {
			vi.useRealTimers();
		}
	});

	it('should unmount a component placed in a node that a reactive child rebuilds, when it is rebuilt and when its parent is unmounted', async () => {
		vi.useFakeTimers();
		try {
			const leafUnmountSpy = vi.fn();
			const version = signal(0);

			const Leaf = component(() => {
				onUnmount(leafUnmountSpy);
				return document.createTextNode('Leaf');
			});

			const ParentComponent = component(() => {
				const div = document.createElement('div');
				appendChild(div, () => {
					version.get();
					// What a template builder does with `inner: Leaf()`
					const wrapper = document.createElement('span');
					appendChild(wrapper, Leaf());
					return wrapper;
				});
				return div;
			});

			const comp = ParentComponent();
			const container = document.createElement('div');
			document.body.appendChild(container);
			comp.mount(container);

			version.set(1);
			await vi.runOnlyPendingTimersAsync();
			expect(leafUnmountSpy).toHaveBeenCalledTimes(1);

			version.set(2);
			await vi.runOnlyPendingTimersAsync();
			expect(leafUnmountSpy).toHaveBeenCalledTimes(2);
			expect(container.textContent).toBe('Leaf');

			comp.unmount();
			expect(leafUnmountSpy).toHaveBeenCalledTimes(3);
			expect(container.innerHTML).toBe('');
		} finally {
			vi.useRealTimers();
		}
	});

	it('should unmount nested ComponentList when parent is unmounted', () => {
		const listItemUnmountSpy = vi.fn();
		const parentUnmountSpy = vi.fn();

		const ItemComponent = componentList<{ id: number }>(
			(item, index, list) => {
				onUnmount(listItemUnmountSpy);
				const div = document.createElement('div');
				appendChild(div, () => 'Item ' + item.get().id);
				return div;
			},
			(item) => item.id
		);

		const ParentComponent = component(() => {
			onUnmount(parentUnmountSpy);
			const div = document.createElement('div');
			div.textContent = 'Parent';
			const listSignal = signal([{ id: 1 }, { id: 2 }]);
			const list = ItemComponent(listSignal);
			list.mount(div);
			return div;
		});

		const comp = ParentComponent();
		const container = document.createElement('div');
		document.body.appendChild(container);

		comp.mount(container);
		expect(container.innerHTML).toContain('Parent');
		expect(container.innerHTML).toContain('Item 1');
		expect(container.innerHTML).toContain('Item 2');
		expect(listItemUnmountSpy).not.toHaveBeenCalled();
		expect(parentUnmountSpy).not.toHaveBeenCalled();

		comp.unmount();
		expect(listItemUnmountSpy).toHaveBeenCalledTimes(2); // Two items
		expect(parentUnmountSpy).toHaveBeenCalledTimes(1);
		expect(container.innerHTML).toBe('');
	});
});
