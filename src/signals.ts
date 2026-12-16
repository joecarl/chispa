import { globalContext, Reactivity, warnIfInertReactivity } from './context';

type WithSignals<T> = { [K in keyof T]: Signal<T[K]> };

abstract class Signal<T> {
	protected abstract value: T;

	public abstract readonly initialValue: T;

	protected contexts: Set<Reactivity> = new Set();

	constructor() {}

	get() {
		if (!globalContext.canReadSignal()) {
			throw new Error('Cannot read a signal value during component creation. Consider using a computed signal or an effect instead.');
		}
		//context.current.register(this);
		const ctx = globalContext.getCurrentRenderContext();
		if (ctx) {
			this.contexts.add(ctx);
			ctx.addSignal(this);
		}
		return this.value;
	}

	/**
	 * Returns the current value without subscribing whoever is running to the signal.
	 * Unlike `get()`, it can also be called while a component is being created.
	 */
	peek() {
		return this.value;
	}

	public readonly computed = new Proxy(
		{},
		{
			get: (_, prop) => {
				return computed(() => this.get()[prop as keyof T]);
			},
		}
	) as WithSignals<T>;

	removeContext(ctx: Reactivity) {
		this.contexts.delete(ctx);
	}

	// Marca como pendientes a los dependientes y programa el refresco una sola vez, no una por cada uno
	protected markDependentsDirty() {
		if (this.contexts.size === 0) return;
		this.contexts.forEach((ctx) => ctx.markDirty());
		globalContext.scheduleRefresh();
	}

	dispose() {
		//console.log('disposing signal', this);
		this.contexts.forEach((ctx) => {
			ctx.removeSignal(this);
		});
		this.contexts.clear();
	}
}

class WritableSignal<T> extends Signal<T> {
	protected override value: T;

	public override readonly initialValue: T;

	constructor(initialValue: T) {
		super();
		this.initialValue = initialValue;
		this.value = initialValue;
	}

	/**
	 * Stores `newValue` and marks the dependents as pending. Writing the value the signal
	 * already holds (compared with `Object.is`, as `computed` does) is not a change, so
	 * nothing is re-evaluated.
	 */
	set(newValue: T) {
		if (Object.is(newValue, this.value)) return;
		this.value = newValue;
		this.notify();
	}

	update(updater: (value: T) => T) {
		this.set(updater(this.value));
	}

	/**
	 * Marks the dependents as pending without changing the value. For a value mutated in
	 * place (`list.get().push(item); list.notify()`), which `set` would see as unchanged.
	 */
	notify() {
		this.markDependentsDirty();
	}
}

class ComputedSignal<T> extends Signal<T> {
	protected override value: T;

	public override readonly initialValue: T;

	private computeFn: () => T;

	constructor(computeFn: () => T) {
		super();
		globalContext.pushExecutionStack('computed');
		try {
			this.value = computeFn();
		} finally {
			globalContext.popExecutionStack();
		}
		this.initialValue = this.value;
		this.computeFn = computeFn;
	}

	recompute() {
		const newValue = this.computeFn();
		if (!Object.is(newValue, this.value)) {
			this.value = newValue;
			this.markDependentsDirty();
		}
	}
}

export function isSignal(value: any): value is Signal<any> {
	return value instanceof Signal;
}

export function isWritableSignal<T>(value: Signal<T>): value is WritableSignal<T> {
	return value instanceof WritableSignal;
}

export function signal<T>(initialValue: T) {
	const sig = new WritableSignal(initialValue);

	// // Creamos una función que se usará como callable
	// const fn = (() => sig.get()) as any;

	// // Copiamos todas las propiedades y métodos de la instancia a la función
	// Object.setPrototypeOf(fn, sig.constructor.prototype);

	// // Copiamos las propiedades de instancia
	// Object.assign(fn, this);

	// // Retornamos la función como si fuera la instancia
	// return fn as WritableSignal<T> & (() => T);

	return sig;
}

export function computed<T>(fn: () => T) {
	let sig: ComputedSignal<T>;
	const ctx = new Reactivity(() => {
		sig.recompute();
	}, true);
	globalContext.setCurrentReactivityContext(ctx);
	try {
		sig = new ComputedSignal(fn);
	} catch (error) {
		// There is no signal to recompute: do not stay subscribed to what was read
		ctx.dispose();
		throw error;
	} finally {
		globalContext.restorePreviousReactivityContext();
	}
	warnIfInertReactivity(ctx, 'computed', fn);

	return sig as Signal<T>;
}

export function effect(fn: () => void) {
	globalContext.addReactivity(fn);
}

export type { Signal, WritableSignal };
