import { mapWithConcurrency } from './map-with-concurrency';

describe('mapWithConcurrency', () => {
  it('returns the results in input order', async () => {
    const delays = [30, 10, 20];

    const results = await mapWithConcurrency(
      delays,
      2,
      (ms) =>
        new Promise<number>((resolve) => setTimeout(() => resolve(ms), ms)),
    );

    expect(results).toEqual([30, 10, 20]);
  });

  it('never runs more than the limit at once', async () => {
    let running = 0;
    let peak = 0;

    await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
    });

    expect(peak).toBe(3);
  });

  it('calls the function once per item', async () => {
    const fn = jest.fn((n: number) => Promise.resolve(n * 2));

    await expect(mapWithConcurrency([1, 2], 5, fn)).resolves.toEqual([2, 4]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('resolves an empty list without calling the function', async () => {
    const fn = jest.fn();

    await expect(mapWithConcurrency([], 5, fn)).resolves.toEqual([]);
    expect(fn).not.toHaveBeenCalled();
  });
});
