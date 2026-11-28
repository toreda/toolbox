import {Defaults} from '../../defaults';
import {ByteWriter} from '../writer';

/**
 * A small pool of reusable `ByteWriter`s, so code that encodes often (a request
 * handler, a socket host) doesn't allocate a new buffer per payload. `take()`
 * returns a reset writer, creating one only when the pool is empty; `release()`
 * gives it back. Because writers never shrink, pooled writers settle at their
 * working size and encoding stops allocating.
 *
 * Gotchas:
 * - Owned by whoever encodes; never a global, so pools can't leak between servers
 *   or tests.
 * - Release every taken writer exactly once, in a `finally`. A writer that is
 *   never released is simply garbage-collected; it isn't an error, but it gives up
 *   the reuse.
 * - Send or copy (`toArray()`) a writer's bytes before releasing it. After release
 *   the next `take()` resets and overwrites the same buffer, so a view from
 *   `bytes()` held past release shows someone else's payload.
 * - A writer that grew very large stays large while pooled. `maxSize` and each
 *   writer's `maxCapacity` bound the memory held.
 *
 * @category Byte
 */
export class ByteWriterPool {
	private readonly free: ByteWriter[];
	private readonly maxSize: number;
	private readonly writerCapacity: number;
	private readonly writerMaxCapacity: number;

	/**
	 * @param maxSize			Writers kept for reuse. Released writers past this are dropped.
	 * @param writerCapacity	Starting capacity of each writer the pool creates.
	 * @param writerMaxCapacity	Largest capacity each writer the pool creates may grow to.
	 */
	constructor(
		maxSize: number = Defaults.Byte.PoolMaxSize,
		writerCapacity: number = Defaults.Byte.WriterInitialCapacity,
		writerMaxCapacity: number = Defaults.Byte.WriterMaxCapacity
	) {
		this.free = [];
		this.maxSize = maxSize;
		this.writerCapacity = writerCapacity;
		this.writerMaxCapacity = writerMaxCapacity;
	}

	/** Writers waiting in the pool for reuse (not the number handed out). */
	public get size(): number {
		return this.free.length;
	}

	/**
	 * Get a writer to encode into: a pooled one, reset, when available; otherwise a
	 * new one with the pool's capacities.
	 * @returns		An empty writer with `ok` set.
	 */
	public take(): ByteWriter {
		const writer = this.free.pop();
		return writer ? writer.reset() : new ByteWriter(this.writerCapacity, this.writerMaxCapacity);
	}

	/**
	 * Return a writer for reuse. Ignored when the pool is full, or when the writer is
	 * already in it, so a double release can't hand one buffer to two takers.
	 *
	 * Gotcha: the duplicate check scans the free list, `O(maxSize)`; keep `maxSize`
	 * small. A writer taken from a different pool may be released here; it joins
	 * this pool with its own capacities.
	 *
	 * @param writer	The writer to return. Don't use it after this call.
	 */
	public release(writer: ByteWriter): void {
		if (this.free.length >= this.maxSize || this.free.includes(writer)) {
			return;
		}
		this.free.push(writer);
	}
}
