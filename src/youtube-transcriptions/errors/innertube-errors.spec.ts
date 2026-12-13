import {
  InnertubeBasicInfoError,
  InnertubeClientCreateError,
  InnertubeNoCaptionTracksError,
  InnertubeNoValidCaptionUrlError,
  InnertubeTimedTextFetchError,
  InnertubeTranscriptFetchError,
  InnertubeTranscriptParseError,
} from './innertube-errors';

const cause = new Error('socket hang up');
const url = 'https://www.youtube.com/api/timedtext?v=abc';

describe('Innertube errors', () => {
  it.each([
    [
      'InnertubeTimedTextFetchError with a status',
      () =>
        new InnertubeTimedTextFetchError({ url, videoId: 'abc', status: 403 }),
      `Failed to fetch timedtext XML for video abc from ${url} (status: 403)`,
    ],
    [
      'InnertubeTimedTextFetchError without a status',
      () => new InnertubeTimedTextFetchError({ url, videoId: 'abc' }),
      `Failed to fetch timedtext XML for video abc from ${url}`,
    ],
    [
      'InnertubeClientCreateError',
      () => new InnertubeClientCreateError({ videoId: 'abc' }),
      'Failed to create Innertube client for video abc',
    ],
    [
      'InnertubeBasicInfoError',
      () => new InnertubeBasicInfoError({ videoId: 'abc' }),
      'Failed to fetch basic info for video abc',
    ],
    [
      'InnertubeNoCaptionTracksError',
      () => new InnertubeNoCaptionTracksError({ videoId: 'abc' }),
      'No caption tracks available for video abc',
    ],
    [
      'InnertubeNoValidCaptionUrlError',
      () =>
        new InnertubeNoValidCaptionUrlError({
          videoId: 'abc',
          availableLanguages: ['en', 'pt'],
        }),
      'No valid caption URL found for video abc. Available languages: en, pt',
    ],
    [
      'InnertubeTranscriptParseError',
      () => new InnertubeTranscriptParseError({ videoId: 'abc' }),
      'Failed to parse transcript XML for video abc',
    ],
  ])('%s names the video in its message', (_label, build, message) => {
    const error = build();
    expect(error).toBeInstanceOf(InnertubeTranscriptFetchError);
    expect(error.message).toBe(message);
  });

  it.each([
    [
      'InnertubeTimedTextFetchError',
      () => new InnertubeTimedTextFetchError({ url, videoId: 'abc' }),
    ],
    [
      'InnertubeClientCreateError',
      () => new InnertubeClientCreateError({ videoId: 'abc' }),
    ],
    [
      'InnertubeBasicInfoError',
      () => new InnertubeBasicInfoError({ videoId: 'abc' }),
    ],
    [
      'InnertubeNoCaptionTracksError',
      () => new InnertubeNoCaptionTracksError({ videoId: 'abc' }),
    ],
    [
      'InnertubeNoValidCaptionUrlError',
      () =>
        new InnertubeNoValidCaptionUrlError({
          videoId: 'abc',
          availableLanguages: [],
        }),
    ],
    [
      'InnertubeTranscriptParseError',
      () => new InnertubeTranscriptParseError({ videoId: 'abc' }),
    ],
    [
      'InnertubeTranscriptFetchError',
      () => new InnertubeTranscriptFetchError('boom'),
    ],
  ])('sets name to %s', (name, build) => {
    expect(build().name).toBe(name);
  });

  it.each([
    [
      'InnertubeTimedTextFetchError',
      () => new InnertubeTimedTextFetchError({ url, videoId: 'abc', cause }),
    ],
    [
      'InnertubeClientCreateError',
      () => new InnertubeClientCreateError({ videoId: 'abc', cause }),
    ],
    [
      'InnertubeBasicInfoError',
      () => new InnertubeBasicInfoError({ videoId: 'abc', cause }),
    ],
  ])('%s keeps the cause it is given', (_label, build) => {
    expect(build().cause).toBe(cause);
  });

  it.each([
    [
      'InnertubeTimedTextFetchError',
      () => new InnertubeTimedTextFetchError({ url, videoId: 'abc' }),
    ],
    [
      'InnertubeClientCreateError',
      () => new InnertubeClientCreateError({ videoId: 'abc' }),
    ],
    [
      'InnertubeBasicInfoError',
      () => new InnertubeBasicInfoError({ videoId: 'abc' }),
    ],
  ])('%s has no own cause when none is given', (_label, build) => {
    expect(Object.prototype.hasOwnProperty.call(build(), 'cause')).toBe(false);
  });
});
