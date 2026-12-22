// Turns a `staged` config (named rules and lint-staged 17 shapes) into rules for the native
// engine, and runs the parts that need JavaScript: command functions and `{ title, task }` objects.
//
// Rules without functions are fully resolved here, so the engine matches files and spawns
// commands without calling back. For a rule with functions, the engine asks `resolveRule`
// once it knows the matched files, before it backs up and hides unstaged changes, which is
// when lint-staged evaluates them too.

import { format, inspect } from 'node:util';

/** One action of a step, as the native engine receives it. */
export interface StagedAction {
  /** A command. The engine appends the matched files unless `appendFiles` is false. */
  command?: string;
  appendFiles?: boolean;
  /** A `{ title, task }` object, run through `runTask`. */
  taskId?: number;
  title?: string;
}

export interface StagedRule {
  /** The name of the rule, or the glob of a lint-staged rule. */
  label: string;
  /** Globs of a named rule. Empty for a lint-staged rule. */
  files: Array<string>;
  /** Whether the commands of a named rule change files. A lint-staged rule does not say. */
  fixes?: boolean;
  /** Globs for the files that decide the result of a check. */
  inputs: Array<string>;
  /** Steps run in order; the actions of one step run in parallel. Empty for dynamic rules. */
  steps: Array<Array<StagedAction>>;
  /** The rule contains functions, so the engine calls `resolveRule` for its steps. */
  dynamic: boolean;
}

export interface StagedTaskResult {
  success: boolean;
  output: string;
}

/** An invalid `staged` config. The message is ready to print. */
export class StagedConfigError extends Error {}

/** What a command function may return. `isSequentialTasks` checks the shape at runtime. */
type CommandFunctionResult = string | ReadonlyArray<string | ReadonlyArray<string>>;

type CommandFunction = (
  files: ReadonlyArray<string>,
) => CommandFunctionResult | Promise<CommandFunctionResult>;

interface TaskObject {
  title: string;
  task: (
    files: ReadonlyArray<string>,
    context: { log: (...args: ReadonlyArray<unknown>) => void },
  ) => void | Promise<void>;
}

function isCommandFunction(value: unknown): value is CommandFunction {
  return typeof value === 'function';
}

function isTaskObject(value: unknown): value is TaskObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A string or function, or an array of them with at most one nested array, whose
 * commands run in parallel. Function results may not contain functions.
 */
function isSequentialTasks(commands: unknown, depth = 0, allowFunctions = true): boolean {
  if (Array.isArray(commands)) {
    return (
      depth < 2 &&
      commands.every((command) => isSequentialTasks(command, depth + 1, allowFunctions))
    );
  }
  return typeof commands === 'string' || (allowFunctions && typeof commands === 'function');
}

function containsFunction(value: unknown): boolean {
  return Array.isArray(value) ? value.some(containsFunction) : typeof value === 'function';
}

function configurationError(name: string, help: string, value: unknown): string {
  return `✖ Validation Error:\n\n  Invalid value for '${name}': ${inspect(value)}\n\n  ${help}`;
}

// Brace expansions with a single value, such as `*.{js}`, match nothing in picomatch. Like
// lint-staged, rewrite them and warn: `*.{js}` → `*.js`, `*.{{js,ts}}` → `*.{js,ts}`.
// Escaped braces, `${`, and escaped commas stay literal.
const INCORRECT_BRACES = /(?<![\\$])(\{)(?:(?!(?<!\\),|\.\.|\{|\}).)*?(?<!\\)(\})/g;
const DOUBLE_BRACES = /\{\{[^}{]*\}\}/;

function fixBraces(pattern: string): string {
  let output = pattern;
  for (let match = INCORRECT_BRACES.exec(output); match; match = INCORRECT_BRACES.exec(output)) {
    output = output.replace(match[0], match[0].replace('{', '').replace('}', ''));
    INCORRECT_BRACES.lastIndex = 0;
  }
  const double = DOUBLE_BRACES.exec(output)?.[0];
  if (double) {
    output = output.replace(double, double.replace('{{', '{').replace('}}', '}'));
  }
  return output;
}

/** The part of a config entry that runs, and what the entry says about it. */
interface RuleSource extends Omit<StagedRule, 'steps' | 'dynamic'> {
  value: unknown;
  passFiles: boolean;
}

/** A `NamedStagedRule` from user JavaScript, before its options are checked. */
interface UncheckedNamedRule {
  files: unknown;
  fix?: unknown;
  check?: unknown;
  passFiles?: unknown;
  inputs?: unknown;
}

const NAMED_RULE_OPTIONS = ['files', 'fix', 'check', 'passFiles', 'inputs'];

function isNamedRule(value: unknown): value is UncheckedNamedRule {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && 'files' in value;
}

/** A rule in the place of the whole config. Its options would be globs that match nothing. */
function isRuleWithoutName(config: unknown): boolean {
  return (
    isNamedRule(config) &&
    (typeof config.files === 'string' || Array.isArray(config.files)) &&
    ['fix', 'check', 'task'].some((option) => option in config)
  );
}

function isBlank(value: unknown): boolean {
  return Array.isArray(value) ? value.every(isBlank) : typeof value === 'string' && !value.trim();
}

const TASK_OBJECT_HELP = 'A function task should have a string `title` and a function `task`.';

/** Throws unless `value` is something that a rule can run. */
function checkTask(name: string, value: unknown, objectHelp = TASK_OBJECT_HELP): void {
  let help: string | undefined;
  if (Array.isArray(value)) {
    if (!isSequentialTasks(value)) {
      help =
        'Should be an array of strings or functions, or single-level nested array or strings of functions.';
    }
  } else if (isTaskObject(value)) {
    if (typeof value.title !== 'string' || typeof value.task !== 'function') {
      help = objectHelp;
    }
  } else if (typeof value !== 'string' && typeof value !== 'function') {
    help = 'Should be a string, a function, an object or an array of strings and functions.';
  }
  if (help) {
    throw new StagedConfigError(configurationError(name, help, value));
  }
}

function globsOf(name: string, value: unknown): Array<string> {
  // `Array.from` turns holes into `undefined`, which `every` would skip.
  const globs: Array<unknown> = Array.isArray(value) ? Array.from(value) : [value];
  if (!globs.every((glob) => typeof glob === 'string')) {
    throw new StagedConfigError(
      configurationError(name, 'Should be a glob or a list of globs.', value),
    );
  }
  return globs;
}

/** Reads `{ files, fix, check, passFiles, inputs }` and picks the task to run. */
function readNamedRule(name: string, rule: UncheckedNamedRule, preferCheck: boolean): RuleSource {
  const problem = (help: string) => new StagedConfigError(configurationError(name, help, rule));
  if ('task' in rule) {
    throw problem('A rule with `files` takes a function task as `fix` or `check`.');
  }
  const unknown = Object.keys(rule).find((key) => !NAMED_RULE_OPTIONS.includes(key));
  if (unknown !== undefined) {
    throw problem(
      `Unknown option \`${unknown}\`. A rule can have ${NAMED_RULE_OPTIONS.map((key) => `\`${key}\``).join(', ')}.`,
    );
  }
  const files = globsOf(`${name}.files`, rule.files);
  if (files.length === 0) {
    throw problem('`files` should have at least one glob.');
  }
  const inputs = globsOf(`${name}.inputs`, rule.inputs ?? []);
  const { passFiles = true } = rule;
  if (typeof passFiles !== 'boolean') {
    throw new StagedConfigError(
      configurationError(`${name}.passFiles`, 'Should be true or false.', passFiles),
    );
  }
  const sides = (['fix', 'check'] as const).filter(
    (side) => rule[side] !== undefined && rule[side] !== null && !isBlank(rule[side]),
  );
  for (const side of sides) {
    checkTask(`${name}.${side}`, rule[side]);
  }
  const side = preferCheck ? sides.at(-1) : sides[0];
  if (!side) {
    throw problem('A rule needs a `fix` or a `check` command.');
  }
  if (inputs.length > 0 && !sides.includes('check')) {
    throw problem('`inputs` decide when to skip `check`, and this rule has no `check` command.');
  }
  return { label: name, files, fixes: side === 'fix', inputs, passFiles, value: rule[side] };
}

type Prepared = StagedAction | Array<Prepared>;

const NESTING_HELP =
  'Commands must be strings, with at most one nested array inside the sequential task list. Function results must preserve this nesting limit.';

export class StagedRules {
  readonly rules: Array<StagedRule> = [];
  /** Warnings to print before running, such as rewritten brace patterns. */
  readonly warnings: Array<string> = [];
  private readonly values: Array<unknown> = [];
  private readonly tasks: Array<TaskObject> = [];
  private readonly passFiles: Array<boolean> = [];

  /**
   * `config` is a `StagedConfig` from user JavaScript, so its shape is checked here. With
   * `check`, rules run their `check` command instead of `fix`.
   */
  constructor(config: unknown, { check = false }: { check?: boolean } = {}) {
    // A top-level function receives every staged file.
    const entries: Array<[string, unknown]> =
      typeof config === 'function'
        ? [['*', config]]
        : config && typeof config === 'object'
          ? Object.entries(config)
          : [];
    if (typeof config !== 'function' && (!config || typeof config !== 'object')) {
      throw new StagedConfigError(
        configurationError('staged', 'The config must be an object or a function.', config),
      );
    }
    if (entries.length === 0) {
      throw new StagedConfigError('✖ The staged config should not be empty.');
    }

    if (isRuleWithoutName(config)) {
      throw new StagedConfigError(
        configurationError(
          'staged',
          'A rule with `files` needs a name, for example `staged: { lint: { files, fix } }`.',
          config,
        ),
      );
    }

    const errors: Array<string> = [];
    let usesGitAdd = false;
    for (const [key, entry] of entries) {
      let source: RuleSource;
      try {
        if (isNamedRule(entry)) {
          source = readNamedRule(key, entry, check);
          source.files = source.files.map((glob) => this.checkBraces(glob));
          source.inputs = source.inputs.map((glob) => this.checkBraces(glob));
          if (check && source.fixes) {
            this.warnings.push(
              `⚠ Rule \`${key}\` has no \`check\` command, so \`--check\` runs its \`fix\` command.\n`,
            );
          }
        } else {
          checkTask(key, entry, `An object should be a rule with \`files\`. ${TASK_OBJECT_HELP}`);
          const label = this.checkBraces(key);
          source = { label, files: [], inputs: [], passFiles: true, value: entry };
        }
      } catch (error) {
        if (!(error instanceof StagedConfigError)) {
          throw error;
        }
        errors.push(error.message);
        continue;
      }

      const rule = this.toRule(source);
      this.values.push(source.value);
      this.passFiles.push(source.passFiles);
      this.rules.push(rule);
      if (rule.steps.some((step) => step.some((action) => action.command?.includes('git add')))) {
        usesGitAdd = true;
      }
    }
    if (errors.length > 0) {
      throw new StagedConfigError(errors.join('\n\n'));
    }
    if (usesGitAdd) {
      this.warnings.push(
        '⚠ Some of your tasks use `git add` command. Please remove it from the config since all modifications made by tasks will be automatically added to the git commit index.\n',
      );
    }
  }

  /** Rewrites a glob that has braces with a single value, and warns about it. */
  private checkBraces(glob: string): string {
    const fixed = fixBraces(glob);
    if (fixed !== glob) {
      this.warnings.push(
        `⚠ Detected incorrect braces with only single value: \`${glob}\`. Reformatted as: \`${fixed}\`\n`,
      );
    }
    return fixed;
  }

  private toRule({ value, passFiles, ...about }: RuleSource): StagedRule {
    if (containsFunction(value)) {
      return { ...about, steps: [], dynamic: true };
    }
    if (isTaskObject(value)) {
      this.tasks.push(value);
      return {
        ...about,
        steps: [[{ taskId: this.tasks.length - 1, title: value.title }]],
        dynamic: false,
      };
    }
    const entries: Array<unknown> = Array.isArray(value) ? value : [value];
    const steps = entries.map((entry) =>
      (Array.isArray(entry) ? entry : [entry]).map((command) => ({
        command: String(command),
        appendFiles: passFiles,
      })),
    );
    return { ...about, steps, dynamic: false };
  }

  /**
   * Evaluate the functions of rule `index` for its matched `files` and return its steps.
   * Mirrors lint-staged's `chunkFilesForCommand`: a function receives the files and returns
   * complete commands; when one of its commands is longer than `maxArgLength`, the function
   * runs again for each half of the files. The engine chunks the files it appends to plain
   * commands itself.
   */
  async resolveRule(
    index: number,
    files: ReadonlyArray<string>,
    maxArgLength: number,
  ): Promise<Array<Array<StagedAction>>> {
    let prepared: Array<Prepared>;
    try {
      prepared = await prepare(this.values[index], [...files], maxArgLength, this.passFiles[index]);
    } catch (error) {
      if (error instanceof StagedConfigError) {
        throw error;
      }
      throw new StagedConfigError(
        `✖ The function for '${this.rules[index].label}' failed:\n\n${inspect(error)}`,
      );
    }
    // Each top-level entry is a step: a single action, or an array that runs in parallel.
    return prepared.flatMap((entry) => (Array.isArray(entry) ? entry : [entry])).map(actionsOf);
  }

  /** Run `{ title, task }` object `id` and collect what it logs. */
  async runTask(id: number, files: ReadonlyArray<string>): Promise<StagedTaskResult> {
    const output: Array<string> = [];
    const log = (...args: ReadonlyArray<unknown>) => {
      output.push(format(...args));
    };
    try {
      await this.tasks[id].task([...files], { log });
      return { success: true, output: output.join('\n').trimEnd() };
    } catch (error) {
      log('\n%O', error);
      return { success: false, output: output.join('\n').trimEnd() };
    }
  }
}

function actionsOf(entry: Prepared): Array<StagedAction> {
  return Array.isArray(entry) ? entry.flatMap(actionsOf) : [entry];
}

async function prepare(
  commands: unknown,
  files: Array<string>,
  maxArgLength: number,
  passFiles: boolean,
  depth = 0,
): Promise<Array<Prepared>> {
  const isFunction = isCommandFunction(commands);
  const resolved: unknown = isFunction ? await commands([...files]) : commands;
  if (!isSequentialTasks(resolved, depth, !isFunction)) {
    throw new StagedConfigError(
      configurationError(isFunction ? '[Function]' : '[Commands]', NESTING_HELP, resolved),
    );
  }
  if (Array.isArray(commands)) {
    const children = await Promise.all(
      commands.map((command) => prepare(command, files, maxArgLength, passFiles, depth + 1)),
    );
    return [children.flat()];
  }

  const toAction = (command: unknown): Prepared =>
    Array.isArray(command)
      ? command.map(toAction)
      : { command: String(command), appendFiles: !isFunction && passFiles };
  const prepared = toAction(resolved);
  const fits = (entry: Prepared): boolean =>
    Array.isArray(entry) ? entry.every(fits) : (entry.command?.length ?? 0) <= maxArgLength;
  if (!isFunction || files.length <= 1 || fits(prepared)) {
    return [prepared];
  }
  const middle = Math.ceil(files.length / 2);
  const halves = await Promise.all([
    prepare(commands, files.slice(0, middle), maxArgLength, passFiles, depth),
    prepare(commands, files.slice(middle), maxArgLength, passFiles, depth),
  ]);
  return halves.flat();
}
