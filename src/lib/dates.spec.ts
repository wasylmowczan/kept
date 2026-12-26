import { describe, expect, it } from 'vitest';
import { addMonths, nlLabel, parseNL, parseTime, timeIn } from './dates';

// Monday 12 October 2026
const base = '2026-10-12';
const p = (s: string) => parseNL(s, base);

describe('parseNL', () => {
	it('understands relative words', () => {
		expect(p('today')).toEqual({ date: '2026-10-12' });
		expect(p('tonight')).toEqual({ date: '2026-10-12', evening: true });
		expect(p('tmr')).toEqual({ date: '2026-10-13' });
		expect(p('someday')).toEqual({ someday: true });
		expect(p('next week')).toEqual({ date: '2026-10-19' });
		expect(p('weekend')).toEqual({ date: '2026-10-17' });
		expect(p('eom')).toEqual({ date: '2026-10-31' });
	});
	it('understands weekdays, always in the future', () => {
		expect(p('fri')).toEqual({ date: '2026-10-16' });
		expect(p('next friday')).toEqual({ date: '2026-10-16' });
		expect(p('mon')).toEqual({ date: '2026-10-19' });
	});
	it('understands offsets', () => {
		expect(p('in 3 days')).toEqual({ date: '2026-10-15' });
		expect(p('2w')).toEqual({ date: '2026-10-26' });
		expect(p('+5')).toBeNull();
		expect(p('+5d')).toEqual({ date: '2026-10-17' });
		expect(p('in a month')).toEqual({ date: '2026-11-12' });
	});
	it('understands calendar dates, rolling past ones to next year', () => {
		expect(p('24 dec')).toEqual({ date: '2026-12-24' });
		expect(p('dec 24')).toEqual({ date: '2026-12-24' });
		expect(p('3 jan')).toEqual({ date: '2027-01-03' });
		expect(p('24.12')).toEqual({ date: '2026-12-24' });
		expect(p('1/2/2027')).toEqual({ date: '2027-02-01' });
		expect(p('2026-11-05')).toEqual({ date: '2026-11-05' });
		expect(p('20th')).toEqual({ date: '2026-10-20' });
		expect(p('5')).toEqual({ date: '2026-11-05' });
	});
	it('rejects nonsense and impossible dates', () => {
		expect(p('banana')).toBeNull();
		expect(p('31 feb')).toBeNull();
		expect(p('')).toBeNull();
	});
});

describe('parseNL with a time', () => {
	it.each([
		['fri 8pm', '2026-10-16', '20:00'],
		['tomorrow 17:30', '2026-10-13', '17:30'],
		['tomorrow at 17:30', '2026-10-13', '17:30'],
		['8pm fri', '2026-10-16', '20:00'],
		['fri at 8', '2026-10-16', '08:00'],
		['in 3 days 9am', '2026-10-15', '09:00'],
		['24 dec 5:15 pm', '2026-12-24', '17:15'],
		['24.12 noon', '2026-12-24', '12:00'],
		['2026-12-24T07:05', '2026-12-24', '07:05'],
		['Today, 12am', '2026-10-12', '00:00'],
		['today 12pm', '2026-10-12', '12:00']
	])('understands “%s”', (text, date, reminder) => {
		expect(p(text)).toEqual({ date, reminder });
	});
	it('keeps This Evening', () => {
		expect(p('tonight 8pm')).toEqual({ date: base, evening: true, reminder: '20:00' });
		expect(nlLabel(p('tonight 8pm'))).toBe('This Evening · 20:00');
	});
	it('takes a time alone as the next time the clock says so', () => {
		expect(parseNL('8pm', base, '19:59')).toEqual({ date: base, reminder: '20:00' });
		expect(parseNL('8pm', base, '20:00')).toEqual({ date: '2026-10-13', reminder: '20:00' });
	});
	it('rejects impossible times, and a time without a day', () => {
		for (const text of [
			'fri 25:00',
			'fri 13pm',
			'fri 0am',
			'fri 8:60',
			'someday 8pm',
			'banana 8pm'
		])
			expect(p(text), text).toBeNull();
	});
	it('still reads a number as a day', () => {
		expect(p('mar 5')).toEqual({ date: '2027-03-05' });
		expect(p('20')).toEqual({ date: '2026-10-20' });
	});
	it('reads a time on its own', () => {
		expect(parseTime('5:30 PM')).toBe('17:30');
		expect(parseTime('fri 8pm')).toBeNull();
		expect(parseTime('soon')).toBeNull();
	});
});

describe('timeIn', () => {
	it('gives the local time, with midnight as 00', () => {
		expect(timeIn('Europe/Warsaw', new Date('2026-07-01T22:05:00Z'))).toBe('00:05');
		expect(timeIn('Asia/Kolkata', new Date('2026-07-01T00:00:00Z'))).toBe('05:30');
	});
});

describe('addMonths', () => {
	it('clamps to the last day of shorter months', () => {
		expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
	});
});
