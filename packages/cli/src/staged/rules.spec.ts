import { describe, expect, it } from 'vite-plus/test';

import type { StagedConfig } from '../staged-config.ts';
import { StagedConfigError, StagedRules } from './rules.ts';

// Gives functions in test configs their parameter types.
function rulesFor(config: StagedConfig): StagedRules {
  return new StagedRules(config);
}

// Takes shapes that the config types reject. JavaScript users can still write them.
function withRule(rule: unknown): () => StagedRules {
  return () => new StagedRules({ lint: rule });
}

describe('StagedRules', () => {
  it('describes string and array rules without JavaScript callbacks', () => {
    const { rules } = rulesFor({
      '*.ts': 'vp check --fix',
      '*.md': ['vp fmt', ['echo a', 'echo b'], 'git diff --check'],
    });

    expect(rules).toEqual([
      {
        label: '*.ts',
        files: [],
        inputs: [],
        steps: [[{ command: 'vp check --fix', appendFiles: true }]],
        dynamic: false,
      },
      {
        label: '*.md',
        files: [],
        inputs: [],
        steps: [
          [{ command: 'vp fmt', appendFiles: true }],
          [
            { command: 'echo a', appendFiles: true },
            { command: 'echo b', appendFiles: true },
          ],
          [{ command: 'git diff --check', appendFiles: true }],
        ],
        dynamic: false,
      },
    ]);
  });

  it('marks rules with functions as dynamic, and a top-level function as `*`', () => {
    expect(rulesFor({ '*.ts': ['vp fmt', () => 'tsc'] }).rules[0].dynamic).toBe(true);
    expect(rulesFor(() => 'tsc').rules).toEqual([
      { label: '*', files: [], inputs: [], steps: [], dynamic: true },
    ]);
  });

  it('rewrites single-value braces and warns, as lint-staged does', () => {
    const staged = rulesFor({ '*.{js}': 'a', '*.{{js,ts}}': 'b', '*.{js,ts}': 'c' });

    expect(staged.rules.map((rule) => rule.label)).toEqual(['*.js', '*.{js,ts}', '*.{js,ts}']);
    expect(staged.warnings).toHaveLength(2);
    expect(staged.warnings[0]).toContain('`*.{js}`. Reformatted as: `*.js`');
  });

  it('reads named rules, and runs `check` instead of `fix` with `--check`', () => {
    const sources = ['*.ts', '!*.gen.ts'] as const;
    const config: StagedConfig = {
      lint: { files: sources, fix: 'vp lint --fix', check: 'vp lint' },
      types: {
        files: '*.{ts}',
        check: 'tsc --noEmit',
        passFiles: false,
        inputs: ['src', 'tsconfig.json'],
      },
      '*.md': 'vp fmt',
    };

    const lint = { label: 'lint', files: ['*.ts', '!*.gen.ts'], inputs: [], dynamic: false };
    const types = {
      label: 'types',
      files: ['*.ts'],
      fixes: false,
      inputs: ['src', 'tsconfig.json'],
      steps: [[{ command: 'tsc --noEmit', appendFiles: false }]],
      dynamic: false,
    };
    const markdown = {
      label: '*.md',
      files: [],
      inputs: [],
      steps: [[{ command: 'vp fmt', appendFiles: true }]],
      dynamic: false,
    };
    const staged = rulesFor(config);
    expect(staged.rules).toEqual([
      { ...lint, fixes: true, steps: [[{ command: 'vp lint --fix', appendFiles: true }]] },
      types,
      markdown,
    ]);
    expect(staged.warnings).toHaveLength(1);
    expect(staged.warnings[0]).toContain('`*.{ts}`. Reformatted as: `*.ts`');
    expect(new StagedRules(config, { check: true }).rules).toEqual([
      { ...lint, fixes: false, steps: [[{ command: 'vp lint', appendFiles: true }]] },
      types,
      markdown,
    ]);
  });

  it('warns when `--check` has to run `fix`', () => {
    const config: StagedConfig = { format: { files: '*', fix: 'vp fmt' } };

    expect(rulesFor(config).warnings).toEqual([]);
    const staged = new StagedRules(config, { check: true });
    expect(staged.rules[0].fixes).toBe(true);
    expect(staged.warnings[0]).toContain('Rule `format` has no `check` command');
  });

  it('runs functions and task objects of named rules', async () => {
    const staged = rulesFor({
      lint: {
        files: '*.ts',
        fix: ['vp fmt', (files) => `eslint ${files.join(' ')}`],
        passFiles: false,
      },
      locales: { files: '*.json', check: { title: 'Validate', task: () => {} } },
    });

    expect(staged.rules[0]).toMatchObject({ label: 'lint', dynamic: true });
    expect(await staged.resolveRule(0, ['/r/a.ts'], 1000)).toEqual([
      [{ command: 'vp fmt', appendFiles: false }],
      [{ command: 'eslint /r/a.ts', appendFiles: false }],
    ]);
    expect(staged.rules[1].steps).toEqual([[{ taskId: 0, title: 'Validate' }]]);
  });

  it('says what is wrong with a named rule', () => {
    expect(withRule({ files: '*', check: 'a', file: '*' })).toThrow('Unknown option `file`');
    expect(withRule({ files: [], check: 'a' })).toThrow('at least one glob');
    expect(withRule({ files: 1, check: 'a' })).toThrow("Invalid value for 'lint.files'");
    expect(withRule({ files: '*', check: 'a', inputs: [1] })).toThrow(
      "Invalid value for 'lint.inputs'",
    );
    expect(withRule({ files: '*', check: 'a', passFiles: 'no' })).toThrow(
      "Invalid value for 'lint.passFiles'",
    );
    expect(withRule({ files: '*', check: 42 })).toThrow("Invalid value for 'lint.check'");
    expect(withRule({ files: '*', fix: ' ', check: [] })).toThrow('needs a `fix` or a `check`');
    expect(withRule({ files: '*', fix: 'a', inputs: 'src' })).toThrow('has no `check` command');
    expect(withRule({ fix: 'a' })).toThrow('should be a rule with `files`');
    expect(withRule({ files: '*', fix: { files: '*', fix: 'a' } })).toThrow(
      'should have a string `title`',
    );
    expect(withRule({ files: '*', title: 'a', task: () => {} })).toThrow(
      'takes a function task as `fix` or `check`',
    );
    // eslint-disable-next-line no-sparse-arrays
    expect(withRule({ files: ['*.ts', , '*.md'], check: 'a' })).toThrow(
      "Invalid value for 'lint.files'",
    );
    expect(() => new StagedRules({ files: '*', check: 'a' })).toThrow('needs a name');
    expect(() => new StagedRules({ files: ['*'], title: 'a', task: () => {} })).toThrow(
      'needs a name',
    );
  });

  it('accepts `files`, `fix`, and `check` as names of rules', () => {
    const rule = { files: '*', check: 'a' };

    expect(rulesFor({ files: rule, fix: rule, check: rule }).rules).toHaveLength(3);
  });

  it('rejects invalid values with every validation error', () => {
    // Parsed JSON stands in for a config written in JavaScript without types.
    const invalid: unknown = JSON.parse(
      '{ "*.ts": 42, "*.md": [["a", ["too deep"]]], "*.css": { "title": "missing task" } }',
    );
    const create = () => new StagedRules(invalid);

    expect(create).toThrow(StagedConfigError);
    expect(create).toThrow(/Invalid value for '\*\.ts'/);
    expect(create).toThrow(/Invalid value for '\*\.md'/);
    expect(create).toThrow(/Invalid value for '\*\.css'/);
    expect(() => new StagedRules({})).toThrow('should not be empty');
  });

  it('resolves functions with lint-staged nesting: arrays run in order, nested arrays in parallel', async () => {
    const staged = rulesFor({
      '*': [
        'vp fmt',
        (files) => `eslint ${files.join(' ')}`,
        () => ['tsc', 'vitest'],
        ['echo a', () => 'echo b'],
      ],
    });

    expect(await staged.resolveRule(0, ['/r/a.ts'], 1000)).toEqual([
      [{ command: 'vp fmt', appendFiles: true }],
      [{ command: 'eslint /r/a.ts', appendFiles: false }],
      // A function inside the array returns a parallel group, like lint-staged.
      [
        { command: 'tsc', appendFiles: false },
        { command: 'vitest', appendFiles: false },
      ],
      [
        { command: 'echo a', appendFiles: true },
        { command: 'echo b', appendFiles: false },
      ],
    ]);
  });

  it('resolves a top-level function that returns sequential and parallel commands', async () => {
    const staged = rulesFor(async () => ['tsc', ['vitest', 'vp lint']]);

    expect(await staged.resolveRule(0, ['/r/a.ts'], 1000)).toEqual([
      [{ command: 'tsc', appendFiles: false }],
      [
        { command: 'vitest', appendFiles: false },
        { command: 'vp lint', appendFiles: false },
      ],
    ]);
  });

  it('evaluates a function again for each half of the files when its command is too long', async () => {
    const calls: Array<ReadonlyArray<string>> = [];
    const staged = rulesFor({
      '*': (files) => {
        calls.push(files);
        return `lint ${files.join(' ')}`;
      },
    });

    const steps = await staged.resolveRule(0, ['aaaa', 'bbbb', 'cccc', 'dddd'], 15);

    expect(steps).toEqual([
      [{ command: 'lint aaaa bbbb', appendFiles: false }],
      [{ command: 'lint cccc dddd', appendFiles: false }],
    ]);
    expect(calls).toEqual([
      ['aaaa', 'bbbb', 'cccc', 'dddd'],
      ['aaaa', 'bbbb'],
      ['cccc', 'dddd'],
    ]);
  });

  it('rejects function results that nest too deeply', async () => {
    // The config types reject this shape; JavaScript users can still write it.
    const staged = new StagedRules({ '*': [() => [['too', 'deep']]] });

    await expect(staged.resolveRule(0, ['a'], 1000)).rejects.toThrow(StagedConfigError);
  });

  it('runs task objects and reports what they log', async () => {
    const staged = rulesFor({
      '*.ts': {
        title: 'Count files',
        task: (files, { log }) => {
          log('checked %d file(s)', files.length);
        },
      },
      '*.md': {
        title: 'Fail',
        task: () => {
          throw new Error('broken docs');
        },
      },
    });

    expect(staged.rules[0].steps).toEqual([[{ taskId: 0, title: 'Count files' }]]);
    expect(await staged.runTask(0, ['a.ts', 'b.ts'])).toEqual({
      success: true,
      output: 'checked 2 file(s)',
    });
    const failed = await staged.runTask(1, ['a.md']);
    expect(failed.success).toBe(false);
    expect(failed.output).toContain('broken docs');
  });

  it('names the rule when a function command throws', async () => {
    const staged = rulesFor({
      '*.ts': () => {
        throw new TypeError('boom');
      },
    });

    const failure = staged.resolveRule(0, ['a.ts'], 1000);
    await expect(failure).rejects.toThrow(StagedConfigError);
    await expect(failure).rejects.toThrow(
      /The function for '\*\.ts' failed:[\s\S]*TypeError: boom/,
    );
  });

  it('warns about `git add`, which staging makes unnecessary', () => {
    expect(rulesFor({ '*.ts': ['vp fmt', 'git add'] }).warnings).toEqual([
      expect.stringContaining('use `git add` command'),
    ]);
    expect(rulesFor({ '*.ts': 'vp fmt' }).warnings).toEqual([]);
  });
});
