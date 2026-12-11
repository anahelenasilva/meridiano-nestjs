// Records the commit `pnpm build` compiled, so GET /api/health can report
// which commit is live (src/build-info.service.ts reads the file).
//
//   node scripts/write-build-info.mjs [out]   out defaults to dist/build-info.json
//
// A checkout with no git history still builds: the file then says
// `"commit": null`.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const outFile = process.argv[2] ?? 'dist/build-info.json';

let commit = null;
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
} catch (error) {
  const reason = error instanceof Error ? error.message.trim() : String(error);
  console.warn(
    `write-build-info: no git commit to record, writing commit null to ${outFile}: ${reason}`,
  );
}

writeFileSync(outFile, `${JSON.stringify({ commit })}\n`);
console.log(`write-build-info: commit ${commit} written to ${outFile}`);
