import { extractVideoId } from './extract-video-id';

describe('extractVideoId', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['a watch URL', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['a watch URL without www', 'https://youtube.com/watch?v=dQw4w9WgXcQ'],
    ['a mobile watch URL', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ'],
    [
      'a watch URL with extra query params',
      'https://www.youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&t=42s',
    ],
    ['a short link', 'https://youtu.be/dQw4w9WgXcQ'],
    ['a short link with a timestamp', 'https://youtu.be/dQw4w9WgXcQ?t=42'],
    ['an embed URL', 'https://www.youtube.com/embed/dQw4w9WgXcQ'],
    [
      'an embed URL with a trailing path',
      'https://youtube.com/embed/dQw4w9WgXcQ/x',
    ],
    ['a /v/ URL', 'https://www.youtube.com/v/dQw4w9WgXcQ'],
  ])('returns the video id from %s', (_label, url) => {
    expect(extractVideoId(url)).toBe('dQw4w9WgXcQ');
  });

  it.each([
    ['a watch URL with no v param', 'https://www.youtube.com/watch'],
    ['an embed URL with no id', 'https://www.youtube.com/embed/'],
    ['a channel URL', 'https://www.youtube.com/@channel'],
    ['a youtube.com path that is not a video', 'https://www.youtube.com/v'],
    ['another host', 'https://vimeo.com/watch?v=dQw4w9WgXcQ'],
    ['a shorts URL', 'https://www.youtube.com/shorts/dQw4w9WgXcQ'],
    ['an embed path on another host', 'https://vimeo.com/embed/dQw4w9WgXcQ'],
    ['a /v/ path on another host', 'https://vimeo.com/v/dQw4w9WgXcQ'],
    ['a look-alike host', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ'],
  ])('returns null for %s', (_label, url) => {
    expect(extractVideoId(url)).toBeNull();
  });

  it('returns an empty id for a bare short link', () => {
    expect(extractVideoId('https://youtu.be/')).toBe('');
  });

  it('returns null and logs the URL when it cannot be parsed', () => {
    expect(extractVideoId('not a url')).toBeNull();

    expect(console.error).toHaveBeenNthCalledWith(
      1,
      'Error extracting video ID:',
      expect.objectContaining({ name: 'TypeError' }),
    );
    expect(console.error).toHaveBeenNthCalledWith(2, 'URL:', 'not a url');
  });
});
