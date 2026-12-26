// Styles notes written in Markdown without changing them: every character of the text is kept, the
// symbols too, so a place in the styled text is the same place in the plain text.

export interface Span {
	text: string;
	/** Class names: mark (a symbol), b, i, s, hl or code. */
	cls: string;
	/** Only ever http, https or mailto. */
	href?: string;
}
export interface Line {
	/** Where the line starts in the whole text. */
	at: number;
	cls: '' | 'h1' | 'h2' | 'h3' | 'quote' | 'pre' | 'done';
	spans: Span[];
}

/** A change to a text field: replace what is between `from` and `to`, then select `sel`. */
export interface Edit {
	from: number;
	to: number;
	insert: string;
	sel: [number, number];
}

const FENCE = /^\s*```/;
const HEADING = /^#{1,6}\s+(?=\S)/;
const QUOTE = /^\s*>\s?/;
/** Indent, bullet or number, space, and the box of a task. */
const ITEM = /^(\s*)(?:([-*+])|(\d{1,9})([.)]))(\s+)(\[[ xX]\]\s+)?/;

const LINK = /\[([^[\]]+)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)?)\)/y;
const URL_START = /(?:https?:\/\/|www\.)[^\s<>]+/iy;
const WORD = /[\p{L}\p{N}_]/u;
/** Longer symbols first, as ** would otherwise be read as two of *. */
const STYLES = [
	['**', 'b'],
	['__', 'b'],
	['~~', 's'],
	['==', 'hl'],
	['*', 'i'],
	['_', 'i']
] as const;

/** The address if it is safe to open, with https:// added to www addresses. */
export function safeHref(raw: string): string | undefined {
	try {
		const url = new URL(/^www\./i.test(raw) ? 'https://' + raw : raw);
		return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined;
	} catch {
		return undefined;
	}
}

/** Leaves out punctuation that ends the sentence, and a bracket that was opened before the address. */
function trimUrl(url: string) {
	for (;;) {
		const last = url.at(-1)!;
		const unopened = last === ')' && url.split(')').length > url.split('(').length;
		if (!unopened && !'.,;:!?\'"*_~]}'.includes(last)) return url;
		url = url.slice(0, -1);
	}
}

/** Where the style with its text at `from` closes, or -1. Looks at whole runs of the symbol. */
function closing(s: string, from: number, mark: string) {
	const symbol = mark[0];
	const inWord = symbol === '_' || symbol === '=';
	let end = from + 1;
	for (;;) {
		const start = s.indexOf(symbol, end);
		if (start < 0) return -1;
		end = start + 1;
		while (s[end] === symbol) end++;
		if (/\s/.test(s[start - 1]) || (inWord && WORD.test(s[end] ?? ''))) continue;
		// Of the three in ***this***, the last one or two close the style that opened first.
		const run = end - start;
		if (mark.length === 1 ? run % 2 === 1 : run >= 2) return end - mark.length;
	}
}

/** Styles inside styles. Deeper than this is not writing any more. */
const DEEPEST = 6;

function inline(s: string, cls = '', depth = 0): Span[] {
	const out: Span[] = [];
	const add = (text: string, extra = '', href?: string) => {
		if (!text) return;
		const c = [cls, extra].filter(Boolean).join(' ');
		out.push(href ? { text, cls: c, href } : { text, cls: c });
	};
	/** Symbols without an end; the rest of the text has none either, so don't look again. */
	const never = new Set<string>();
	let plain = 0;
	let i = 0;
	const flush = () => add(s.slice(plain, i));
	const at = (re: RegExp) => {
		re.lastIndex = i;
		return re.exec(s);
	};

	while (i < s.length) {
		const c = s[i];
		if (c === '\\' && /[\\`*_~=[\]#>]/.test(s[i + 1] ?? '')) {
			i += 2;
			continue;
		}
		if (c === '`' && !never.has(c)) {
			const end = s.indexOf(c, i + 1);
			if (end > i + 1) {
				flush();
				add(c, 'mark');
				add(s.slice(i + 1, end), 'code');
				add(c, 'mark');
				plain = i = end + 1;
				continue;
			}
			if (end < 0) never.add(c);
		}
		if (c === '[') {
			const m = at(LINK);
			const href = m && safeHref(m[2]);
			if (m && href) {
				flush();
				add('[', 'mark');
				for (const x of inline(m[1])) add(x.text, x.cls, href);
				add(`](${m[2]})`, 'mark');
				plain = i += m[0].length;
				continue;
			}
		}
		if (/[hw]/i.test(c) && !WORD.test(s[i - 1] ?? '')) {
			const m = at(URL_START);
			const url = m && trimUrl(m[0]);
			const href = url && safeHref(url);
			if (url && href) {
				flush();
				add(url, '', href);
				plain = i += url.length;
				continue;
			}
		}
		const style = depth < DEEPEST && STYLES.find(([mark]) => s.startsWith(mark, i));
		if (style) {
			const [mark, name] = style;
			const from = i + mark.length;
			const inWord = (c === '_' || c === '=') && WORD.test(s[i - 1] ?? '');
			if (!never.has(mark) && !inWord && /\S/.test(s[from] ?? '')) {
				const end = closing(s, from, mark);
				if (end > from) {
					flush();
					add(mark, 'mark');
					for (const x of inline(s.slice(from, end), name, depth + 1)) add(x.text, x.cls, x.href);
					add(mark, 'mark');
					plain = i = end + mark.length;
					continue;
				}
				if (end < 0) never.add(mark);
			}
			i = from;
			continue;
		}
		i++;
	}
	flush();
	return out;
}

/** Splits a note into styled lines. Put together, the spans are exactly the text. */
export function markdown(text: string): Line[] {
	let at = 0;
	let code = false;
	return text.split('\n').map((s) => {
		const line: Line = { at, cls: '', spans: [] };
		at += s.length + 1;
		const start = (mark: string) => {
			if (mark) line.spans.push({ text: mark, cls: 'mark' });
			line.spans.push(...inline(s.slice(mark.length)));
			return line;
		};
		if (FENCE.test(s)) {
			code = !code;
			return { ...line, cls: 'pre', spans: [{ text: s, cls: 'mark' }] };
		}
		if (code) return { ...line, cls: 'pre', spans: s ? [{ text: s, cls: '' }] : [] };
		const heading = HEADING.exec(s)?.[0];
		if (heading) {
			const level = Math.min(heading.trim().length, 3) as 1 | 2 | 3;
			line.cls = `h${level}`;
			return start(heading);
		}
		const quote = QUOTE.exec(s)?.[0];
		if (quote) {
			line.cls = 'quote';
			return start(quote);
		}
		const item = ITEM.exec(s);
		if (item && /x/i.test(item[6] ?? '')) line.cls = 'done';
		return start(item?.[0] ?? '');
	});
}

/** What Enter does at the end of a list item or quote: start the next one, or end the list. */
export function continueList(text: string, pos: number): Edit | null {
	const from = text.lastIndexOf('\n', pos - 1) + 1;
	const before = text.slice(from, pos);
	const item = ITEM.exec(before);
	const mark = item?.[0] ?? QUOTE.exec(before)?.[0];
	if (!mark) return null;
	const fences = text
		.slice(0, from)
		.split('\n')
		.filter((l) => FENCE.test(l));
	if (fences.length % 2) return null;
	const end = text.indexOf('\n', pos);
	const rest = text.slice(from + mark.length, end < 0 ? undefined : end);
	if (!rest.trim()) return { from, to: from + mark.length, insert: '', sel: [from, from] };
	const next = item
		? item[1] + (item[2] ?? Number(item[3]) + 1 + item[4]) + item[5] + (item[6] ? '[ ] ' : '')
		: mark;
	const at = pos + 1 + next.length;
	return { from: pos, to: pos, insert: '\n' + next, sel: [at, at] };
}

/** Puts `mark` around what is selected, line by line, or takes it away if it is there already. */
export function toggleStyle(text: string, start: number, end: number, mark: '**' | '*'): Edit {
	const has = (stars: number) => (mark === '*' ? stars % 2 === 1 : stars >= 2);
	const n = mark.length;

	// Right around the selection, also when nothing is selected yet.
	let stars = 0;
	while (text[start - 1 - stars] === '*' && text[end + stars] === '*') stars++;
	if (has(stars)) {
		const insert = text.slice(start, end);
		return { from: start - n, to: end + n, insert, sel: [start - n, end - n] };
	}
	if (start === end)
		return { from: start, to: end, insert: mark + mark, sel: [start + n, start + n] };

	const lines = text
		.slice(start, end)
		.split('\n')
		.map((line, i) => {
			// Only the first line can start halfway, after its bullet.
			const whole = i > 0 || start === 0 || text[start - 1] === '\n';
			const lead = whole ? (ITEM.exec(line)?.[0] ?? QUOTE.exec(line)?.[0] ?? '') : '';
			const words = line.slice(lead.length);
			const body = words.trim();
			const pre = lead + words.slice(0, words.length - words.trimStart().length);
			return { pre, body, post: body ? words.slice(words.trimEnd().length) : '' };
		});
	const styled = (s: string) => {
		const a = /^\**/.exec(s)![0].length;
		const b = /\**$/.exec(s)![0].length;
		return s.length > 2 * n && has(Math.min(a, b));
	};
	const off = lines.every((l) => !l.body || styled(l.body));
	const insert = lines
		.map(({ pre, body, post }) =>
			!body ? pre : pre + (off ? body.slice(n, -n) : mark + body + mark) + post
		)
		.join('\n');
	// One line: select the words, so that pressing it again takes the style away.
	const [only] = lines;
	const one = lines.length === 1 && !off && only.body;
	const from = one ? start + only.pre.length + n : start;
	return {
		from: start,
		to: end,
		insert,
		sel: [from, one ? from + only.body.length : start + insert.length]
	};
}
