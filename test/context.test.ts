import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { globalContext } from '../src/context';
import { signal, computed, effect } from '../src/signals';
import { ChispaConfig } from '../src/config';

describe('AppContext.scheduleRefresh', () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
		sinonRestoreIfNeeded();
	});

	function sinonRestoreIfNeeded() {
		// noop helper in case we add spies; kept for symmetry
	}

	it('defaults to 100 iterations', () => {
		expect(ChispaConfig.maxScheduleIterations).toBe(100);
	});

	it('should warn and stop after exceeding max iterations', async () => {
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
		// make iterations small for test speed/reliability
		const original = ChispaConfig.maxScheduleIterations;
		ChispaConfig.maxScheduleIterations = 5;

		// Two reactivities that keep marking each other dirty: every refresh iteration
		// leaves the other one pending, so the loop can only stop at the iteration limit.
		// (A reactivity that marks *itself* dirty during its own run is cleared again by
		// process(), so it would never exercise the guard.)
		const a = signal(0);
		const b = signal(0);
		globalContext.addReactivity(() => {
			b.set(a.get() + 1);
		});
		globalContext.addReactivity(() => {
			a.set(b.get() + 1);
		});

		await vi.runOnlyPendingTimersAsync();

		expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('possible uncontrolled reactivity cascade'));
		expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('processed 5 iterations'));
		warnSpy.mockRestore();
		ChispaConfig.maxScheduleIterations = original;
	});

	it('schedules the refresh once for a write, however many dependents it has', async () => {
		const s = signal(0);
		let runs = 0;
		for (let i = 0; i < 50; i++) {
			globalContext.addReactivity(() => {
				s.get();
				runs++;
			});
		}

		const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
		s.set(1);
		expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
		setTimeoutSpy.mockRestore();

		await vi.runOnlyPendingTimersAsync();
		expect(runs).toBe(100);
	});

	it('still refreshes after a scheduled refresh was lost', async () => {
		const s = signal(0);
		let seen = -1;
		globalContext.addReactivity(() => {
			seen = s.get();
		});

		// Un test que descarta los temporizadores falsos pierde el refresco que estaba programado
		s.set(1);
		vi.clearAllTimers();

		s.set(2);
		await vi.runOnlyPendingTimersAsync();
		expect(seen).toBe(2);
	});

	it('runs a reactivity once per refresh even if it writes a signal it reads', async () => {
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const count = signal(0);
		let runs = 0;
		globalContext.addReactivity(() => {
			runs++;
			count.set(count.get() + 1);
		});
		// The write of the first run, made outside a refresh, does schedule one
		await vi.runOnlyPendingTimersAsync();
		expect(runs).toBe(2);

		count.set(10);
		await vi.runOnlyPendingTimersAsync();
		expect(runs).toBe(3);
		expect(count.get()).toBe(11);

		// The same for a value mutated in place
		const list = signal([3, 1, 2]);
		let sorts = 0;
		globalContext.addReactivity(() => {
			sorts++;
			list.get().sort();
			list.notify();
		});
		await vi.runOnlyPendingTimersAsync();
		expect(sorts).toBe(2);
		expect(warnSpy).not.toHaveBeenCalled();
		warnSpy.mockRestore();
	});

	describe('computeds before effects', () => {
		it('runs an effect once, with its computeds up to date, whatever the order they subscribed in', async () => {
			const s = signal(1);
			const t = signal(0);
			const double = computed(() => (t.get(), s.get() * 2));
			const seen: number[][] = [];
			effect(() => {
				seen.push([s.get(), double.get()]);
			});

			// Al recalcularse, `double` pasa a estar suscrito a `s` después que el effect
			t.set(1);
			await vi.runOnlyPendingTimersAsync();
			s.set(2);
			await vi.runOnlyPendingTimersAsync();

			expect(seen).toEqual([
				[1, 2],
				[2, 4],
			]);
		});

		it('waits for a chain of computeds before running the effect', async () => {
			const s = signal(1);
			const seen: number[][] = [];
			// El effect se suscribe a `s` antes de que existan los computeds
			let plusOne = computed(() => 0);
			let timesTen = computed(() => 0);
			effect(() => {
				seen.push([s.get(), timesTen.get()]);
			});
			plusOne = computed(() => s.get() + 1);
			timesTen = computed(() => plusOne.get() * 10);
			s.set(2);
			await vi.runOnlyPendingTimersAsync();
			seen.length = 0;

			s.set(3);
			await vi.runOnlyPendingTimersAsync();
			expect(seen).toEqual([[3, 40]]);
		});
	});

	describe('when a reactivity throws during a refresh', () => {
		const reportSpy = vi.fn();

		beforeEach(() => {
			reportSpy.mockClear();
			vi.stubGlobal('reportError', reportSpy);
		});

		afterEach(() => {
			vi.unstubAllGlobals();
		});

		it('still runs the rest of the batch and reports the error', async () => {
			const s = signal(0);
			const seen: number[] = [];
			globalContext.addReactivity(() => {
				if (s.get() === 1) throw new Error('boom');
			});
			globalContext.addReactivity(() => {
				seen.push(s.get());
			});

			s.set(1);
			await vi.runOnlyPendingTimersAsync();
			expect(seen).toEqual([0, 1]);
			expect(reportSpy).toHaveBeenCalledTimes(1);
			expect(reportSpy.mock.calls[0][0]).toEqual(new Error('boom'));
		});

		it('does not retry it until one of its signals changes again', async () => {
			const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			const s = signal(0);
			let runs = 0;
			globalContext.addReactivity(() => {
				runs++;
				if (s.get() === 1) throw new Error('boom');
			});

			s.set(1);
			await vi.runOnlyPendingTimersAsync();
			expect(runs).toBe(2);
			expect(reportSpy).toHaveBeenCalledTimes(1);
			expect(warnSpy).not.toHaveBeenCalled();

			// Still subscribed to what it read before throwing
			s.set(2);
			await vi.runOnlyPendingTimersAsync();
			expect(runs).toBe(3);
			expect(reportSpy).toHaveBeenCalledTimes(1);
			warnSpy.mockRestore();
		});

		it('restores the execution context, so what is created afterwards is not tracked by it', async () => {
			const s = signal(0);
			globalContext.addReactivity(() => {
				if (s.get() === 1) throw new Error('boom');
			});

			s.set(1);
			await vi.runOnlyPendingTimersAsync();
			expect(globalContext.getCurrentRenderContext()).toBeNull();
			expect(globalContext.getCurrentOwner()).toBeNull();
		});

		it('throws the error from a microtask where there is no reportError', async () => {
			vi.stubGlobal('reportError', undefined);
			const microtasks: (() => void)[] = [];
			vi.stubGlobal('queueMicrotask', (task: () => void) => microtasks.push(task));
			const s = signal(0);
			let other = 0;
			globalContext.addReactivity(() => {
				if (s.get() === 1) throw new Error('boom');
			});
			globalContext.addReactivity(() => {
				other = s.get();
			});

			s.set(1);
			// The refresh itself completes; the error surfaces from the microtask it leaves behind
			await vi.runOnlyPendingTimersAsync();
			expect(other).toBe(1);
			expect(microtasks).toHaveLength(1);
			expect(() => microtasks[0]()).toThrow('boom');
		});
	});
});
