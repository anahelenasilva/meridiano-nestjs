import { estimateChatTokens } from '../../shared/helpers/token-estimation';
import { TranscriptChunkingService } from './transcript-chunking.service';
import { makeChunkingService } from './test-helpers';

// Exact chunk output for small inputs. Token counts come from
// estimateChatTokens: "One two." and "Three four." are 3 each, "One two. Three
// four." is 5 and the three-sentence text is 8.
describe('TranscriptChunkingService.splitIntoChunks', () => {
  let service: TranscriptChunkingService;
  let configService: ReturnType<typeof makeChunkingService>['configService'];

  beforeEach(() => {
    ({ service, configService } = makeChunkingService());
  });

  const split = (chunkSize: number, overlap: number, text: string) => {
    configService.getYoutubeTranscriptionsChunkingConfig.mockReturnValue({
      maxTranscriptionTokens: 1,
      transcriptionChunkSize: chunkSize,
      transcriptionChunkOverlap: overlap,
    });
    return service.splitIntoChunks(text);
  };

  it('returns the normalised text as one chunk when it fits exactly', () => {
    expect(split(5, 0, '  One two.\n\n  Three four.  ')).toStrictEqual([
      { text: 'One two. Three four.', tokenCount: 5, startIndex: 0 },
    ]);
  });

  it('collapses whitespace runs and packs sentences up to the chunk size', () => {
    expect(split(6, 0, '  One two.\n\n Three four.  Five six. ')).toStrictEqual(
      [
        { text: 'One two. Three four.', tokenCount: 5, startIndex: 0 },
        { text: 'Five six.', tokenCount: 3, startIndex: 1 },
      ],
    );
  });

  it('splits after ?, ! and . and starts the next chunk with the overlap', () => {
    expect(
      split(10, 2, 'One two? Three four! Five six. Seven eight.'),
    ).toStrictEqual([
      { text: 'One two? Three four! Five six.', tokenCount: 8, startIndex: 0 },
      { text: 've six. Seven eight.', tokenCount: 5, startIndex: 1 },
    ]);
  });

  it('keeps the raw overlap window when it holds no sentence end', () => {
    expect(split(6, 3, 'One two. Three four. Five six.')).toStrictEqual([
      { text: 'One two. Three four.', tokenCount: 5, startIndex: 0 },
      { text: ' Three four. Five six.', tokenCount: 6, startIndex: 1 },
    ]);
  });

  it('starts the overlap after the first sentence end inside it', () => {
    expect(
      split(9, 4, 'Alpha beta gamma. Hi. Yo. Delta epsilon zeta.'),
    ).toStrictEqual([
      { text: 'Alpha beta gamma. Hi. Yo.', tokenCount: 7, startIndex: 0 },
      { text: 'Hi. Yo. Delta epsilon zeta.', tokenCount: 7, startIndex: 1 },
    ]);
  });

  it('collapses whitespace inside a sentence', () => {
    expect(split(100, 0, 'One\n\n two.')).toStrictEqual([
      { text: 'One two.', tokenCount: 3, startIndex: 0 },
    ]);
  });

  it('repeats the whole previous chunk when it fits in the overlap', () => {
    expect(split(5, 5, 'One two. Three four. Five six.')).toStrictEqual([
      { text: 'One two. Three four.', tokenCount: 5, startIndex: 0 },
      {
        text: 'One two. Three four. Five six.',
        tokenCount: 8,
        startIndex: 1,
      },
    ]);
  });

  it('keeps a sentence longer than the chunk size as its own chunk', () => {
    expect(
      split(3, 1, 'Alpha beta gamma delta epsilon zeta. One two.'),
    ).toStrictEqual([
      {
        text: 'Alpha beta gamma delta epsilon zeta.',
        tokenCount: 9,
        startIndex: 0,
      },
      { text: 'eta. One two.', tokenCount: 4, startIndex: 1 },
    ]);
  });

  it('numbers startIndex by chunks already emitted', () => {
    const chunks = split(3, 0, 'One two. Three four. Five six.');

    expect(chunks.map((c) => [c.text, c.startIndex])).toStrictEqual([
      ['One two.', 0],
      ['Three four.', 1],
      ['Five six.', 2],
    ]);
  });
});

describe('TranscriptChunkingService.needsChunking at the threshold', () => {
  it('does not chunk a transcript exactly at maxTranscriptionTokens', () => {
    const { service, configService } = makeChunkingService();
    const text = 'One two. Three four.';
    configService.getYoutubeTranscriptionsChunkingConfig.mockReturnValue({
      maxTranscriptionTokens: estimateChatTokens(text),
      transcriptionChunkSize: 100,
      transcriptionChunkOverlap: 0,
    });

    expect(service.needsChunking(text)).toBe(false);
  });
});
