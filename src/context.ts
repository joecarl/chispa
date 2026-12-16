import { Component, ComponentList } from './components';
import { ChispaConfig, ChispaDebugConfig } from './config';
import { Signal } from './signals';

type ExecutionKind = 'createComponent' | 'computed' | 'addReactivity';

export interface IDisposable {
	dispose: () => void;
}

export interface IDisposableOwner {
	addDisposable(disposable: IDisposable): void;
}

/**
 * An isolated set of execution stacks. A fresh frame is pushed while a singleton
 * service is being constructed, so nothing created inside it can bind to (or be
 * tracked by) whatever component, reactivity or computed happened to trigger the
 * injection. Everything the singleton mounts or creates lives on its own frame,
 * where ownership and tracking work exactly as in the root frame.
 */
class ContextFrame {
	reactivityContextStack: Reactivity[] = [];

	executionStack: ExecutionKind[] = [];

	componentStack: (Component | ComponentList)[] = [];

	// Components and executing/evaluating reactivities, in nesting order. The innermost
	// entry owns the reactivities created within, so it can dispose them later.
	ownerStack: IDisposableOwner[] = [];
}

class AppContext {
	private refreshTimeout: any = 0;

	private dirtyReactivities = new Set<Reactivity>();

	private frames: ContextFrame[] = [new ContextFrame()];

	private get frame(): ContextFrame {
		return this.frames[this.frames.length - 1];
	}

	pushContextFrame() {
		this.frames.push(new ContextFrame());
	}

	popContextFrame() {
		if (this.frames.length === 1) {
			throw new Error('Cannot pop the root context frame');
		}
		this.frames.pop();
	}

	pushComponentStack(cmp: Component | ComponentList) {
		this.frame.componentStack.push(cmp);
		this.frame.ownerStack.push(cmp);
	}

	popComponentStack() {
		this.frame.componentStack.pop();
		this.frame.ownerStack.pop();
	}

	getCurrentComponent() {
		const stack = this.frame.componentStack;
		if (stack.length === 0) {
			//console.warn('No current component');
			return null;
		}
		return stack[stack.length - 1];
	}

	getCurrentOwner(): IDisposableOwner | null {
		const stack = this.frame.ownerStack;
		if (stack.length === 0) return null;
		return stack[stack.length - 1];
	}

	setCurrentReactivityContext(context: Reactivity) {
		this.frame.reactivityContextStack.push(context);
		this.frame.ownerStack.push(context);
	}

	restorePreviousReactivityContext() {
		this.frame.reactivityContextStack.pop();
		this.frame.ownerStack.pop();
	}

	getCurrentRenderContext() {
		const stack = this.frame.reactivityContextStack;
		if (stack.length === 0) {
			//console.warn('No current render context');
			return null;
		}
		return stack[stack.length - 1];
	}

	scheduleRefresh() {
		if (this.refreshTimeout) {
			clearTimeout(this.refreshTimeout);
		}
		this.refreshTimeout = setTimeout(() => {
			let iteration = 0;
			// Process dirty contexts until none remain, or until the iteration limit
			// (`ChispaConfig.maxScheduleIterations`) is reached: this avoids infinite
			// loops when reactivities keep re-adding themselves or each other.
			while (this.dirtyReactivities.size > 0 && iteration < ChispaConfig.maxScheduleIterations) {
				iteration++;
				const dirtyContexts = Array.from(this.dirtyReactivities);
				// Mientras queden computeds pendientes, la pasada es solo para ellos: así un effect
				// nunca lee un computed sin actualizar, ni se ejecuta otra vez cuando se actualiza
				const onlyComputeds = dirtyContexts.some((ctx) => ctx.isComputed);
				// One failing reactivity must not keep the rest of the batch from running
				dirtyContexts.forEach((ctx) => {
					if (onlyComputeds && !ctx.isComputed) return;
					try {
						ctx.process();
					} catch (error) {
						reportReactivityError(error);
					}
				});
			}

			if (this.dirtyReactivities.size > 0) {
				// Warn once if we stopped early due to the iteration limit. We also
				// clear the set to avoid repeated warnings and to avoid leaving the
				// system in a permanently spinning state.
				console.warn(`[AppContext.scheduleRefresh] possible uncontrolled reactivity cascade: processed ${iteration} iterations — aborting.`);
				this.dirtyReactivities.clear();
			}
		}, 0);
	}

	addReactivity(executor: () => void) {
		const ctx = new Reactivity(executor);
		globalContext.pushExecutionStack('addReactivity');
		try {
			ctx.exec();
		} finally {
			globalContext.popExecutionStack();
		}
		warnIfInertReactivity(ctx, 'effect', executor);
		return ctx;
	}

	canReadSignal() {
		const stack = this.frame.executionStack;
		if (stack.length === 0) return true;
		return stack[stack.length - 1] !== 'createComponent';
	}

	pushExecutionStack(type: ExecutionKind) {
		this.frame.executionStack.push(type);
	}

	popExecutionStack() {
		this.frame.executionStack.pop();
	}

	addDirtyContext(ctx: Reactivity) {
		this.dirtyReactivities.add(ctx);
	}

	removeDirtyContext(ctx: Reactivity) {
		this.dirtyReactivities.delete(ctx);
	}
}

export class Reactivity implements IDisposable, IDisposableOwner {
	private dirty: boolean = false;

	private signals = new Set<Signal<any>>();

	// Disposables (e.g. nested reactivities) created during this reactivity's execution.
	// They belong to that execution: re-running the action recreates the ones still
	// needed, so the previous ones must be disposed to avoid leaking subscriptions.
	private ownedDisposables: IDisposable[] = [];

	constructor(
		private readonly action: () => void,
		readonly isComputed = false
	) {
		const owner = globalContext.getCurrentOwner();
		if (owner) {
			owner.addDisposable(this);
		} else {
			if (ChispaDebugConfig.enableReactivityWarnings) {
				console.warn('Creating a Reactivity outside of a component');
			}
		}
	}

	addDisposable(disposable: IDisposable) {
		this.ownedDisposables.push(disposable);
	}

	private disposeOwned() {
		const owned = this.ownedDisposables;
		this.ownedDisposables = [];
		owned.forEach((d) => d.dispose());
	}

	// Solo marca: el refresco lo programa la señal que avisa, una vez para todos sus dependientes
	markDirty() {
		this.dirty = true;
		globalContext.addDirtyContext(this);
	}

	addSignal(signal: Signal<any>) {
		this.signals.add(signal);
	}

	removeSignal(signal: Signal<any>) {
		this.signals.delete(signal);
	}

	hasDependencies() {
		return this.signals.size > 0;
	}

	process() {
		if (!this.dirty) return;
		try {
			this.exec();
		} finally {
			// Cleared after running, so what the action wrote to its own signals does not run it
			// again, and also when it throws: it is not retried in a loop. It stays subscribed
			// to what it read, so the next change runs it again.
			this.dirty = false;
			globalContext.removeDirtyContext(this);
		}
	}

	exec() {
		this.disposeOwned();
		this.signals.forEach((s) => s.removeContext(this));
		this.signals.clear();
		globalContext.setCurrentReactivityContext(this);
		try {
			this.action();
		} finally {
			// Always restore the stacks: a stale entry would own and track everything created later
			globalContext.restorePreviousReactivityContext();
		}
	}

	dispose() {
		this.disposeOwned();
		this.signals.forEach((s) => s.removeContext(this));
		this.signals.clear();
		this.dirty = false;
		globalContext.removeDirtyContext(this);
	}
}

// Errors thrown during a refresh are reported like any uncaught error. Where there is no
// `reportError` (Node), it is thrown from a microtask, right after the batch.
function reportReactivityError(error: unknown) {
	const report = (globalThis as any).reportError;
	if (typeof report === 'function') {
		report.call(globalThis, error);
	} else {
		queueMicrotask(() => {
			throw error;
		});
	}
}

// Only signals can mark a reactivity dirty, so one that read no signal can never run
// again. Warn right after its first execution, which is where the mistake was made.
export function warnIfInertReactivity(ctx: Reactivity, kind: 'computed' | 'effect', fn: Function) {
	if (!ChispaDebugConfig.enableInertReactivityWarnings || ctx.hasDependencies()) return;
	const source = fn.toString().replace(/\s+/g, ' ').trim();
	const snippet = source.length > 80 ? source.slice(0, 77) + '...' : source;
	console.warn(
		`[chispa] ${kind} did not read any signal on its first evaluation, so it will never re-run: ${snippet}. ` +
			`If it must react to state, read the signals it depends on unconditionally (also on the first run); ` +
			`if the value is constant, pass it directly instead of a function.`
	);
}

/**
 * Mounts `component` as the root of an application: empties `mountPoint` (so it can
 * hold a static placeholder such as "Loading…" until the app takes over), mounts the
 * component inside it and returns it. Call `unmount()` on the returned component to
 * tear the application down.
 *
 * This is the application entry point; to insert a component into an element without
 * touching its existing content use `appendChild` instead. Mounting a root never
 * discards updates already scheduled by other roots or by module-level effects.
 */
export function mountRoot(component: Component, mountPoint: Element): Component {
	mountPoint.innerHTML = '';
	component.mount(mountPoint, null);
	return component;
}

/**
 * Engine context singleton shared by the runtime modules. Internal: it is not exported
 * from the package entry point. Applications mount with `mountRoot` and tune the
 * scheduler through `ChispaConfig`.
 */
export const globalContext = new AppContext();
