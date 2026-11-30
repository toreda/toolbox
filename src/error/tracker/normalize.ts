const MAX_CHARS = 512;

/**
 * Strips the parts of an error message that change between occurrences of
 * the same error, so that messages which mean the same thing become equal:
 *
 * - timestamps become `<ts>`
 * - UUIDs become `<uuid>`
 * - file paths keep only their last two segments
 * - hex ids of 8 or more characters become `<hex>`
 * - numbers become `<n>`
 * - whitespace runs become one space
 *
 * The result is used to group errors, never shown.
 *
 * @category Error Tracker
 */
export function errorTrackerNormalize(message: string): string {
	if (typeof message !== 'string') {
		return '';
	}

	return (
		message
			// Bound the work before any pattern runs.
			.slice(0, MAX_CHARS * 4)
			.replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, '<ts>')
			.replace(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, '<uuid>')
			.replace(/(?:[A-Za-z]:)?(?:[\\/][\w.@~-]+){3,}/g, (path: string): string => {
				const parts = path.split(/[\\/]/).filter((part) => part.length > 0);

				return `<path>/${parts.slice(-2).join('/')}`;
			})
			.replace(/\b(?=[0-9a-fA-F]*\d)(?=[0-9a-fA-F]*[a-fA-F])[0-9a-fA-F]{8,}\b/g, '<hex>')
			.replace(/\d+(?:\.\d+)?/g, '<n>')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, MAX_CHARS)
	);
}
