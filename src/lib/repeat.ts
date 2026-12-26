// Pure rules for repeating to-dos: which days a rule falls on, and what the next copy looks like.
import { addDays, addMonths, diffDays, ds, isDate, MO, pd, WD } from './dates';
import type { Repeat, RepeatDay, Todo } from './types';

export const isPaused = (t: Partial<Pick<Todo, 'repeat'>>) => !!t.repeat?.paused;

// ---------------------------------------------------------------- days

/** The day of a rule that a date falls on: its weekday, its day of the month, or its month and day. */
export function dayOf(date: string, freq: Repeat['freq']): RepeatDay[] {
	const d = pd(date);
	if (freq === 'daily') return [];
	if (freq === 'weekly') return [{ weekday: d.getDay() }];
	const day = { day: d.getDate() };
	return [freq === 'monthly' ? day : { month: d.getMonth() + 1, ...day }];
}

/** The date of a rule's day within the week, month or year of `date`. */
function dateIn(date: string, freq: Repeat['freq'], o: RepeatDay): string {
	const d = pd(date);
	// Weeks start on Monday.
	const fromMonday = (weekday: number) => (weekday + 6) % 7;
	if (freq === 'weekly') return addDays(date, fromMonday(o.weekday!) - fromMonday(d.getDay()));
	const y = d.getFullYear();
	const m = freq === 'yearly' ? o.month! - 1 : d.getMonth();
	const last = new Date(y, m + 1, 0);
	if (o.nth === undefined) {
		// The 31st is the last day in a shorter month.
		const day = o.day === -1 ? last.getDate() : Math.min(o.day!, last.getDate());
		return ds(new Date(y, m, day));
	}
	if (o.nth === -1) return addDays(ds(last), -((last.getDay() - o.weekday! + 7) % 7));
	const first = new Date(y, m, 1);
	return addDays(ds(first), ((o.weekday! - first.getDay() + 7) % 7) + 7 * (o.nth - 1));
}

/** `n` days, weeks, months or years later. */
function plus(date: string, freq: Repeat['freq'], n: number) {
	if (freq === 'daily') return addDays(date, n);
	if (freq === 'weekly') return addDays(date, 7 * n);
	return addMonths(date, freq === 'monthly' ? n : 12 * n);
}

/** All days of a rule in the week, month or year of `date`, in order. */
const daysIn = (date: string, r: Repeat) =>
	(r.on?.length ? r.on : dayOf(date, r.freq)).map((o) => dateIn(date, r.freq, o)).sort();

/** The next day of a fixed schedule after `date`, which is one of its days itself. */
export function stepDate(date: string, r: Repeat): string {
	const n = Math.max(1, r.interval || 1);
	if (r.freq === 'daily') return addDays(date, n);
	return daysIn(date, r).find((d) => d > date) ?? daysIn(plus(date, r.freq, n), r)[0];
}

/** The day a new schedule starts: the first of its days on or after `date`. */
export function firstDay(date: string, r: Repeat): string {
	if (r.freq === 'daily' || r.mode === 'after') return date;
	return daysIn(date, r).find((d) => d >= date) ?? daysIn(plus(date, r.freq, 1), r)[0];
}

/** The days of a schedule that starts on or after `date`. */
export function upcomingDays(date: string, r: Repeat, count: number): string[] {
	const out = [firstDay(date, r)];
	while (out.length < count) out.push(stepDate(out.at(-1)!, r));
	return out;
}

// ---------------------------------------------------------------- to-dos

/**
 * The rule of a to-do with everything filled in. Rules from before `on` and `day` existed say
 * neither: they follow the date.
 */
export function repeatOf(t: Pick<Todo, 'when' | 'repeat'>): Repeat {
	const r: Repeat = { ...t.repeat! };
	if (!r.day && isDate(t.when)) r.day = t.when;
	if (r.mode === 'after' || r.freq === 'daily') delete r.on;
	else if (!r.on?.length && r.day) r.on = dayOf(r.day, r.freq);
	return r;
}

/** When a copy for this repeat day shows up. Never before `td`, as then it would start out late. */
const showsUp = (day: string, r: Repeat, td: string) => {
	if (r.early === undefined) return day;
	const when = addDays(day, -r.early);
	return when < td ? td : when;
};

/** The dates of a copy that stands for `day`. A deadline outside the rule keeps its distance. */
function datesFor(t: Todo, r: Repeat, day: string, td: string) {
	const moved = diffDays(r.day ?? td, day);
	return {
		when: showsUp(day, r, td),
		deadline: r.early !== undefined ? day : isDate(t.deadline) ? addDays(t.deadline, moved) : null,
		repeat: { ...r, day }
	};
}

/** The repeat day of the next copy of a repeating to-do completed on `td`. */
export function nextOccurrence(t: Todo, td: string): string {
	const r = repeatOf(t);
	if (r.mode === 'after') return plus(td, r.freq, Math.max(1, r.interval || 1));
	let n = stepDate(r.day ?? td, r);
	for (let guard = 0; n <= td && guard < 5000; guard++) n = stepDate(n, r);
	return n;
}

/** The fields of the to-do that replaces a completed repeating one. */
export function nextCopy(t: Todo, td: string, now: number): Todo {
	return {
		...t,
		tags: [...t.tags],
		checklist: t.checklist.map((c) => ({ ...c, done: false })),
		...datesFor(t, repeatOf(t), nextOccurrence(t, td), td),
		inbox: false,
		status: 'open',
		completedAt: null,
		todayOrder: null,
		spawnedId: null,
		createdAt: now
	};
}

const sameRule = (a: Repeat, b: Repeat) => {
	const key = (r: Repeat) => JSON.stringify([r.freq, r.interval, r.mode, daySet(r)]);
	return key(a) === key(b);
};
const daySet = (r: Repeat) =>
	(r.on ?? []).map((o) => [o.month, o.nth, o.weekday, o.day].join()).sort();

/** The fields that give a to-do a new rule, which starts at the first of its days from now on. */
export function setRule(t: Todo, rule: Repeat, td: string): Partial<Todo> {
	const old = t.repeat ? repeatOf(t) : null;
	const r: Repeat = { ...rule };
	delete r.day;
	if (old?.paused) r.paused = true;
	const from = old?.day ?? (isDate(t.when) ? t.when : td);
	// An overdue one keeps its day if the rule still has it.
	const day =
		(old && sameRule(old, r)) || firstDay(from, r) === from
			? from
			: firstDay(from < td ? td : from, r);
	const repeat = { ...r, day };
	const f: Partial<Todo> = { repeat, inbox: false };
	if (r.early !== undefined) f.deadline = day;
	else if (old?.early !== undefined && t.deadline === old.day) f.deadline = null;
	// One that was moved on its own stays where it is, unless its day changed.
	if (!isDate(t.when) || day !== from || r.early !== old?.early) {
		f.when = showsUp(day, r, td);
		if (f.when !== t.when) f.evening = false;
	}
	return f;
}

/** Whether a to-do was moved away from its schedule, so that the schedule could follow it. */
export function isOffSchedule(t: Todo): boolean {
	const r = t.repeat;
	if (!r?.day || r.mode !== 'fixed' || !isDate(t.when)) return false;
	// Every day stays every day.
	if (r.freq === 'daily' && r.interval === 1) return false;
	return t.when !== addDays(r.day, -(r.early ?? 0));
}

/** The fields that make the schedule follow a to-do that was moved: Mondays become Tuesdays. */
export function followDate(t: Todo): Partial<Todo> {
	const r = repeatOf(t);
	if (!isDate(t.when) || !r.day) return {};
	const day = addDays(t.when, r.early ?? 0);
	if (r.on) {
		const old = r.on.findIndex((o) => dateIn(r.day!, r.freq, o) === r.day);
		const at = Math.max(0, old);
		const [to] = dayOf(day, r.freq);
		if (r.on[at].nth !== undefined) {
			const d = pd(day);
			const nth = Math.ceil(d.getDate() / 7);
			delete to.day;
			Object.assign(to, { nth: nth > 4 ? -1 : nth, weekday: d.getDay() });
		}
		const on = r.on.map((o, i) => (i === at ? to : o));
		// Two days may have become the same one.
		r.on = on.filter((o, i) => on.findIndex((x) => daysEqual(x, o)) === i);
	}
	return { repeat: { ...r, day }, ...(r.early === undefined ? {} : { deadline: day }) };
}
const daysEqual = (a: RepeatDay, b: RepeatDay) =>
	a.month === b.month && a.day === b.day && a.nth === b.nth && a.weekday === b.weekday;

export const pause = (t: Todo): Partial<Todo> => ({ repeat: { ...repeatOf(t), paused: true } });

/** Resumes at the first day of the schedule that is not over. */
export function resume(t: Todo, td: string): Partial<Todo> {
	const { paused: _, ...r } = repeatOf(t);
	if (isDate(t.when) && t.when >= td) return { repeat: r };
	let day = r.day ?? firstDay(td, r);
	if (r.mode === 'after') day = day < td ? td : day;
	else for (let guard = 0; day < td && guard < 5000; guard++) day = stepDate(day, r);
	return datesFor(t, r, day, td);
}

// ---------------------------------------------------------------- words

const nthWord = (n: number) => ['first', 'second', 'third', 'fourth'][n - 1] ?? 'last';
function ordinal(n: number) {
	const teen = n > 10 && n < 14;
	return n + ((!teen && ['th', 'st', 'nd', 'rd'][n % 10]) || 'th');
}

function dayLabel(o: RepeatDay, freq: Repeat['freq']) {
	if (freq === 'weekly') return WD[o.weekday!];
	const month = o.month ? MO[o.month - 1] : '';
	if (o.nth !== undefined)
		return `the ${nthWord(o.nth)} ${WD[o.weekday!]}` + (month && ` of ${month}`);
	if (o.day === -1) return 'the last day' + (month && ` of ${month}`);
	return month ? `${o.day} ${month}` : `the ${ordinal(o.day!)}`;
}

/** "Weekly on Mon, Wed", "Every 2 months on the last day", "Every 3 days after completion". */
export function repeatLabel(r: Repeat | null) {
	if (!r) return '';
	const n = r.interval || 1;
	const u = {
		daily: ['Daily', 'days'],
		weekly: ['Weekly', 'weeks'],
		monthly: ['Monthly', 'months'],
		yearly: ['Yearly', 'years']
	}[r.freq];
	const every = n === 1 ? u[0] : `Every ${n} ${u[1]}`;
	if (r.mode === 'after') return every + ' after completion';
	const on = (r.on ?? []).map((o) => dayLabel(o, r.freq));
	return every + (on.length ? ' on ' + on.join(', ') : '');
}
