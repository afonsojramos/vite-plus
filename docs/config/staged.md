# Staged Config

`vp staged` reads staged-file rules exclusively from the `staged` block in `vite.config.ts`; standalone `.lintstagedrc*` and `lint-staged.config.*` files are ignored. See the [Commit Hooks](/guide/commit-hooks).

In a monorepo, `vp staged` uses the nearest `vite.config.ts` that defines `staged`, from the current directory up to the workspace root, and runs the tasks from the directory of that config, or from `--cwd` when given. A package without its own `staged` block therefore uses the root rules, as the commit hook does.

Declare rules directly or return them from a config function. Both config and task functions can be asynchronous. Vite plugin hooks cannot add or override tasks. If only a plugin provides rules, `vp staged` reports a missing `staged` block and exits with code `1`.

## Example

```ts [vite.config.ts]
import { defineConfig } from 'vite-plus';

export default defineConfig({
  staged: {
    '*': 'vp check --fix',
  },
});
```

Use per-extension globs and command arrays to run different tools by file type (`vp fmt` writes formatted files in place by default, so no `--write` flag is needed):

```ts [vite.config.ts]
import { defineConfig } from 'vite-plus';

export default defineConfig({
  staged: {
    '*.{ts,js}': ['vp lint --fix', 'vp fmt'],
    '*.{json,md}': 'vp fmt',
  },
});
```

## Named rules

A rule can also be an object with `files`. Its key is then a name, and it says which command fixes files and which one only checks them:

```ts [vite.config.ts]
import { defineConfig } from 'vite-plus';

export default defineConfig({
  staged: {
    check: {
      files: ['*.{ts,tsx,json,md}', '!*.gen.ts'],
      fix: 'vp check --fix',
      check: 'vp check',
    },
    types: {
      files: '*.{ts,tsx}',
      check: 'tsc --noEmit',
      passFiles: false,
      inputs: ['src', 'tsconfig.json', 'pnpm-lock.yaml'],
    },
  },
});
```

| Option      | Description                                                                                                                                           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `files`     | A glob or a list of globs, relative to the directory of the config, or to `--cwd`. A `!` at the start of an entry in a list excludes files. Required. |
| `fix`       | A command that may change the matched files.                                                                                                          |
| `check`     | A command that only reads files. A rule needs `fix`, `check`, or both.                                                                                |
| `passFiles` | Whether commands get the names of the matched files as arguments (default: `true`).                                                                   |
| `inputs`    | A glob or a list of globs for every file that decides the result of `check`. See [Skip checks that already passed](#skip-checks-that-already-passed). |

`fix` and `check` accept everything that a rule without a name accepts: a command, a list of commands, a function, or a `{ title, task }` object. You can use both kinds of rules in one config.

### Order

Rules run in parallel, except where one changes what another one reads:

- Rules with `fix` that match the same file take turns, in the order of the config.
- A rule with `check` waits for every `fix` rule that matches one of its files or `inputs`. It therefore checks the content that you commit.

### Check without fixing

A normal run uses the `fix` command of a rule, or `check` if the rule has no `fix`. With `vp staged --check`, it is the other way around, and the run fails if a tracked file or the index changes.

A rule that has only `fix` still runs it, and `vp staged` then undoes the change. It cannot undo the change with `--diff` or `--no-stash`, because these runs have no backup. A rule with a glob as its key runs the same command as without `--check`.

### Skip checks that already passed

`vp staged` skips a `check` with `inputs` when it already passed and none of the inputs have changed since then. It also compares the matched files, the command, the installed packages, and the environment variables `PATH`, `NODE_ENV`, `NODE_OPTIONS`, and `CI`. A `fix` command and a `{ title, task }` object always run.

List everything that the command reads, such as its config and the lockfile. If you leave out a file, the check does not run again when that file changes.

- An entry that matches a directory stands for everything in it.
- An entry without a slash matches a name in every directory below the config. Write `./tsconfig.json` for one file, and `src/` for one directory.
- An entry with a slash also selects files that Git ignores, such as `dist/**/*.d.ts`.

If `vp staged` cannot tell which files an entry selects, it prints the reason and runs the check every time. This happens, for example, when an entry matches no file. To run every check, pass `--no-cache`.
