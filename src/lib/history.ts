// Pure rules for undo: what one action changed, and what to put back without losing later edits.
import type { DocMap, Kind } from './types';

type Doc = DocMap[Kind];
type Fields = Record<string, unknown>;

/** One document before and after an action. Null means it did not exist. */
export interface Change {
	kind: Kind;
	id: string;
	before: Doc | null;
	after: Doc | null;
}

/** Fields that only make sense together: if one was changed again since, all are left alone. */
const TOGETHER = [
	['projectId', 'areaId', 'headingId', 'inbox'],
	['when', 'evening', 'reminder'],
	['status', 'completedAt', 'spawnedId']
];
/** Not worth an undo step. */
const IGNORED = ['view'];

/** Equal by value. The order of keys does not matter, as it can differ after a sync. */
export function same(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
	const [x, y] = [a as Fields, b as Fields];
	const keys = Object.keys(x);
	return (
		Array.isArray(a) === Array.isArray(b) &&
		keys.length === Object.keys(y).length &&
		keys.every((k) => k in y && same(x[k], y[k]))
	);
}

/** Names of the fields an action changed. */
export function changedFields({ before, after }: Change): string[] {
	if (!before || !after) return [];
	const [b, a] = [before as unknown as Fields, after as unknown as Fields];
	return Object.keys(a).filter((k) => !IGNORED.includes(k) && !same(a[k], b[k]));
}

/** The fields to put back in `now`, leaving out what was changed again since the action. */
export function fieldsToRestore(c: Change, now: Doc): Fields {
	const [b, a, n] = [c.before, c.after, now].map((d) => d as unknown as Fields);
	const untouched = (k: string) =>
		(TOGETHER.find((group) => group.includes(k)) ?? [k]).every((f) => same(n[f], a[f]));
	return Object.fromEntries(
		changedFields(c)
			.filter(untouched)
			.map((k) => [k, b[k]])
	);
}

/** Whether an action is worth undoing. Only adding things is not: undoing it would delete them. */
export const isUndoable = (changes: Change[]) =>
	changes.some((c) => c.before && (!c.after || changedFields(c).length > 0));

/** Says what was undone, e.g. "Restored “Milk”" or "Undid changes to 3 items". */
export function undoneMessage(changes: Change[]): string {
	const name = ({ kind, before }: Change) => {
		const d = before as { title: string; type?: string };
		const blank = {
			todos: 'New To-Do',
			projects: 'New Project',
			areas: 'New Area',
			headings: 'New Heading'
		}[kind];
		return `“${d.title || (d.type === 'note' ? 'New Note' : blank)}”`;
	};
	const deleted = changes.filter((c) => c.before && !c.after);
	if (deleted.length) {
		// A project is deleted together with its headings and to-dos.
		const main =
			deleted.find((c) => c.kind === 'projects' || c.kind === 'areas') ??
			deleted.find((c) => c.kind === 'headings') ??
			deleted[0];
		return deleted.length > 1 && main.kind === 'todos'
			? `Restored ${deleted.length} items`
			: `Restored ${name(main)}`;
	}
	const edited = changes.filter((c) => c.before && changedFields(c).length);
	const isOrder = (k: string) => k === 'order' || k === 'todayOrder';
	// Neighbours that only got a new number to make room are not what the action was about.
	const main = edited.filter((c) => !changedFields(c).every(isOrder));
	if (!main.length) return 'Undid the reordering';
	return main.length > 1
		? `Undid changes to ${main.length} items`
		: `Undid the change to ${name(main[0])}`;
}
