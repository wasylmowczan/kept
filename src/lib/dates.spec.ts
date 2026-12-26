import { describe, expect, it } from 'vitest';
import { addMonths, parseNL } from './dates';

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

describe('addMonths', () => {
	it('clamps to the last day of shorter months', () => {
		expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
	});
});
