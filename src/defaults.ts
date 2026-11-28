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
}
