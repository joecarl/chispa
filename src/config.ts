// Engine settings. Mutable, like `ChispaDebugConfig`; change them before mounting.
export const ChispaConfig = {
	// Maximum number of passes a scheduled refresh may run before it is aborted with a
	// warning. Guards against unbounded reactivity cascades; raise it only when a
	// legitimate cascade needs more passes (tests lower it to exercise the guard).
	maxScheduleIterations: 100,
};

// Development diagnostics. Everything is off by default so that a production bundle
// never logs anything unless asked to; see `enableDebugging` below.
export const ChispaDebugConfig = {
	// Warns when a reactivity (computed, effect, binding) is created outside of any component or reactive scope
	enableReactivityWarnings: false,
	// Warns when a `data-cb` element has no binding at any level and is therefore not rendered
	enableMissingBindingWarnings: false,
	// Warns when a computed/effect/binding reads no signal on its first evaluation and will therefore never re-run
	enableInertReactivityWarnings: false,
	// Logs every component mount and unmount to the console
	enableMountLogging: false,
	// Warns when the catalog of the current language has no (non-empty) value for a key, so the source text is shown instead
	enableMissingTranslationWarnings: false,
	// Keeps the `data-cb` attribute of the template on the rendered elements, so that tests and screenshots can select by it
	enableDataCbAttributes: false,
	// Avisa cuando la función de key de una lista devuelve la misma key para dos items, de modo que solo se muestra el primero
	enableDuplicateKeyWarnings: false,
};

/**
 * Turns on the development warnings that are reliable in any application (missing
 * `data-cb` bindings, inert reactivities, missing translations and repeated list keys) and
 * keeps the `data-cb` attributes in the DOM. The noisier diagnostics (`enableReactivityWarnings`,
 * `enableMountLogging`) stay off unless passed in `overrides`.
 *
 * Chispa does not detect the environment: guard the call yourself so that production
 * builds drop it entirely, e.g. in `main.ts`:
 *
 *     if (import.meta.env.DEV) enableDebugging();
 */
export function enableDebugging(overrides: Partial<typeof ChispaDebugConfig> = {}) {
	Object.assign(ChispaDebugConfig, {
		enableMissingBindingWarnings: true,
		enableInertReactivityWarnings: true,
		enableMissingTranslationWarnings: true,
		enableDataCbAttributes: true,
		enableDuplicateKeyWarnings: true,
		...overrides,
	});
}
