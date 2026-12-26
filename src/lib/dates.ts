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
/** The time at a moment in another time zone, as 'HH:MM'. */
export const timeIn = (timeZone: string, at = new Date()) =>
	new Intl.DateTimeFormat('en-GB', {
		timeZone,
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).format(at);
/** The time now, as 'HH:MM'. */
export const clock = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
	| { date: string; evening?: boolean; reminder?: string; someday?: never }
	| { someday: true; date?: never; evening?: never; reminder?: never };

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

// 17:30, 5:30pm, 8pm, noon, and with "at" also a bare hour: at 17
const TIME = String.raw`(?:(?:at |@ ?)?(?:(\d{1,2}):(\d{2}) ?(am|pm)?|(\d{1,2}) ?(am|pm)|(noon))|(?:at |@ ?)(\d{1,2}))`;
const TIME_LAST = new RegExp(`^(?:(.*?) )?${TIME}$`);
const TIME_FIRST = new RegExp(`^${TIME} (.*)$`);

/** Reads the groups of TIME. */
function toTime([h1, min, half1, h2, half2, noon, h3]: (string | undefined)[]) {
	if (noon) return '12:00';
	const half = half1 ?? half2;
	let h = Number(h1 ?? h2 ?? h3);
	const m = Number(min ?? 0);
	if (half && (h < 1 || h > 12)) return null;
	if (half) h = (h % 12) + (half === 'pm' ? 12 : 0);
	return h < 24 && m < 60 ? `${pad(h)}:${pad(m)}` : null;
}

const tidy = (input: string) =>
	String(input || '')
		.trim()
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.replace(/,/g, '');

/** A time on its own, like "17:30" or "8pm", as 'HH:MM'. */
export function parseTime(input: string): string | null {
	const m = tidy(input).match(TIME_LAST);
	return m && !m[1] ? toTime(m.slice(2)) : null;
}

/**
 * A date as in `parseDate`, with a time before or after it if there is to be a reminder: "fri 8pm",
 * "tomorrow at 17:30". A time alone is the next time the clock says so; `now` is what it says now.
 */
export function parseNL(input: string, base = today(), now = clock()): Parsed | null {
	const s = tidy(input).replace(/^(\d{4}-\d{2}-\d{2})t(?=\d)/, '$1 ');
	const last = s.match(TIME_LAST);
	const first = last ? null : s.match(TIME_FIRST);
	if (!last && !first) return parseDate(s, base);
	const reminder = toTime(last ? last.slice(2) : first!.slice(1, -1));
	if (!reminder) return null;
	const rest = last ? last[1] : first!.at(-1);
	if (!rest) return { date: reminder > now ? base : addDays(base, 1), reminder };
	const day = parseDate(rest, base);
	return day?.date ? { ...day, reminder } : null;
}

/**
 * today, tonight, tmr, someday, fri, next fri, next week, weekend, eom,
 * in 3 days, 2w, +5, 24 dec, dec 24, 24.12, 24/12/2027, 2026-12-24, 24th
 */
function parseDate(s: string, base: string): Parsed | null {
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
	const day = p.evening ? 'This Evening' : `${fmtLong(p.date)} · ${relLabel(p.date)}`;
	return p.reminder ? `${day} · ${p.reminder}` : day;
}
