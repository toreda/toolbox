// last_review_pass: 2026-12-27T12:03:22Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown
// last_fix_pass: 2026-12-27T12:09:49Z | Michael Brich | anthropic | claude-fable-5-2 | effort=unknown

import {Defaults} from '../defaults';
import type {UaParserResult} from './parser/result';
import {UaRules} from './rules';

/**
 * Android model segment: the text after the `Android x;` (and optional
 * locale) segment, up to `;`, `)` or the end of the string. Group 1 is the
 * segment, group 2 the `;` or `)` that closed it ('' at the end of the
 * string). Covers both modern (`Android 13; SM-S918B)`) and legacy
 * (`Android 4.4.2; en-us; SM-T530 Build/KOT49H`) layouts.
 *
 * The segment is taken greedily and `androidModelOf` cuts it at `Build/`
 * in code. A lazy capture followed by `\s+Build\/` in the pattern itself
 * is cubic on a run of spaces (seconds of CPU for a 2 KB string).
 */
const ANDROID_SEGMENT_PATTERN = /\bAndroid [\d.]+;\s*(?:[a-z]{2}(?:-[A-Za-z]{2})?;\s*)?([^;)]+)([;)]?)/;

/** Token that ends the model in legacy Android user agents, when whitespace precedes it. */
const ANDROID_BUILD_TOKEN = 'Build/';
/**
 * First index `Build/` can end a model at: the model needs one character
 * and the whitespace before the token one more.
 */
const ANDROID_BUILD_MIN_INDEX = 2;
const WHITESPACE_PATTERN = /\s/;

/** Capture values that are UA structure tokens, not device models. */
const ANDROID_NON_MODELS = new Set(['Mobile', 'Tablet', 'wv']);
/** Prefix of the Firefox revision token, which can sit where a model would. */
const ANDROID_REVISION_PREFIX = 'rv:';

// Device patterns, built once. A regex literal inside a function makes a new
// RegExp object on every call.
const IPHONE_PATTERN = /\biPhone\b/;
const IPAD_PATTERN = /\biPad\b/;
const IPOD_PATTERN = /\biPod\b/;
const PLAYSTATION_PATTERN = /\bPlayStation\b/i;
const PLAYSTATION_MODEL_PATTERN = /\bPlayStation ?(5|4|3|Vita|Portable)\b/i;
const XBOX_PATTERN = /\bXbox\b/i;
const XBOX_MODEL_PATTERN = /\bXbox (Series [XS]|One)\b/i;
const NINTENDO_PATTERN = /\bNintendo (Switch|Wii ?U?|3DS)\b/i;
const WEARABLE_PATTERN = /\b(?:Apple ?Watch|Galaxy Watch|SM-R[89]\d{2})\b/i;
const CHROMECAST_PATTERN = /\bCrKey\b/;
const ROKU_PATTERN = /\bRoku\b/i;
const APPLE_TV_PATTERN = /\bApple ?TV\b/i;
const BRAVIA_PATTERN = /\bBRAVIA\b/i;
const WEBOS_PATTERN = /\b(?:web0s|webos)\b/i;
const SMART_TV_PATTERN = /\b(?:SmartTV|SMART-TV|HbbTV|NetCast|GoogleTV|Android TV|Viera|AquosBrowser|AFT[A-Z]\w+)\b/i;
const WINDOWS_PHONE_PATTERN = /\bWindows Phone\b/i;
const ANDROID_PATTERN = /\bAndroid\b/;
const MOBILE_PATTERN = /\bMobile\b/;
const TABLET_PATTERN = /\bTablet\b/;

const VERSION_UNDERSCORE = '_';
const VERSION_SEPARATOR = '.';

/**
 * The string the parser reads for a caller's value: '' for anything but a
 * string, and at most `Defaults.Ua.MaxLength` code units of a string. The
 * user agent is an untrusted header and some rule patterns backtrack, so
 * every entry point goes through here before any pattern runs.
 */
function inputOf(ua: unknown): string {
	if (typeof ua !== 'string') {
		return '';
	}

	return ua.length > Defaults.Ua.MaxLength ? ua.substring(0, Defaults.Ua.MaxLength) : ua;
}

/** Leading numeric segment of a version string, or `null`. */
function majorOf(version: string | null): number | null {
	if (version === null) {
		return null;
	}

	const major = parseInt(version, 10);
	return Number.isFinite(major) ? major : null;
}

/** Normalize a captured version: underscores (iOS/macOS) become dots. */
function versionOf(match: RegExpExecArray): string | null {
	if (typeof match[1] !== 'string') {
		return null;
	}

	return match[1].replaceAll(VERSION_UNDERSCORE, VERSION_SEPARATOR);
}

function browserOf(ua: string): UaParserResult['browser'] {
	for (const rule of UaRules.Browser) {
		const match = rule.pattern.exec(ua);
		if (!match) {
			continue;
		}

		const version = versionOf(match);
		return {name: rule.name, version: version, major: majorOf(version)};
	}

	return {name: null, version: null, major: null};
}

function engineOf(ua: string): UaParserResult['engine'] {
	for (const rule of UaRules.Engine) {
		const match = rule.pattern.exec(ua);
		if (!match) {
			continue;
		}

		return {name: rule.name, version: versionOf(match)};
	}

	return {name: null, version: null};
}

function osOf(ua: string): UaParserResult['os'] {
	for (const rule of UaRules.Os) {
		const match = rule.pattern.exec(ua);
		if (!match) {
			continue;
		}

		let version = versionOf(match);
		if (version !== null && rule.version) {
			version = rule.version(version);
		}

		return {name: rule.name, version: version};
	}

	return {name: null, version: null};
}

function cpuOf(ua: string): UaParserResult['cpu'] {
	for (const rule of UaRules.Cpu) {
		if (rule.pattern.test(ua)) {
			return {architecture: rule.architecture};
		}
	}

	return {architecture: null};
}

/** Vendor inferred from an Android model string, or `null`. */
function vendorOf(model: string): string | null {
	for (const [pattern, vendor] of UaRules.DeviceVendors) {
		if (pattern.test(model)) {
			return vendor;
		}
	}

	return null;
}

/**
 * Model named in an Android user agent, or `null`: the model segment, cut
 * at the first `Build/` that follows whitespace. A segment that neither
 * holds `Build/` nor is closed by `;` or `)` is not a model.
 */
function androidModelOf(ua: string): string | null {
	const match = ANDROID_SEGMENT_PATTERN.exec(ua);
	if (!match) {
		return null;
	}

	const segment = match[1];
	let build = segment.indexOf(ANDROID_BUILD_TOKEN, ANDROID_BUILD_MIN_INDEX);
	while (build !== -1 && !WHITESPACE_PATTERN.test(segment[build - 1])) {
		build = segment.indexOf(ANDROID_BUILD_TOKEN, build + 1);
	}

	if (build === -1 && match[2] === '') {
		return null;
	}

	const raw = (build === -1 ? segment : segment.substring(0, build)).trim();
	if (raw === '' || ANDROID_NON_MODELS.has(raw) || raw.startsWith(ANDROID_REVISION_PREFIX)) {
		return null;
	}

	return raw;
}

function deviceOf(ua: string): UaParserResult['device'] {
	// Windows Phone 8.1 user agents carry `like iPhone OS 7_0_3`, so an Apple
	// token only names the device when the Windows Phone token is absent. The
	// Windows Phone result itself is returned further down: an Xbox reports
	// `Windows Phone` too and must be matched first.
	const windowsPhone = WINDOWS_PHONE_PATTERN.test(ua);

	// Apple handhelds.
	if (!windowsPhone) {
		if (IPHONE_PATTERN.test(ua)) {
			return {vendor: 'Apple', model: 'iPhone', type: 'mobile'};
		}

		if (IPAD_PATTERN.test(ua)) {
			return {vendor: 'Apple', model: 'iPad', type: 'tablet'};
		}

		if (IPOD_PATTERN.test(ua)) {
			return {vendor: 'Apple', model: 'iPod touch', type: 'mobile'};
		}
	}

	// Consoles. Model variants are re-matched separately because UAs like
	// 'PlayStation; PlayStation 5/2.26' hit the bare token first.
	if (PLAYSTATION_PATTERN.test(ua)) {
		const model = PLAYSTATION_MODEL_PATTERN.exec(ua);
		return {
			vendor: 'Sony',
			model: model ? `PlayStation ${model[1]}` : 'PlayStation',
			type: 'console'
		};
	}

	if (XBOX_PATTERN.test(ua)) {
		const model = XBOX_MODEL_PATTERN.exec(ua);
		return {vendor: 'Microsoft', model: model ? `Xbox ${model[1]}` : 'Xbox', type: 'console'};
	}

	const nintendo = NINTENDO_PATTERN.exec(ua);
	if (nintendo) {
		return {vendor: 'Nintendo', model: nintendo[1], type: 'console'};
	}

	// Wearables.
	if (WEARABLE_PATTERN.test(ua)) {
		return {vendor: null, model: null, type: 'wearable'};
	}

	// Smart TVs & streaming devices.
	if (CHROMECAST_PATTERN.test(ua)) {
		return {vendor: 'Google', model: 'Chromecast', type: 'smarttv'};
	}

	if (ROKU_PATTERN.test(ua)) {
		return {vendor: 'Roku', model: null, type: 'smarttv'};
	}

	if (APPLE_TV_PATTERN.test(ua)) {
		return {vendor: 'Apple', model: 'Apple TV', type: 'smarttv'};
	}

	if (BRAVIA_PATTERN.test(ua)) {
		return {vendor: 'Sony', model: null, type: 'smarttv'};
	}

	if (WEBOS_PATTERN.test(ua)) {
		return {vendor: 'LG', model: null, type: 'smarttv'};
	}

	if (SMART_TV_PATTERN.test(ua)) {
		return {vendor: null, model: null, type: 'smarttv'};
	}

	// Windows Phone.
	if (windowsPhone) {
		return {vendor: null, model: null, type: 'mobile'};
	}

	// Android: model between the version segment and Build/close-paren.
	if (ANDROID_PATTERN.test(ua)) {
		const type = MOBILE_PATTERN.test(ua) ? 'mobile' : 'tablet';
		const model = androidModelOf(ua);

		return {vendor: model !== null ? vendorOf(model) : null, model: model, type: type};
	}

	// Generic structure tokens (e.g. Firefox Mobile on non-Android).
	if (MOBILE_PATTERN.test(ua)) {
		return {vendor: null, model: null, type: 'mobile'};
	}

	if (TABLET_PATTERN.test(ua)) {
		return {vendor: null, model: null, type: 'tablet'};
	}

	return {vendor: null, model: null, type: null};
}

function parse(ua?: string | null): UaParserResult {
	const value = inputOf(ua);

	return {
		ua: value,
		browser: browserOf(value),
		engine: engineOf(value),
		os: osOf(value),
		device: deviceOf(value),
		cpu: cpuOf(value)
	};
}

/**
 * Dependency-free user agent string parser covering the `ua-parser-js`
 * feature set: browser name/version/major, rendering engine, OS, device
 * vendor/model/type, and CPU architecture. `parse` returns the full
 * breakdown; the per-section helpers parse just that slice.
 *
 * Every entry point takes the user agent as untrusted input: a value that
 * is not a string parses as '', and only the first `Defaults.Ua.MaxLength`
 * code units of a string are read. Nothing here throws.
 *
 * @category UaParser
 */
export const UaParser = {
	parse,
	browser(ua?: string | null): UaParserResult['browser'] {
		return browserOf(inputOf(ua));
	},
	engine(ua?: string | null): UaParserResult['engine'] {
		return engineOf(inputOf(ua));
	},
	os(ua?: string | null): UaParserResult['os'] {
		return osOf(inputOf(ua));
	},
	device(ua?: string | null): UaParserResult['device'] {
		return deviceOf(inputOf(ua));
	},
	cpu(ua?: string | null): UaParserResult['cpu'] {
		return cpuOf(inputOf(ua));
	}
} as const;
