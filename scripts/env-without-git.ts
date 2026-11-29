// A git hook exports GIT_DIR and GIT_INDEX_FILE, which would point a
// throwaway repo's git calls at this checkout:
// https://git-scm.com/docs/githooks#_description
export const envWithoutGit = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);
