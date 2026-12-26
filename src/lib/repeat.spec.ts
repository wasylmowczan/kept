import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import { buildView, homeView, isToday, reschedule } from './model';
import {
	followDate,
	isOffSchedule,
	nextCopy,
	nextOccurrence,
	pause,
	repeatLabel,
	resume,
	setRule,
	upcomingDays
} from './repeat';
import { TODO_DEFAULTS, type Repeat, type RepeatDay, type Todo } from './types';

const td = '2026-10-12'; // a Monday
const todo = (o: Partial<Todo>): Todo => ({ ...TODO_DEFAULTS, ...o });
const rule = (freq: Repeat['freq'], on: RepeatDay[] = [], o: Partial<Repeat> = {}): Repeat => ({
	freq,
	interval: 1,
	mode: 'fixed',
	...(on.length ? { on } : {}),
	...o
});
const [MON, TUE, WED, FRI, SUN] = [1, 2, 3, 5, 0].map((weekday) => ({ weekday }));

describe('repeats', () => {
	it('keeps a fixed schedule and skips missed occurrences', () => {
		const t = todo({ when: '2026-09-28', repeat: { freq: 'weekly', interval: 1, mode: 'fixed' } });
		expect(nextOccurrence(t, td)).toBe('2026-10-19');
	});
	it('counts from completion when mode is after', () => {
		const t = todo({ when: '2026-09-01', repeat: { freq: 'daily', interval: 3, mode: 'after' } });
		expect(nextOccurrence(t, td)).toBe('2026-10-15');
	});
	it('keeps the reminder on the next copy', () => {
		const repeat = { freq: 'daily', interval: 1, mode: 'fixed' } as const;
		const next = nextCopy(todo({ when: td, reminder: '08:00', repeat }), td, 1);
		expect(next).toMatchObject({ when: '2026-10-13', reminder: '08:00' });
	});
	it('moves the deadline with the date and resets the checklist', () => {
		const t = todo({
			when: td,
			deadline: '2026-10-14',
			status: 'done',
			checklist: [{ id: 'a', title: 'x', done: true }],
			repeat: { freq: 'monthly', interval: 1, mode: 'fixed' }
		});
		const c = nextCopy(t, td, 1);
		expect(c.when).toBe('2026-11-12');
		expect(c.deadline).toBe('2026-11-14');
		expect(c.status).toBe('open');
		expect(c.checklist[0].done).toBe(false);
	});
	it('gives the right next date when completed early', () => {
		const t = todo({ when: '2026-10-19', repeat: rule('weekly', [MON]) });
		expect(nextOccurrence(t, td)).toBe('2026-10-26');
		expect(nextOccurrence({ ...t, repeat: rule('weekly', [], { mode: 'after' }) }, td)).toBe(
			'2026-10-19'
		);
	});
});

describe('days of a schedule', () => {
	it.each<[string, string, Repeat, string[]]>([
		[
			'several weekdays',
			td,
			rule('weekly', [FRI, MON, WED]),
			['2026-10-12', '2026-10-14', '2026-10-16', '2026-10-19']
		],
		[
			'weekdays of every other week, which ends on Sunday',
			td,
			rule('weekly', [MON, SUN], { interval: 2 }),
			['2026-10-12', '2026-10-18', '2026-10-26', '2026-11-01']
		],
		[
			'the 31st, without getting stuck on a shorter month',
			'2027-01-31',
			rule('monthly', [{ day: 31 }]),
			['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']
		],
		[
			'the last day, in a leap year',
			'2028-01-15',
			rule('monthly', [{ day: -1 }]),
			['2028-01-31', '2028-02-29', '2028-03-31']
		],
		[
			'two days that are the same one in February',
			'2027-01-30',
			rule('monthly', [{ day: 30 }, { day: 31 }]),
			['2027-01-30', '2027-01-31', '2027-02-28', '2027-03-30']
		],
		[
			'the first Monday and the last Friday',
			td,
			rule('monthly', [
				{ nth: 1, weekday: 1 },
				{ nth: -1, weekday: 5 }
			]),
			['2026-10-30', '2026-11-02', '2026-11-27', '2026-12-07']
		],
		[
			'every third month',
			'2026-11-30',
			rule('monthly', [{ day: 31 }], { interval: 3 }),
			['2026-11-30', '2027-02-28', '2027-05-31']
		],
		[
			'29 February',
			'2027-01-01',
			rule('yearly', [{ month: 2, day: 29 }]),
			['2027-02-28', '2028-02-29', '2029-02-28']
		],
		[
			'several dates in a year',
			td,
			rule('yearly', [
				{ month: 3, day: 1 },
				{ month: 12, day: 24 },
				{ month: 11, nth: 4, weekday: 4 }
			]),
			['2026-11-26', '2026-12-24', '2027-03-01', '2027-11-25']
		],
		['every third day', td, rule('daily', [], { interval: 3 }), [td, '2026-10-15', '2026-10-18']]
	])('%s', (_, from, r, days) => {
		expect(upcomingDays(from, r, days.length)).toEqual(days);
	});

	it('come back to the 31st also through copies, with a rule from before days were saved', () => {
		let t = todo({ when: '2027-01-31', repeat: rule('monthly') });
		const seen = [];
		for (let i = 0; i < 3; i++) seen.push((t = nextCopy(t, t.when!, 1)).when);
		expect(seen).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
	});
});

describe('choosing a rule', () => {
	it('keeps a date that fits, also an overdue one, and otherwise moves to the next that does', () => {
		const set = (when: string | null, on: RepeatDay[]) =>
			({ ...todo({ when }), ...setRule(todo({ when }), rule('weekly', on), td) }).when;
		expect(set(td, [MON, WED])).toBe(td);
		expect(set('2026-10-05', [MON])).toBe('2026-10-05');
		expect(set('2026-10-05', [WED])).toBe('2026-10-14');
		expect(set(null, [TUE])).toBe('2026-10-13');
		expect(set('someday', [SUN])).toBe('2026-10-18');
	});
	it('leaves a copy that was moved on its own where it is', () => {
		const r = rule('weekly', [MON], { day: td });
		const t = todo({ when: '2026-10-14', repeat: r });
		const f = setRule(t, rule('weekly', [MON]), td);
		expect(f.when).toBeUndefined();
		expect(f.repeat!.day).toBe(td);
	});
});

describe('a deadline on the repeat day', () => {
	const t = todo({ when: td });
	const early = rule('weekly', [FRI], { early: 2 });
	it('shows the to-do earlier, now and next time', () => {
		const a = { ...t, ...setRule(t, early, td) };
		expect(a).toMatchObject({ when: '2026-10-14', deadline: '2026-10-16' });
		expect(nextCopy(a, '2026-10-15', 1)).toMatchObject({
			when: '2026-10-21',
			deadline: '2026-10-23'
		});
	});
	it('never starts in the past', () => {
		const a = { ...t, ...setRule(t, { ...early, early: 30 }, td) };
		expect(a).toMatchObject({ when: td, deadline: '2026-10-16' });
	});
	it('goes away again with the setting', () => {
		const a = { ...t, ...setRule(t, early, td) };
		expect(setRule(a, rule('weekly', [FRI]), td)).toMatchObject({
			when: '2026-10-16',
			deadline: null
		});
	});
	it('counts from the completion day after completion', () => {
		const r = rule('daily', [], { mode: 'after', interval: 10, early: 3 });
		const a = { ...t, ...setRule(t, r, td) };
		expect(nextCopy(a, td, 1)).toMatchObject({ when: '2026-10-19', deadline: '2026-10-22' });
	});
});

describe('moving a repeating to-do', () => {
	const t = todo({ when: td, repeat: rule('weekly', [MON, FRI]) });
	const moved = { ...t, ...reschedule(t, { when: '2026-10-13' }) };
	it('leaves the schedule alone', () => {
		expect(isOffSchedule(moved)).toBe(true);
		expect(nextCopy(moved, '2026-10-13', 1).when).toBe('2026-10-16');
	});
	it('can move the schedule too', () => {
		const a = { ...moved, ...followDate(moved) };
		expect(a.repeat!.on).toEqual([TUE, FRI]);
		expect(isOffSchedule(a)).toBe(false);
		expect(nextCopy(a, '2026-10-16', 1).when).toBe('2026-10-20');
	});
	it.each<[string, Repeat, string, RepeatDay[]]>([
		['a day of the month', rule('monthly', [{ day: 12 }]), '2026-10-15', [{ day: 15 }]],
		[
			'a weekday of the month',
			rule('monthly', [{ nth: 2, weekday: 1 }]),
			'2026-10-30',
			[{ nth: -1, weekday: 5 }]
		],
		['a date', rule('yearly', [{ month: 10, day: 12 }]), '2026-11-02', [{ month: 11, day: 2 }]],
		['onto a day it already has', rule('weekly', [MON, FRI]), '2026-10-16', [FRI]]
	])('keeps the kind of rule: %s', (_, repeat, when, on) => {
		const a = todo({ when: td, repeat });
		expect(followDate({ ...a, ...reschedule(a, { when }) }).repeat!.on).toEqual(on);
	});
	it('has nothing to ask for a daily one, or one that counts from completion', () => {
		for (const repeat of [rule('daily'), rule('weekly', [], { mode: 'after' })]) {
			const a = todo({ when: td, repeat });
			expect(isOffSchedule({ ...a, ...reschedule(a, { when: '2026-10-15' }) })).toBe(false);
		}
	});
	it('remembers the schedule in Someday', () => {
		const a = { ...t, ...reschedule(t, { when: 'someday' }) };
		expect(nextCopy(a, '2026-10-20', 1).when).toBe('2026-10-23');
	});
});

describe('pausing', () => {
	const t = todo({ when: td, deadline: td, repeat: rule('weekly', [MON]) });
	const paused = { ...t, ...pause(t) };
	const opts = { showLogged: false, recentlyDone: new Set<string>(), pinned: new Map() };
	const inView = (type: 'today' | 'upcoming' | 'anytime' | 'repeating', a: Todo) =>
		buildView({ todos: { a }, projects: {}, areas: {}, headings: {} }, { type }, td, opts)
			.sections.filter((s) => s.items.length)
			.map((s) => s.key);

	it('takes it out of the date lists, but not out of Repeating', () => {
		expect(isToday(paused, td)).toBe(false);
		for (const a of [paused, { ...paused, when: addDays(td, 3), deadline: addDays(td, 4) }])
			for (const v of ['today', 'upcoming', 'anytime'] as const) expect(inView(v, a)).toEqual([]);
		expect(inView('repeating', paused)).toEqual(['paused']);
		expect(inView('repeating', t)).toEqual(['repeating']);
		const data = { todos: { a: paused }, projects: {}, areas: {}, headings: {} };
		expect(homeView(data, 'a', td)).toEqual({ type: 'repeating' });
	});
	it('resumes on the next day of the schedule', () => {
		const a = { ...paused, ...resume(paused, '2026-10-21') };
		expect(a).toMatchObject({ when: '2026-10-26', deadline: '2026-10-26' });
		expect(a.repeat).toEqual(rule('weekly', [MON], { day: '2026-10-26' }));
	});
	it('resumes where it was if that is not over', () => {
		expect({ ...paused, ...resume(paused, td) }.when).toBe(td);
	});
	it('keeps the rule when it is completed, and ends when it gets a date', () => {
		expect(nextCopy(paused, td, 1).repeat).toMatchObject({ paused: true, day: '2026-10-19' });
		expect(reschedule(paused, { when: td }).repeat!.paused).toBeUndefined();
		expect(reschedule(paused, { when: null }).repeat!.paused).toBe(true);
	});
});

it('lists what repeats by its next date', () => {
	const on = (when: string) => todo({ when, repeat: rule('daily') });
	const todos = { a: on('2026-11-01'), b: on(td), c: todo({ when: td }), d: on('2026-10-20') };
	const { sections } = buildView(
		{ todos, projects: {}, areas: {}, headings: {} },
		{ type: 'repeating' },
		td,
		{ showLogged: false, recentlyDone: new Set(), pinned: new Map() }
	);
	expect(sections[0].items.map((t) => t.id)).toEqual(['b', 'd', 'a']);
});

it.each<[Repeat, string]>([
	[rule('daily'), 'Daily'],
	[rule('weekly', [MON, FRI]), 'Weekly on Mon, Fri'],
	[
		rule('monthly', [{ day: 1 }, { day: 12 }, { day: 22 }]),
		'Monthly on the 1st, the 12th, the 22nd'
	],
	[
		rule('monthly', [{ day: -1 }, { nth: 1, weekday: 1 }], { interval: 2 }),
		'Every 2 months on the last day, the first Mon'
	],
	[
		rule('yearly', [
			{ month: 12, day: 24 },
			{ month: 9, nth: -1, weekday: 0 }
		]),
		'Yearly on 24 Dec, the last Sun of Sep'
	],
	[rule('daily', [], { mode: 'after', interval: 3 }), 'Every 3 days after completion']
])('describes a rule: %#', (r, text) => {
	expect(repeatLabel(r)).toBe(text);
});
