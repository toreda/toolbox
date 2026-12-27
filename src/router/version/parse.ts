import {RouterDefaults} from '../defaults';
import type {RouterVersion} from '../version';

const VERSION_PREFIX = 'v';
const NUMBER_SEPARATOR = '.';
/** One version number: decimal digits, no leading zero except `0` itself. */
const NUMBER_PATTERN = /^(0|[1-9][0-9]*)$/;

/**
 * Parses a version path segment, `v<major>.<minor>`, such as `v1.0`.
 * Each number is decimal digits with no leading zero except `0` itself,
 * at most `RouterDefaults.maxVersionDigits` long. Anything else, including
 * a capital `V`, a sign, a missing number or a third number, is malformed
 * and returns null. Never throws.
 *
 * Spec: `_specs/router-dispatch-main.md` (Versioned Groups).
 *
 * @category Router
 */
export function routerVersionParse(segment: unknown): RouterVersion | null {
	if (typeof segment !== 'string' || !segment.startsWith(VERSION_PREFIX)) {
		return null;
	}

	const parts = segment.slice(VERSION_PREFIX.length).split(NUMBER_SEPARATOR);
	if (parts.length !== 2) {
		return null;
	}

	const major = parseNumber(parts[0]);
	const minor = parseNumber(parts[1]);
	if (major === null || minor === null) {
		return null;
	}

	return Object.freeze({major, minor});
}

function parseNumber(text: string | undefined): number | null {
	if (text === undefined || text.length > RouterDefaults.maxVersionDigits || !NUMBER_PATTERN.test(text)) {
		return null;
	}

	return Number(text);
}
