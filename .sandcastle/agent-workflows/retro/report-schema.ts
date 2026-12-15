import { z } from 'zod/v4';

export const retroReportSchema = z
  .strictObject({
    candidates: z
      .array(
        z.strictObject({
          title: z
            .string()
            .min(1)
            .max(120)
            .regex(/^[^\r\n]+$/)
            .describe(
              'The issue title: one plain sentence saying what is true once it is done, with no `chore(...)` prefix.',
            ),
          body: z
            .string()
            .min(1)
            .describe(
              'The issue body in Markdown, per docs/agents/issue-tracker.md: the PRs and commits it rests on, what to build, and a `## Done when` checklist.',
            ),
        }),
      )
      .describe(
        'One entry per issue to file, worst first. Empty when nothing is worth filing.',
      ),
  })
  .describe('The retro report.');
