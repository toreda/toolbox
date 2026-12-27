export class Defaults {
	/** Byte codec cursors (`ByteWriter`, `ByteReader`, `ByteWriterPool`). */
	public static Byte = {
		/** Bytes a new `ByteWriter` starts with. It doubles as needed. */
		WriterInitialCapacity: 256,
		/** Largest backing buffer a `ByteWriter` grows to (16 MiB). A write past it fails the writer. */
		WriterMaxCapacity: 16 * 1024 * 1024,
		/** Writers a `ByteWriterPool` keeps for reuse; released writers past this are dropped. */
		PoolMaxSize: 16,
		/** Largest UTF-8 byte length of a `u16`-prefixed string. */
		StringMaxBytes: 0xffff,
		/** Worst-case UTF-8 bytes per UTF-16 code unit, used to reserve space before encoding. */
		Utf8MaxBytesPerUnit: 3
	} as const;

	/** Random numbers (`Rng`, `RngDestreak`). Spec: `_specs/rng-uniform-main.md`. */
	public static Rng = {
		/** 32-bit words `Rng` draws from `crypto.getRandomValues` per refill. Each `unit()` uses two. */
		PoolSize: 256,
		/** Slices a `RngDestreak` uses when none (or an invalid count) is given. */
		DestreakStrata: 8,
		/** Most slices a `RngDestreak` supports: 2-bit levels for 16 slices fill one unsigned 32-bit state. */
		DestreakStrataMax: 16,
		/** Highest level a slice reaches. Fixed by the 2-bit packing. */
		DestreakLevelMax: 3,
		/** Chance multiplier per level when none (or an invalid one) is given. */
		DestreakWeight: 0.5,
		/**
		 * Lowest allowed multiplier. At 0.5 the least likely slice keeps at least 1/8 of the most likely
		 * slice's chance, so no outcome becomes near-certain.
		 */
		DestreakWeightMin: 0.5
	} as const;

	/** User agent parsing (`UaParser`). */
	public static Ua = {
		/**
		 * Longest user agent string `UaParser` reads, in UTF-16 code units; the rest is cut off first.
		 * The header is untrusted and some rule patterns backtrack, so this bounds the cost of one parse.
		 * Real user agents stay well below it.
		 */
		MaxLength: 512
	} as const;
}
