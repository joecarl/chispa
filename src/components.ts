import { appendChild, ChispaContentReactive } from './builder';
import { ChispaDebugConfig } from './config';
import { globalContext, IDisposable } from './context';
import { signal, Signal, WritableSignal } from './signals';

export type Dict = Record<string, any>;
export type ComponentFactory<TProps extends Dict> = (props: TProps) => ChispaContentReactive;

/**
 * Whoever builds a fragment follows its content by the first and the last node. Content that can
 * show nothing, or change, must not be the first: when nothing precedes it, an empty text goes before.
 * That text belongs to the fragment, not to the content after it: it stays when the content is gone.
 */
export function markStart(container: Node, before: Node | null = null) {
	if (container.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
	if (before ? before.previousSibling : container.lastChild) return;
	container.insertBefore(document.createTextNode(''), before);
}

/**
 * What a factory returned, as nodes. Anything but a node or a text goes through `appendChild`,
 * which mounts its components and keeps its reactive parts up to date.
 */
function toNodes(content: ChispaContentReactive | undefined): Node[] | null {
	if (content === null || content === undefined) return null;
	// The usual value of a reactive child: no fragment to build for it
	if (typeof content === 'string' || typeof content === 'number') return [document.createTextNode(content.toString())];
	if (content instanceof Node && content.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return [content];
	let fragment = content as DocumentFragment;
	if (!(content instanceof Node)) {
		fragment = document.createDocumentFragment();
		appendChild(fragment, content);
	}
	return Array.from(fragment.childNodes);
}

export class Component<TProps extends Dict = any> {
	/**
	 * The nodes it was mounted with. Its reactive content may change the ones in between
	 * afterwards; the first and the last stay.
	 */
	private mounted: Node[] | null = null;

	private container: Node | null = null;

	private anchor: Node | null = null;

	private disposables: IDisposable[] = [];

	constructor(
		private readonly factoryFn: ComponentFactory<TProps>,
		public readonly key: any = null,
		public readonly props: TProps | null = null
	) {}

	mount(container: Node, anchor: Node | null = null, owned = true) {
		if (ChispaDebugConfig.enableMountLogging) console.log('Mounting Component', this);

		// Mounting twice would run the factory again and orphan the nodes of the first
		// mount (they could never be unmounted), so fail loudly instead.
		if (this.container) {
			throw new Error('Component is already mounted. Call unmount() before mounting it again.');
		}

		this.container = container;
		this.anchor = anchor;

		// Whoever is being built or executed owns what is mounted meanwhile and unmounts it: a component
		// when it is unmounted, a reactivity when it runs again or is disposed. A list owns its items itself.
		if (owned) {
			const owner = globalContext.getCurrentOwner();
			if (owner && owner !== this) {
				owner.addDisposable({
					dispose: () => this.unmount(),
				});
			}
		}

		globalContext.pushExecutionStack('createComponent');
		globalContext.pushComponentStack(this);
		try {
			const content = this.factoryFn ? (this.factoryFn as any)(this.props) : null;
			// Still as the current component: it owns what the content mounts and tracks
			this.mounted = toNodes(content);
		} finally {
			// Always restore the stacks: if the factory throws and the 'createComponent'
			// frame stays pushed, every later signal read fails and the whole page freezes.
			globalContext.popComponentStack();
			globalContext.popExecutionStack();
		}
		this.insertNodes(this.mounted);
	}

	reanchor(anchor: Node | null) {
		this.anchor = anchor;
		// Built in a fragment, the anchor is now wherever the fragment's content was inserted
		if (anchor && anchor.parentNode) this.container = anchor.parentNode;

		//console.log('reanchoring', this.nodes, ' before anchor', this.anchor);
		this.insertNodes(this.nodes);
	}

	/**
	 * Every node it has right now, in order: the ones it was mounted with and whatever its
	 * reactive content has put between the first and the last since.
	 */
	get nodes(): Node[] | null {
		const mounted = this.mounted;
		if (!mounted || mounted.length < 2) return mounted;
		const last = mounted[mounted.length - 1];
		const nodes: Node[] = [];
		for (let node: Node | null = mounted[0]; node; node = node.nextSibling) {
			nodes.push(node);
			if (node === last) return nodes;
		}
		// The ends are no longer siblings, so there is nothing in between to trust
		return mounted;
	}

	private insertNodes(nodes: Node[] | null) {
		if (!this.container || !nodes) return;
		// Insertar en la nueva posición
		for (const node of nodes) {
			if (this.anchor) {
				this.container.insertBefore(node, this.anchor);
			} else {
				this.container.appendChild(node);
			}
		}
	}

	addDisposable(disposable: IDisposable) {
		this.disposables.push(disposable);
	}

	unmount() {
		if (ChispaDebugConfig.enableMountLogging) console.log('Unmounting Component', this);

		const nodes = this.nodes;
		if (nodes) {
			nodes.forEach((node) => {
				if (node && node.parentNode) {
					node.parentNode.removeChild(node);
				}
			});
		}
		this.disposables.forEach((d) => {
			d.dispose();
		});
		this.disposables = [];
		this.mounted = null;
		this.container = null;
		this.anchor = null;
	}
}

// Definimos overloads para component
export function component(factory: ComponentFactory<any>): (props?: any) => Component;
export function component<TProps extends Dict>(factory: ComponentFactory<TProps>): (props: TProps) => Component<TProps>;

export function component<TProps extends Dict = any>(factory: ComponentFactory<TProps>) {
	return (props?: TProps) => {
		return new Component(factory, null, props);
	};
}

export function onUnmount(unmountFn: () => void) {
	const currentComponent = globalContext.getCurrentComponent();
	if (currentComponent) {
		currentComponent.addDisposable({
			dispose: unmountFn,
		});
	} else {
		throw new Error('onUnmount must be called within a component context');
	}
}

// Lo que la lista guarda de cada key: el componente del item y las señales que recibe
type ListEntry<T, TProps extends Dict> = { component: Component<TProps>; item: WritableSignal<T>; index: WritableSignal<number> };
type ItemFactoryFn<T, TProps = any> = (item: Signal<T>, index: Signal<number>, list: Signal<T[]>, props: TProps, key: any) => ChispaContentReactive;
type KeyFn<T> = (item: T, index: number) => any;

export class ComponentList<TItem = any, TProps extends Dict = any> {
	private readonly entries = new Map<any, ListEntry<TItem, TProps>>(); // Map de key a la entrada del item, para buscar de forma eficiente
	private container: Node | null = null; // Contenedor donde se montan los nodos
	private anchor: Node | null = null; // Nodes must be inserted before this node
	private ownAnchor: Node | null = null; // Anchor created by this list when mounted without one
	private disposables: IDisposable[] = [];

	constructor(
		private readonly itemFactoryFn: ItemFactoryFn<TItem, TProps>,
		private readonly keyFn: KeyFn<TItem>,
		private readonly itemsSignal: Signal<TItem[]>,
		private readonly props: TProps | null = null
	) {}

	/**
	 * Obtiene todos los componentes
	 */
	private getAllComponents(): Component[] {
		return Array.from(this.entries.values(), (entry) => entry.component);
	}

	/**
	 * Limpia todos los componentes
	 */
	private clear(): void {
		this.getAllComponents().forEach((component) => {
			this.removeComponent(component);
		});
	}

	/**
	 * Elimina un componente completo
	 */
	private removeComponent(component: Component) {
		component.unmount();
		// Keys can be falsy ('', 0, false), so no truthiness check here
		this.entries.delete(component.key);
	}

	/**
	 * Crea la entrada de una key: su componente y las señales que recibe
	 */
	private createEntry(key: any, initialItem: TItem, initialIndex: number): ListEntry<TItem, TProps> {
		const item = signal(initialItem);
		const index = signal(initialIndex);
		const factory = (props: TProps) => {
			return this.itemFactoryFn ? this.itemFactoryFn(item, index, this.itemsSignal, props, key) : null;
		};

		const entry = { component: new Component(factory, key, this.props), item, index };
		this.entries.set(key, entry);

		return entry;
	}

	/**
	 * Función principal que sincroniza los componentes DOM con un array de keys
	 */
	private synchronizeComponents(): void {
		const items = this.itemsSignal.get();
		const keys = items.map((item, index) => this.keyFn(item, index));
		const keySet = new Set(keys);
		// Con una key repetida gana el primer item: es el que se muestra, con su índice
		const indexByKey = new Map<any, number>();
		for (let i = 0; i < keys.length; i++) {
			if (!indexByKey.has(keys[i])) indexByKey.set(keys[i], i);
			else this.warnDuplicateKey(keys[i], i);
		}

		// Eliminar los componentes cuya key ya no está en la lista
		const componentsToRemove = this.getAllComponents().filter((component) => !keySet.has(component.key));
		componentsToRemove.forEach((component) => this.removeComponent(component));

		if (!this.container) {
			console.warn('Container is null in synchronizeComponents');
			return;
		}
		// Built in a fragment, the list is now wherever the fragment's content was inserted
		const container = this.anchor?.parentNode ?? this.container;

		// Recorrer los items de atrás hacia adelante manteniendo el anchor de inserción.
		// Tras procesar los items i+1..n, esa región ya está en su orden final empezando
		// justo antes de `anchor`, así que el item i está bien colocado si y solo si su
		// último nodo precede a `anchor`. El propio DOM es la fuente de verdad: no hace
		// falta contabilidad paralela de keys, y los items ya ordenados no se mueven.
		let anchor = this.anchor;
		for (let index = items.length - 1; index >= 0; index--) {
			let entry = this.entries.get(keys[index]);
			let componentNodes = entry?.component.nodes;
			const ownIndex = indexByKey.get(keys[index])!;
			if (!entry) {
				entry = this.createEntry(keys[index], items[ownIndex], ownIndex);
				// Not owned by the reactivity running this: an item lives until its key leaves the list
				entry.component.mount(container, anchor, false);
				componentNodes = entry.component.nodes;
			} else {
				// `set` ignora un valor que no ha cambiado, así que solo se refrescan los items que cambiaron
				entry.item.set(items[ownIndex]);
				entry.index.set(ownIndex);
				if (componentNodes && componentNodes.length > 0) {
					const lastNode = componentNodes[componentNodes.length - 1];
					if (lastNode.nextSibling !== anchor) {
						entry.component.reanchor(anchor);
					}
				}
			}
			if (componentNodes && componentNodes.length > 0) {
				anchor = componentNodes[0];
			}
		}
	}

	private warnDuplicateKey(key: any, index: number) {
		if (!ChispaDebugConfig.enableDuplicateKeyWarnings) return;
		const shown = typeof key === 'string' ? `'${key}'` : String(key);
		console.warn(
			`[chispa] componentList: the key ${shown} is repeated at index ${index}, so only the first item with it is shown. ` +
				`The key function must return a different value for each item.`
		);
	}

	mount(container: Node, anchor: Node | null = null) {
		//console.log('Mounting ComponentList');
		if (this.container) {
			throw new Error('ComponentList is already mounted. Call unmount() before mounting it again.');
		}
		this.container = container;
		if (!anchor) {
			// Without an anchor, items created later would be appended at the end of the
			// container, after any sibling nodes added meanwhile. Create one to keep a
			// stable insertion point.
			anchor = document.createTextNode('');
			container.appendChild(anchor);
			this.ownAnchor = anchor;
		}
		markStart(container, anchor);
		this.anchor = anchor;

		// Same ownership as a component: see `Component.mount`
		const owner = globalContext.getCurrentOwner();
		if (owner && owner !== this) {
			owner.addDisposable({
				dispose: () => this.unmount(),
			});
		}

		globalContext.pushComponentStack(this);
		globalContext.addReactivity(() => {
			this.synchronizeComponents();
		});
		globalContext.popComponentStack();
	}

	addDisposable(disposable: IDisposable) {
		this.disposables.push(disposable);
	}

	unmount() {
		//console.log('Unmounting ComponentList');
		this.clear();
		if (this.ownAnchor && this.ownAnchor.parentNode) {
			this.ownAnchor.parentNode.removeChild(this.ownAnchor);
		}
		this.ownAnchor = null;
		this.container = null!;
		this.anchor = null!;
		this.disposables.forEach((d) => {
			d.dispose();
		});
	}
}

// Definimos overloads para componentList
export function componentList<TItem>(
	itemFactoryFn: ItemFactoryFn<TItem, any>,
	keyFn: KeyFn<TItem>
): (listSignal: Signal<TItem[]>, props?: any) => ComponentList<TItem>;
export function componentList<TItem, TProps extends Dict>(
	itemFactoryFn: ItemFactoryFn<TItem, TProps>,
	keyFn: KeyFn<TItem>
): (listSignal: Signal<TItem[]>, props: TProps) => ComponentList<TItem, TProps>;

export function componentList<TItem, TProps extends Dict = any>(itemFactoryFn: ItemFactoryFn<TItem, TProps>, keyFn: KeyFn<TItem>) {
	return (listSignal: Signal<TItem[]>, props?: TProps) => {
		const list = new ComponentList(itemFactoryFn, keyFn, listSignal, props);
		return list;
	};
}
