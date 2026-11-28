import {ByteWriterPool} from '../../../src/byte/writer/pool';

describe('ByteWriterPool', () => {
	it('should hand back a released writer, reset', () => {
		const pool = new ByteWriterPool();
		const writer = pool.take();
		writer.writeU32(1);
		pool.release(writer);
		const again = pool.take();
		expect(again).toBe(writer);
		expect(again.length).toBe(0);
	});

	it('should create a writer when empty, with the configured capacity', () => {
		const pool = new ByteWriterPool(2, 64, 128);
		expect(pool.take().capacity).toBe(64);
	});

	it('should ignore a double release', () => {
		const pool = new ByteWriterPool();
		const writer = pool.take();
		pool.release(writer);
		pool.release(writer);
		expect(pool.size).toBe(1);
	});

	it('should keep at most maxSize writers', () => {
		const pool = new ByteWriterPool(1);
		pool.release(pool.take());
		pool.release(new ByteWriterPool().take());
		expect(pool.size).toBe(1);
	});
});
