import { Innertube, YTNodes } from 'youtubei.js';
import { TranscriptService } from './transcript.service';

const segment = (startMs: string, endMs: string, text?: string) =>
  Object.assign(new YTNodes.TranscriptSegment({}), {
    start_ms: startMs,
    end_ms: endMs,
    snippet: { text },
  });

const sectionHeader = (title: string) =>
  Object.assign(new YTNodes.TranscriptSectionHeader({}), {
    start_ms: '0',
    end_ms: '5000',
    snippet: { text: title },
  });

describe('TranscriptService', () => {
  const transcriptReturns = (transcript: unknown) =>
    jest.spyOn(Innertube, 'create').mockResolvedValue({
      getInfo: jest.fn().mockResolvedValue({
        getTranscript: jest.fn().mockResolvedValue(transcript),
      }),
    } as never);

  const bodyWith = (initialSegments: unknown[]) => ({
    transcript: { content: { body: { initial_segments: initialSegments } } },
  });

  it('maps segments to items with numeric offset and duration', async () => {
    transcriptReturns(
      bodyWith([
        segment('0', '1500', 'Hello there'),
        segment('1500', '3500', 'General Kenobi'),
      ]),
    );

    await expect(
      new TranscriptService().fetchTranscript('vid1'),
    ).resolves.toEqual([
      { text: 'Hello there', offset: 0, duration: 1500 },
      { text: 'General Kenobi', offset: 1500, duration: 2000 },
    ]);
  });

  it('drops chapter headings', async () => {
    transcriptReturns(
      bodyWith([sectionHeader('Intro'), segment('0', '1500', 'Hello there')]),
    );

    await expect(
      new TranscriptService().fetchTranscript('vid1'),
    ).resolves.toEqual([{ text: 'Hello there', offset: 0, duration: 1500 }]);
  });

  it('returns an empty list when the body holds only chapter headings', async () => {
    transcriptReturns(bodyWith([sectionHeader('Intro')]));

    await expect(
      new TranscriptService().fetchTranscript('vid1'),
    ).resolves.toEqual([]);
  });

  it('turns a segment with no snippet text into an item with empty text', async () => {
    transcriptReturns(bodyWith([segment('0', '800')]));

    await expect(
      new TranscriptService().fetchTranscript('vid1'),
    ).resolves.toEqual([{ text: '', offset: 0, duration: 800 }]);
  });

  it('returns an empty list when the transcript has no body', async () => {
    transcriptReturns({ transcript: { content: {} } });

    await expect(
      new TranscriptService().fetchTranscript('vid1'),
    ).resolves.toEqual([]);
  });

  it('returns an empty list when youtubei.js returns no transcript', async () => {
    transcriptReturns(undefined);

    await expect(
      new TranscriptService().fetchTranscript('vid1'),
    ).resolves.toEqual([]);
  });

  it('creates the Innertube client once across fetches', async () => {
    const create = transcriptReturns(bodyWith([]));
    const service = new TranscriptService();

    await service.fetchTranscript('vid1');
    await service.fetchTranscript('vid2');

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('fails when Innertube.create gives no client', async () => {
    jest.spyOn(Innertube, 'create').mockResolvedValue(null as never);

    await expect(
      new TranscriptService().fetchTranscript('vid1'),
    ).rejects.toThrow(
      new Error(
        'Failed to fetch transcript for video vid1: Failed to initialize YouTube client',
      ),
    );
  });

  it('wraps a youtubei.js error with the video id', async () => {
    jest.spyOn(Innertube, 'create').mockResolvedValue({
      getInfo: jest.fn().mockRejectedValue(new Error('Video unavailable')),
    } as never);

    await expect(
      new TranscriptService().fetchTranscript('vid1'),
    ).rejects.toThrow(
      new Error('Failed to fetch transcript for video vid1: Video unavailable'),
    );
  });
});
