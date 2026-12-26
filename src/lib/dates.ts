// Local calendar dates as 'YYYY-MM-DD' strings, plus a small natural-language parser.

const pad = (n: number) => String(n).padStart(2, '0');
export const ds = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const pd = (s: string) => {
	const [y, m, d] = s.split('-').map(Number);
	return new Date(y, m - 1, d);
};
export const today = () => ds(new Date());
/** The date at a moment in another time zone. Throws a RangeError if there is no such zone. */
export const dateIn = (timeZone: string, at = new Date()) => {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(at);
	const part = (type: string) => parts.find((p) => p.type === type)!.value;
	return `${part('year')}-${part('month')}-${part('day')}`;
};
export const addDays = (s: string, n: number) => {
	const d = pd(s);
	d.setDate(d.getDate() + n);
	return ds(d);
};
export const addMonths = (s: string, n: number) => {
	const d = pd(s);
	const day = d.getDate();
	d.setDate(1);
	d.setMonth(d.getMonth() + n);
	const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
	d.setDate(Math.min(day, last));
	return ds(d);
};
/** b − a in days. */
export const diffDays = (a: string, b: string) => Math.round((+pd(b) - +pd(a)) / 864e5);
export const isDate = (s: unknown): s is string =>
	typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

export const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WDL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MO = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];
export const MOL = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

export function fmtShort(s: string, base = today()) {
	const n = diffDays(base, s);
	const d = pd(s);
	if (n === 0) return 'Today';
	if (n === 1) return 'Tomorrow';
	if (n === -1) return 'Yesterday';
	if (n > 1 && n < 7) return WD[d.getDay()];
	const y = d.getFullYear() !== pd(base).getFullYear() ? ` ${d.getFullYear()}` : '';
	return `${WD[d.getDay()]} ${d.getDate()} ${MO[d.getMonth()]}${y}`;
}

export function fmtLong(s: string) {
	const d = pd(s);
	const y = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
	return `${WDL[d.getDay()]} ${d.getDate()} ${MOL[d.getMonth()]}${y}`;
}

export function relLabel(s: string, base = today()) {
	const n = diffDays(base, s);
	if (n === 0) return 'today';
	if (n === 1) return 'tomorrow';
	if (n === -1) return 'yesterday';
	return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

export type Parsed =
	| { date: string; evening?: boolean; someday?: never }
	| { someday: true; date?: never; evening?: never };

const DAYS: Record<string, number> = {
	sun: 0,
	sunday: 0,
	mon: 1,
	monday: 1,
	tue: 2,
	tues: 2,
	tuesday: 2,
	wed: 3,
	weds: 3,
	wednesday: 3,
	thu: 4,
	thur: 4,
	thurs: 4,
	thursday: 4,
	fri: 5,
	friday: 5,
	sat: 6,
	saturday: 6
};
const MONTHS: Record<string, number> = {
	jan: 0,
	january: 0,
	feb: 1,
	february: 1,
	mar: 2,
	march: 2,
	apr: 3,
	april: 3,
	may: 4,
	jun: 5,
	june: 5,
	jul: 6,
	july: 6,
	aug: 7,
	august: 7,
	sep: 8,
	sept: 8,
	september: 8,
	oct: 9,
	october: 9,
	nov: 10,
	november: 10,
	dec: 11,
	december: 11
};

function mk(y: number, m: number, d: number) {
	const x = new Date(y, m, d);
	return x.getMonth() === ((m % 12) + 12) % 12 && x.getDate() === d ? ds(x) : null;
}

/**
 * today, tonight, tmr, someday, fri, next fri, next week, weekend, eom,
 * in 3 days, 2w, +5, 24 dec, dec 24, 24.12, 24/12/2027, 2026-12-24, 24th
 */
export function parseNL(input: string, base = today()): Parsed | null {
	const s = String(input || '')
		.trim()
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.replace(/,/g, '');
	if (!s) return null;
	let m: RegExpMatchArray | null;
	if (/^(tod|today|now)$/.test(s)) return { date: base };
	if (/^(tonight|tonite|this evening|evening|eve)$/.test(s)) return { date: base, evening: true };
	if (/^(tom|tmr|tmrw|tomorrow|tomorow)$/.test(s)) return { date: addDays(base, 1) };
	if (/^(someday|some day|sometime|later)$/.test(s)) return { someday: true };
	if (/^(next week|nw)$/.test(s)) {
		const g = pd(base).getDay();
		return { date: addDays(base, (8 - g) % 7 || 7) };
	}
	if (s === 'next month') {
		const d = pd(base);
		return { date: ds(new Date(d.getFullYear(), d.getMonth() + 1, 1)) };
	}
	if (/^(this )?weekend$/.test(s)) {
		const g = pd(base).getDay();
		return { date: g === 6 || g === 0 ? base : addDays(base, 6 - g) };
	}
	if (/^(eom|end of month|end of the month)$/.test(s)) {
		const d = pd(base);
		return { date: ds(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
	}
	if (
		(m = s.match(
			/^(?:in )?\+?(\d+|a|an|one|two|three) ?(d|days?|w|wks?|weeks?|m|mos?|months?|y|yrs?|years?)$/
		))
	) {
		const words: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
		const n = words[m[1]] ?? Number(m[1]);
		const u = m[2][0];
		if (u === 'd') return { date: addDays(base, n) };
		if (u === 'w') return { date: addDays(base, 7 * n) };
		if (u === 'm') return { date: addMonths(base, n) };
		return { date: addMonths(base, 12 * n) };
	}
	if ((m = s.match(/^(this |next |on )?([a-z]+)$/)) && DAYS[m[2]] !== undefined) {
		const g = pd(base).getDay();
		const diff = (DAYS[m[2]] - g + 7) % 7 || 7;
		return { date: addDays(base, diff) };
	}
	const by = pd(base).getFullYear();
	const withYear = (mo: number, d: number, y?: string) => {
		if (y) {
			let yy = Number(y);
			if (yy < 100) yy += 2000;
			return mk(yy, mo, d);
		}
		let r = mk(by, mo, d);
		if (r && r < base) r = mk(by + 1, mo, d);
		return r;
	};
	if (
		(m = s.match(/^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{2,4}))?$/)) &&
		MONTHS[m[1]] !== undefined
	) {
		const r = withYear(MONTHS[m[1]], Number(m[2]), m[3]);
		if (r) return { date: r };
	}
	if (
		(m = s.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?: (\d{2,4}))?$/)) &&
		MONTHS[m[2]] !== undefined
	) {
		const r = withYear(MONTHS[m[2]], Number(m[1]), m[3]);
		if (r) return { date: r };
	}
	if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
		const r = mk(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
		if (r) return { date: r };
	}
	// Day first, as written in most of Europe: 24.12 or 24/12/2027
	if ((m = s.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/))) {
		const r = withYear(Number(m[2]) - 1, Number(m[1]), m[3]);
		if (r) return { date: r };
	}
	if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?$/))) {
		const d = pd(base);
		let r = mk(d.getFullYear(), d.getMonth(), Number(m[1]));
		if (r && r < base)
			r =
				mk(d.getFullYear(), d.getMonth() + 1, Number(m[1])) ??
				mk(d.getFullYear(), d.getMonth() + 2, Number(m[1]));
		if (r) return { date: r };
	}
	return null;
}

export function nlLabel(p: Parsed | null) {
	if (!p) return '';
	if (p.someday) return 'Someday';
	if (p.evening) return 'This Evening';
	return `${fmtLong(p.date!)} · ${relLabel(p.date!)}`;
}
