// WebVTT cue text must escape these; direction marks carry nothing readable.
// https://www.w3.org/TR/webvtt1/#cue-text
const CHARACTER_REFERENCES = new Map([
  ['&amp;', '&'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&nbsp;', ' '],
  ['&lrm;', ''],
  ['&rlm;', ''],
]);

/**
 * Only lines after a cue's timing line are speech; the header, NOTE, STYLE and
 * REGION blocks have no timing line, so they drop out.
 * https://www.w3.org/TR/webvtt1/#webvtt-cue-block
 */
export function vttToText(vtt: string): string {
  return vtt
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .flatMap((block) => {
      const lines = block.split('\n');
      const timingIndex = lines.findIndex((line) => line.includes('-->'));
      return timingIndex === -1 ? [] : lines.slice(timingIndex + 1);
    })
    .join(' ')
    .replace(/<[^>]+>/g, '')
    .replace(
      /&[a-z]+;/g,
      (reference) => CHARACTER_REFERENCES.get(reference) ?? reference,
    )
    .replace(/\s+/g, ' ')
    .trim();
}
