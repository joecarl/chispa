import * as fs from 'fs';
import * as path from 'path';
import { HtmlCompiler } from './html-compiler';

const ALWAYS_SKIPPED_DIRS = ['node_modules', '.git', 'dist', '.chispa'];

const TYPES_DIR = '.chispa/types';

/** Where the `.d.ts` of a template goes: `.chispa/types`, mirroring the template path under the root. */
function typesPath(filePath: string, rootDir: string): string {
	return path.join(rootDir, TYPES_DIR, path.relative(rootDir, filePath) + '.d.ts');
}

/**
 * Whether `filePath` is covered by one of the `exclude` entries (paths relative to
 * `rootDir`, directories or files). A directory entry excludes everything below it.
 */
export function isExcluded(filePath: string, rootDir: string, exclude: string[]): boolean {
	const relative = path.relative(rootDir, filePath).split(path.sep).join('/');
	return exclude.some((entry) => {
		const normalized = entry.split(path.sep).join('/').replace(/\/+$/, '');
		return relative === normalized || relative.startsWith(normalized + '/');
	});
}

/** The result of compiling a template: its module code, its typings and where they belong. */
export class CompiledTemplate {
	constructor(
		readonly filePath: string,
		readonly ts: string,
		readonly dts: string
	) {}

	/** Writes the `.d.ts` to `.chispa/types`, mirroring the template path under the root. */
	writeTypes(rootDir: string) {
		const targetPath = typesPath(this.filePath, rootDir);
		const targetDir = path.dirname(targetPath);

		if (!fs.existsSync(targetDir)) {
			fs.mkdirSync(targetDir, { recursive: true });
		}
		fs.writeFileSync(targetPath, this.dts);
	}
}

/** Compiles a template. Throws on a compile error. */
export async function compileTemplate(filePath: string, content: string): Promise<CompiledTemplate> {
	const { ts, dts } = await new HtmlCompiler(content).compile();
	return new CompiledTemplate(filePath, ts, dts);
}

/** Compiles a template and writes its types; a broken template is logged (the scan goes on). */
export async function generateTypes(filePath: string, content: string, rootDir: string) {
	try {
		const compiled = await compileTemplate(filePath, content);
		compiled.writeTypes(rootDir);
	} catch (e) {
		console.error(`[chispa] Error generating types for ${filePath}`, e);
	}
}

/**
 * Deletes the `.d.ts` of a template (one that was deleted or renamed), together with the
 * directories of `.chispa/types` it leaves empty. Does nothing if the template has no types.
 */
export function removeTypes(filePath: string, rootDir: string) {
	const targetPath = typesPath(filePath, rootDir);
	if (!fs.existsSync(targetPath)) return;
	fs.rmSync(targetPath);

	const outDir = path.join(rootDir, TYPES_DIR);
	let dir = path.dirname(targetPath);
	while (dir !== outDir && fs.readdirSync(dir).length === 0) {
		fs.rmdirSync(dir);
		dir = path.dirname(dir);
	}
}

/**
 * Deletes from `.chispa/types` the `.d.ts` whose template no longer exists. Only the file
 * counts: the types of an excluded template that is still there are kept, as it may be
 * imported (and compiled on demand).
 */
export function removeOrphanTypes(rootDir: string) {
	const outDir = path.join(rootDir, TYPES_DIR);
	if (!fs.existsSync(outDir)) return;
	for (const entry of fs.readdirSync(outDir, { recursive: true, encoding: 'utf-8' })) {
		if (!entry.endsWith('.html.d.ts')) continue;
		const templatePath = path.join(rootDir, entry.slice(0, -'.d.ts'.length));
		if (fs.existsSync(templatePath)) continue;
		console.log('Removing orphan types', path.join(outDir, entry));
		removeTypes(templatePath, rootDir);
	}
}

export async function findAndCompileHtmlFiles(dir: string, rootDir: string, exclude: string[] = []) {
	if (!fs.existsSync(dir)) return;
	const files = fs.readdirSync(dir);
	for (const file of files) {
		const fullPath = path.join(dir, file);
		if (fullPath === path.join(rootDir, 'index.html')) continue;
		if (isExcluded(fullPath, rootDir, exclude)) continue;
		if (fs.statSync(fullPath).isDirectory()) {
			if (!ALWAYS_SKIPPED_DIRS.includes(file)) {
				await findAndCompileHtmlFiles(fullPath, rootDir, exclude);
			}
		} else if (file.endsWith('.html')) {
			console.log('Generating types for', fullPath);
			const content = fs.readFileSync(fullPath, 'utf-8');
			await generateTypes(fullPath, content, rootDir);
		}
	}
}
