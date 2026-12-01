/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { component, onUnmount, componentList, signal, appendChild } from '../src';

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
