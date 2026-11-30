import {cyrb53} from '../../cyrb53';
import {errorTrackerNormalize} from './normalize';
import type {ErrorTrackerReport} from './report';

/** Separates fingerprint parts: the ASCII unit separator, removed from every part first. */
const SEP = String.fromCharCode(31);

function part(value: unknown): string {
	return typeof value === 'string' ? value.split(SEP).join(' ') : '';
}

/**
 * Computes the fingerprint that identifies an error. Two reports with the
 * same fingerprint are occurrences of one error.
 *
 * By default it is a hash of (component, errorClass, normalized message).
 * A report's `fingerprint` override replaces all three: an object override
 * is hashed with its keys sorted, so key order never matters.
 *
 * The hash is two `cyrb53` passes with different seeds, as 28 hex
 * characters. It groups errors and is not a security boundary.
 *
 * @category Error Tracker
 */
export function errorTrackerFingerprint(
	report: Pick<ErrorTrackerReport, 'component' | 'errorClass' | 'message' | 'fingerprint'>
): string {
	let input: string;

	const override = report?.fingerprint;
	if (typeof override === 'string' && override.length > 0) {
		input = ['override-text', part(override)].join(SEP);
	} else if (typeof override === 'object' && override !== null && !Array.isArray(override)) {
		const pairs = Object.keys(override)
			.sort()
			.map((key) => `${part(key)}=${part(String(override[key]))}`);
		input = ['override-keys', ...pairs].join(SEP);
	} else {
		input = [
			'default',
			part(report?.component),
			part(report?.errorClass),
			errorTrackerNormalize(part(report?.message))
		].join(SEP);
	}

	const high = cyrb53(input, 0x1f2e3d4c).toString(16).padStart(14, '0');
	const low = cyrb53(input, 0x5a6b7c8d).toString(16).padStart(14, '0');

	return `${high}${low}`;
}
