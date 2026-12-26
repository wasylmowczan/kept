// Pure rules for the Trash: what is listed, and what comes back together.
import type { DocMap, Kind, SyncRow, TrashResponse } from './types';

/** One line in the Trash. */
export interface TrashEntry {
	kind: Kind;
	id: string;
	title: string;
	deletedAt: number;
	row: SyncRow<Kind>;
	/** For a project: the to-dos and notes that were deleted with it. */
	inside: SyncRow<'todos'>[];
	/** For a project: its headings that were deleted with it. */
	headings: SyncRow<'headings'>[];
}

/** Deleting a project sends one request per item, so they arrive a little apart. */
const TOGETHER = 60_000;

/**
 * Newest first. What was deleted together with its project is part of that project's entry. A heading
 * deleted on its own is not listed: its to-dos were kept, so there is nothing to bring back.
 */
export function trashEntries(res: TrashResponse): TrashEntry[] {
	const taken = new Set<string>();
	const projects = res.projects.map((p): TrashEntry => {
		const withIt = (x: { projectId: string | null; updatedAt: number }) =>
			x.projectId === p.id && Math.abs(x.updatedAt - p.updatedAt) <= TOGETHER;
		const inside = res.todos.filter(withIt);
		for (const t of inside) taken.add(t.id);
		return entry('projects', p, p.title || 'New Project', inside, res.headings.filter(withIt));
	});
	return [
		...projects,
		...res.areas.map((a) => entry('areas', a, a.title || 'New Area')),
		...res.todos
			.filter((t) => !taken.has(t.id))
			.map((t) => entry('todos', t, t.title || (t.type === 'note' ? 'New Note' : 'New To-Do')))
	].sort((a, b) => b.deletedAt - a.deletedAt);
}

const entry = <K extends Kind>(
	kind: K,
	row: SyncRow<K>,
	title: string,
	inside: SyncRow<'todos'>[] = [],
	headings: SyncRow<'headings'>[] = []
): TrashEntry => ({ kind, id: row.id, title, deletedAt: row.updatedAt, row, inside, headings });

/** The document in a row, without what only the server needs. */
export function docOf<K extends Kind>(row: SyncRow<K>): DocMap[K] {
	const { id: _id, updatedAt: _u, deleted: _d, ...doc } = row;
	return doc as unknown as DocMap[K];
}
