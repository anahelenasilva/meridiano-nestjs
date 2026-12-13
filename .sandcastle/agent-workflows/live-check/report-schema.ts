import { z } from 'zod/v4';

export const liveCheckReportSchema = z
  .strictObject({
    verdict: z
      .enum(['pass', 'fail'])
      .describe('fail when `failures` has at least one entry.'),
    frontend_checked: z
      .boolean()
      .describe(
        'true when the frontend was opened in a browser on the live site.',
      ),
    summary: z
      .string()
      .min(1)
      .describe(
        'Markdown, a few lines: what was checked, what was skipped and why.',
      ),
    failures: z
      .array(
        z.strictObject({
          title: z
            .string()
            .min(1)
            .max(120)
            .describe(
              'The issue title: one plain sentence saying what is true once it is fixed, with no `fix(...)` prefix.',
            ),
          request: z
            .string()
            .min(1)
            // A valid URL never holds a raw `<`, `>` or backtick
            // (https://www.rfc-editor.org/rfc/rfc3986#section-2), and `-->`
            // ends an HTML comment
            // (https://html.spec.whatwg.org/multipage/syntax.html#comments).
            .regex(
              /^(?:(?:GET|POST|PUT|PATCH|DELETE|HEAD) |page )\/[!-;=?-_a-~]*$/,
            )
            .describe(
              'The method and the percent-encoded path (`GET /api/briefings`), or `page <path>` for a browser page (`page /briefings`). Write `<`, `>` and the backtick percent-encoded.',
            ),
          expected: z
            .string()
            .min(1)
            .max(500)
            .describe('The status or behaviour the change promised.'),
          actual: z
            .string()
            .min(1)
            .max(500)
            .describe(
              'What the live site did: the status and the error message, with no response data (the issue is public).',
            ),
          kind: z
            .literal('infra')
            .optional()
            .describe(
              'infra when no change to this repository can fix it: the frontend, a rate limit, a login refused with 401, the network. A person picks it up instead of the implementer.',
            ),
        }),
      )
      .describe('Failures that reproduced on a second try. Empty on a pass.'),
  })
  .describe('The live-check report.');
