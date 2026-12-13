import { YoutubeTranscript } from 'youtube-transcript-plus';
import {
  YoutubeTranscriptionsAlternativeService,
  fetchPlayerWithOriginalTrackFirst,
} from './youtube-transcriptions-alternative.service';

const fetchCaptionLanguages = async (tracklist: object) => {
  jest.spyOn(global, 'fetch').mockResolvedValue(
    Response.json({
      captions: { playerCaptionsTracklistRenderer: tracklist },
    }),
  );

  const response = await fetchPlayerWithOriginalTrackFirst({
    url: 'https://www.youtube.com/youtubei/v1/player?key=key',
  });
  const player = (await response.json()) as {
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: { languageCode: string }[];
      };
    };
  };

  return player.captions.playerCaptionsTracklistRenderer.captionTracks.map(
    ({ languageCode }) => languageCode,
  );
};

describe('fetchPlayerWithOriginalTrackFirst', () => {
  it("moves the default audio track's caption track to the front", async () => {
    const languages = await fetchCaptionLanguages({
      captionTracks: [
        { languageCode: 'ar' },
        { languageCode: 'en' },
        { languageCode: 'pt' },
      ],
      audioTracks: [
        { captionTrackIndices: [0, 1, 2] },
        { captionTrackIndices: [1, 0, 2] },
      ],
      defaultAudioTrackIndex: 1,
    });

    expect(languages).toEqual(['en', 'ar', 'pt']);
  });

  it('keeps the track order when the player lists no audio tracks', async () => {
    const languages = await fetchCaptionLanguages({
      captionTracks: [{ languageCode: 'ar' }, { languageCode: 'en' }],
    });

    expect(languages).toEqual(['ar', 'en']);
  });

  it('keeps the track order when the default audio track index points past the audio tracks', async () => {
    const languages = await fetchCaptionLanguages({
      captionTracks: [{ languageCode: 'ar' }, { languageCode: 'en' }],
      audioTracks: [{ captionTrackIndices: [1] }],
      defaultAudioTrackIndex: 3,
    });

    expect(languages).toEqual(['ar', 'en']);
  });

  it('sends the method, body, user agent and headers to fetch', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(Response.json({}));

    await fetchPlayerWithOriginalTrackFirst({
      url: 'https://www.youtube.com/youtubei/v1/player',
      method: 'POST',
      body: '{"videoId":"BZxHviFY_YY"}',
      headers: { 'Content-Type': 'application/json' },
      userAgent: 'test-agent',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://www.youtube.com/youtubei/v1/player',
      {
        method: 'POST',
        body: '{"videoId":"BZxHviFY_YY"}',
        headers: {
          'User-Agent': 'test-agent',
          'Content-Type': 'application/json',
        },
      },
    );
  });

  it('returns a failed response untouched', async () => {
    const failed = new Response('rate limited', { status: 429 });
    jest.spyOn(global, 'fetch').mockResolvedValue(failed);

    await expect(
      fetchPlayerWithOriginalTrackFirst({
        url: 'https://www.youtube.com/youtubei/v1/player',
      }),
    ).resolves.toBe(failed);
  });
});

describe('YoutubeTranscriptionsAlternativeService', () => {
  const service = new YoutubeTranscriptionsAlternativeService();

  const libraryReturns = (entries: object[]) =>
    jest
      .spyOn(YoutubeTranscript, 'fetchTranscript')
      .mockResolvedValue(entries as never);

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['https://www.youtube.com/watch?v=BZxHviFY_YY&t=10', 'BZxHviFY_YY'],
    ['https://youtu.be/BZxHviFY_YY', 'BZxHviFY_YY'],
    ['  BZxHviFY_YY  ', 'BZxHviFY_YY'],
  ])('fetches the video id out of %p', async (input, id) => {
    const fetchTranscript = libraryReturns([]);

    await service.fetchTranscript(input);

    expect(fetchTranscript).toHaveBeenCalledWith(id, expect.anything());
  });

  it.each(['', 'xBZxHviFY_YY', 'BZxHviFY_YYx', 'https://example.com/a'])(
    'rejects %p as an invalid video id without calling the library',
    async (input) => {
      const fetchTranscript = libraryReturns([]);

      await expect(service.fetchTranscript(input)).rejects.toThrow(
        new Error(`Invalid YouTube video ID: ${input}`),
      );
      expect(fetchTranscript).not.toHaveBeenCalled();
    },
  );

  it('decodes named, decimal and hex HTML entities in each line', async () => {
    libraryReturns([
      {
        text: '&amp; &lt; &gt; &quot; &apos; &#39; &#128512; &#x41; &#x1F600;',
        duration: 1,
        offset: 0,
      },
    ]);

    const [item] = await service.fetchTranscript('BZxHviFY_YY');

    expect(item.text).toBe("& < > \" ' ' \u{1F600} A \u{1F600}");
  });

  it('decodes a double-encoded entity but stops after two passes', async () => {
    libraryReturns([
      { text: '&amp;lt;b&amp;gt;', duration: 1, offset: 0 },
      { text: '&amp;amp;amp;', duration: 1, offset: 1 },
      { text: '', duration: 1, offset: 2 },
    ]);

    const items = await service.fetchTranscript('BZxHviFY_YY');

    expect(items.map(({ text }) => text)).toEqual(['<b>', '&amp;', '']);
  });

  it('keeps the duration and offset, and sets a missing duration to 0', async () => {
    libraryReturns([
      { text: 'a', duration: 2.5, offset: 10 },
      { text: 'b', offset: 12.5 },
    ]);

    const items = await service.fetchTranscript('BZxHviFY_YY');

    expect(items).toStrictEqual([
      { text: 'a', duration: 2.5, offset: 10 },
      { text: 'b', duration: 0, offset: 12.5 },
    ]);
  });

  it('lets the library take the reordered first track instead of pinning a language', async () => {
    const fetchTranscript = jest.spyOn(YoutubeTranscript, 'fetchTranscript');

    await service.fetchTranscript('BZxHviFY_YY');

    expect(fetchTranscript).toHaveBeenCalledWith('BZxHviFY_YY', {
      playerFetch: fetchPlayerWithOriginalTrackFirst,
    });
  });
});
