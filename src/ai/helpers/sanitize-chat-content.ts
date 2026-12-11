// DeepSeek rejects JSON.stringify's `\udXXX` escape of a lone surrogate with
// "unexpected end of hex escape". The SDK JSON-encodes the body itself
// (`openai/core.js:219`), so escaping anything here would reach the model doubled.
export function sanitizeChatContent(content: string): string {
  return content
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\x00')
    .join('')
    .replace(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
      '�',
    );
}
