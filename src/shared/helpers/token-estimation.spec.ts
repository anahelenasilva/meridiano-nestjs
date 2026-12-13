import {
  estimateTokenCount,
  estimateChatTokens,
  truncateToChatTokens,
} from './token-estimation';

describe('estimateTokenCount', () => {
  describe('edge cases', () => {
    it('returns 0 for empty string', () => {
      expect(estimateTokenCount('')).toBe(0);
    });

    it('returns 0 for null', () => {
      expect(estimateTokenCount(null as unknown as string)).toBe(0);
    });

    it('returns 0 for undefined', () => {
      expect(estimateTokenCount(undefined as unknown as string)).toBe(0);
    });

    it('handles whitespace-only text', () => {
      expect(estimateTokenCount('   ')).toBe(2);
    });

    it('handles single character', () => {
      expect(estimateTokenCount('a')).toBe(1);
    });
  });

  describe('character-based estimation', () => {
    it('calculates tokens based on default charsPerToken (2.5)', () => {
      const text = 'abcdefghij';
      expect(estimateTokenCount(text)).toBe(4);
    });

    it('calculates tokens with custom charsPerToken', () => {
      const text = 'abcdefghij';
      expect(estimateTokenCount(text, 5)).toBe(2);
    });

    it('rounds up to nearest integer', () => {
      const text = 'abc';
      expect(estimateTokenCount(text, 2)).toBe(2);
    });
  });

  describe('word-based estimation', () => {
    it('counts words correctly', () => {
      const text = 'one two three four five';
      const result = estimateTokenCount(text, 100);
      expect(result).toBe(5);
    });

    it('handles multiple spaces between words', () => {
      const text = 'one   two    three';
      const result = estimateTokenCount(text, 100);
      expect(result).toBe(3);
    });

    it('handles leading and trailing whitespace', () => {
      const text = '  hello world  ';
      const result = estimateTokenCount(text, 100);
      expect(result).toBe(2);
    });
  });

  describe('punctuation handling', () => {
    it('counts punctuation and adds 0.5 tokens per punctuation mark', () => {
      const text = 'Hello, world!';
      const result = estimateTokenCount(text, 100);
      expect(result).toBe(3);
    });

    it('handles various punctuation marks', () => {
      const text = 'Hi. How are you? "Fine!" she said.';
      const result = estimateTokenCount(text, 100);
      const punctuationCount = (text.match(/[.,!?;:"'()[\]{}]/g) || []).length;
      const wordCount = text.trim().split(/\s+/).length;
      expect(result).toBe(wordCount + Math.ceil(punctuationCount * 0.5));
    });

    it('handles parentheses and brackets', () => {
      const text = '(test) [array]';
      const result = estimateTokenCount(text, 100);
      expect(result).toBe(2 + Math.ceil(4 * 0.5));
    });
  });

  describe('maximum estimation', () => {
    it('returns the maximum of char and word estimates', () => {
      const longChars = 'a'.repeat(100);
      const charEstimate = Math.ceil(100 / 2.5);
      const wordEstimate = 1;
      expect(estimateTokenCount(longChars)).toBe(
        Math.max(charEstimate, wordEstimate),
      );
    });

    it('uses word estimate when higher than char estimate', () => {
      const manyWords = 'word '.repeat(50).trim();
      const result = estimateTokenCount(manyWords, 100);
      expect(result).toBe(50);
    });
  });
});

describe('estimateChatTokens', () => {
  it('uses charsPerToken of 4', () => {
    const text = 'abcdefgh';
    expect(estimateChatTokens(text)).toBe(2);
  });

  it('returns 0 for empty string', () => {
    expect(estimateChatTokens('')).toBe(0);
  });

  it('handles typical chat message', () => {
    const text = 'Hello, how are you today?';
    const result = estimateChatTokens(text);
    expect(result).toBeGreaterThan(0);
  });
});

describe('truncateToChatTokens', () => {
  const sentences = Array.from(
    { length: 200 },
    (_, i) => `Sentence number ${i} talks about the topic.`,
  ).join(' ');

  it('returns text under the cap unchanged', () => {
    expect(truncateToChatTokens('A short text.', 1000)).toBe('A short text.');
  });

  it('cuts text over the cap at a sentence boundary', () => {
    const result = truncateToChatTokens(sentences, 100);

    expect(result.length).toBeLessThan(sentences.length);
    expect(sentences.startsWith(result)).toBe(true);
    expect(result.endsWith('topic.')).toBe(true);
  });

  it('cuts unpunctuated text at a word boundary', () => {
    const captions = 'abcdefghij '.repeat(1000);

    const result = truncateToChatTokens(captions, 100);

    expect(captions.startsWith(result)).toBe(true);
    expect(captions.charAt(result.length)).toBe(' ');
  });

  it('returns text exactly at the cap unchanged, even with a late sentence end', () => {
    const text = 'Some words here and more. End';

    expect(truncateToChatTokens(text, estimateChatTokens(text))).toBe(text);
  });

  it('cuts text with no sentence or word boundary at the target length', () => {
    expect(truncateToChatTokens('a'.repeat(100), 10)).toBe('a'.repeat(40));
  });

  it('cuts at a word boundary when the sentence end sits exactly at 80% of the target length', () => {
    const text = `${'a'.repeat(32)}. bbb ${'b'.repeat(62)}`;

    expect(truncateToChatTokens(text, 10)).toBe(`${'a'.repeat(32)}. bbb`);
  });

  it('keeps the full target length when the last word end sits exactly at 80% of it', () => {
    const text = `${'a'.repeat(32)} ${'b'.repeat(67)}`;

    expect(truncateToChatTokens(text, 10)).toBe(
      `${'a'.repeat(32)} ${'b'.repeat(7)}`,
    );
  });
});
