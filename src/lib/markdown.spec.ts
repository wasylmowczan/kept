import { describe, expect, it } from 'vitest';
import { continueList, markdown, safeHref, toggleStyle, type Edit } from './markdown';

/** The styled parts of a one-line text, as "class:text", without the plain ones. */
const styled = (text: string) =>
	markdown(text)[0]
		.spans.filter((s) => s.cls && s.cls !== 'mark' && !s.cls.endsWith(' mark'))
		.map((s) => `${s.cls}:${s.text}`);
const links = (text: string) =>
	markdown(text).flatMap((l) =>
		l.spans.filter((s) => s.href && s.cls !== 'mark').map((s) => [s.text, s.href])
	);
const plain = (text: string) =>
	markdown(text)
		.map((l) => l.spans.map((s) => s.text).join(''))
		.join('\n');

describe('markdown', () => {
	it('keeps every character, whatever is in it', () => {
		const parts = [
			...['*', '**', '***', '_', '__', '~~', '==', '`', '```', '\\', '[', '](', ')', '(', '\n'],
			...['# ', '> ', '- ', '- [x] ', '1. ', ' ', 'a', 'é', '🙂', 'https://a.b/c', 'www.', '<b>']
		];
		let seed = 7;
		const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
		for (let i = 0; i < 5000; i++) {
			const text = Array.from({ length: random(14) }, () => parts[random(parts.length)]).join('');
			expect(plain(text)).toBe(text);
			const at = markdown(text).map((l) => l.at);
			expect(at).toEqual([0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)]);
		}
	});

	it('styles words', () => {
		expect(styled('a **bold** b')).toEqual(['b:bold']);
		expect(styled('__bold__ *it* _it_')).toEqual(['b:bold', 'i:it', 'i:it']);
		expect(styled('~~gone~~ ==bright== `x*y*`')).toEqual(['s:gone', 'hl:bright', 'code:x*y*']);
		expect(styled('***both***')).toEqual(['b i:both']);
		expect(styled('**a *b* c**')).toEqual(['b:a ', 'b i:b', 'b: c']);
		expect(styled('*a **b** c*')).toEqual(['i:a ', 'i b:b', 'i: c']);
	});

	it('leaves ordinary text alone', () => {
		for (const s of [
			'2 * 3 * 4',
			'snake_case_name',
			'a == b and c == d',
			'5* hotel',
			'\\*not\\*',
			'**',
			'****',
			'#tag',
			'-5 degrees',
			'~~ x ~~'
		])
			expect(markdown(s)[0]).toMatchObject({ cls: '', spans: [{ text: s, cls: '' }] });
	});

	it('styles lines', () => {
		const text = '# A\n## B\n#### C\n> D\n- E\n- [ ] F\n- [x] G\n12. H\n```js\n# code *x*\n```\nI';
		expect(markdown(text).map((l) => l.cls)).toEqual([
			...['h1', 'h2', 'h3', 'quote', '', '', 'done', '', 'pre', 'pre', 'pre', '']
		]);
		const marks = markdown(text).map((l) => l.spans.find((s) => s.cls === 'mark')?.text);
		expect(marks.slice(0, 8)).toEqual([
			...['# ', '## ', '#### ', '> ', '- ', '- [ ] ', '- [x] ', '12. ']
		]);
		expect(markdown(text)[9].spans).toEqual([{ text: '# code *x*', cls: '' }]);
	});

	it('finds links', () => {
		expect(links('See https://a.test/x_y_z?q=1, or (www.b.test).')).toEqual([
			['https://a.test/x_y_z?q=1', 'https://a.test/x_y_z?q=1'],
			['www.b.test', 'https://www.b.test/']
		]);
		expect(links('https://en.wikipedia.org/wiki/A_(b)')).toEqual([
			['https://en.wikipedia.org/wiki/A_(b)', 'https://en.wikipedia.org/wiki/A_(b)']
		]);
		expect(links('[the *plan*](https://a.test) **https://b.test**')).toEqual([
			['the ', 'https://a.test/'],
			['plan', 'https://a.test/'],
			['https://b.test', 'https://b.test/']
		]);
		expect(links('[mail](mailto:a@b.test)')).toEqual([['mail', 'mailto:a@b.test']]);
		expect(links('`https://a.test`')).toEqual([]);
	});

	it('never links to anything that could run code', () => {
		for (const url of [
			'javascript:alert(1)',
			'JaVaScRiPt:alert(1)',
			'data:text/html,<script>1</script>',
			'vbscript:x',
			'file:///etc/passwd',
			'/api/sync',
			'java\tscript:alert(1)'
		]) {
			expect(safeHref(url)).toBeUndefined();
			expect(links(`[x](${url}) ${url}`)).toEqual([]);
		}
	});

	it('stays fast on long notes made of symbols', () => {
		const start = performance.now();
		for (const s of ['*', '**a ', '[', '_a ', '`', '[a](', '*a* ', '==', '***a** '])
			markdown(s.repeat(50_000 / s.length));
		expect(performance.now() - start).toBeLessThan(1500);
	});
});

/** Applies an edit to text where | is the cursor or [ ] the selection, and shows the result alike. */
function edit(shown: string, fn: (text: string, start: number, end: number) => Edit | null) {
	const start = shown.search(/[|‹]/);
	const text = shown.replace(/[|‹›]/g, '');
	const end = shown.includes('›') ? shown.indexOf('›') - 1 : start;
	const e = fn(text, start, end);
	if (!e) return null;
	const next = text.slice(0, e.from) + e.insert + text.slice(e.to);
	const [a, b] = e.sel;
	return a === b
		? next.slice(0, a) + '|' + next.slice(a)
		: next.slice(0, a) + '‹' + next.slice(a, b) + '›' + next.slice(b);
}

describe('Enter in a list', () => {
	it.each([
		['- a|', '- a\n- |'],
		['x\n  * a|\ny', 'x\n  * a\n  * |\ny'],
		['9. a|', '9. a\n10. |'],
		['- [x] a|', '- [x] a\n- [ ] |'],
		['> a|', '> a\n> |'],
		['- a|b', '- a\n- |b'],
		['- a\n- |', '- a\n|'],
		['1. |', '|']
	])('%j becomes %j', (before, after) => {
		expect(edit(before, continueList)).toBe(after);
	});
	it.each(['a|', '|- a', '-|', '```\n- a|', '# a|'])('does nothing special for %j', (before) => {
		expect(edit(before, continueList)).toBe(null);
	});
});

describe('bold and italic', () => {
	const bold = (t: string, a: number, b: number) => toggleStyle(t, a, b, '**');
	const italic = (t: string, a: number, b: number) => toggleStyle(t, a, b, '*');
	it.each([
		[bold, 'a ‹b› c', 'a **‹b›** c'],
		[bold, 'a **‹b›** c', 'a ‹b› c'],
		[bold, 'a ‹**b**› c', 'a ‹b› c'],
		[bold, 'a ‹b ›c', 'a **‹b›** c'],
		[bold, 'a |', 'a **|**'],
		[bold, 'a **|**', 'a |'],
		[italic, '**‹b›**', '***‹b›***'],
		[italic, '***‹b›***', '**‹b›**'],
		[bold, '***‹b›***', '*‹b›*'],
		[bold, '‹- a\n\n- [ ] b›', '‹- **a**\n\n- [ ] **b**›'],
		[bold, '‹- **a**\n- **b**›', '‹- a\n- b›']
	] as const)('%o: %j becomes %j', (fn, before, after) => {
		expect(edit(before, fn)).toBe(after);
	});
});
