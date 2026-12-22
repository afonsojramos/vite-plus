/**
 * The `staged` config in `vite.config.ts`: named rules, and the same shapes as a lint-staged 17
 * configuration, so configs that `vp migrate` imports keep working.
 */

/**
 * A command to spawn. The matched files are appended as arguments.
 *
 * @example "vp check --fix"
 */
type SpawnedTask = string;

/**
 * A function that receives the matched files and returns the complete commands to spawn,
 * including any file names. It may be async. An array runs its commands in order; a nested
 * array runs its commands in parallel.
 *
 * @example (files) => `tsc --noEmit ${files.join(' ')}`
 * @example () => [['tsc', 'vitest']]
 */
type GenerateTask<Result = string | Array<string | Array<string>>> = (
  files: ReadonlyArray<string>,
) => Result | Promise<Result>;

/** Commands that run in parallel. */
type ParallelTasks = Array<SpawnedTask | GenerateTask<string>>;

/** Commands that run in order. A nested array runs its commands in parallel. */
type SequentialTasks = Array<SpawnedTask | GenerateTask<string | Array<string>> | ParallelTasks>;

interface TaskFunctionContext {
  /**
   * Record task output, formatted with Node.js `util.format()`. It is shown when the task
   * fails, or always with `--verbose`.
   */
  log: (format: unknown, ...param: Array<unknown>) => void;
}

/** A JavaScript task that runs in-process with the matched files. */
interface TaskFunction {
  title: string;
  task: (filepaths: ReadonlyArray<string>, context: TaskFunctionContext) => void | Promise<void>;
  /** A rule with `files` takes the task as its `fix` or `check`. */
  files?: never;
}

/** What a rule runs. */
type StagedTask = SpawnedTask | TaskFunction | GenerateTask | SequentialTasks;

/** A rule that says what it does. Its key is a name, not a glob. */
export interface NamedStagedRule {
  /**
   * A glob or a list of globs for the staged files that the rule handles. A `!` at the start of
   * an entry in a list excludes files.
   */
  files: string | ReadonlyArray<string>;
  /** Changes the matched files. Rules with `fix` that match the same file take turns. */
  fix?: StagedTask;
  /**
   * Only reads files. It runs instead of `fix` with `--check`, or when the rule has no `fix`. It
   * waits for every `fix` that matches one of its files or `inputs`.
   */
  check?: StagedTask;
  /**
   * Whether commands get the names of the matched files as arguments. Functions always do.
   *
   * @default true
   */
  passFiles?: boolean;
  /**
   * A glob or a list of globs for every file that decides the result of `check`, such as its
   * sources, its config, and the lockfile. When none of them changed since `check` last passed,
   * `vp staged` skips it. A `{ title, task }` object always runs.
   */
  inputs?: string | ReadonlyArray<string>;
}

export type StagedConfig = Record<string, StagedTask | NamedStagedRule> | GenerateTask;
