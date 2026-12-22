# command_staged_named_rules_invalid

Every mistake in a named rule is reported.

## `git init`


## `vpt write-file vite.config.ts 'export default { staged: { lint: { files: '\''*.ts'\'', fixer: '\''vp lint --fix'\'' }, types: { files: '\''*.ts'\'', fix: '\''vp fmt'\'', inputs: '\''src'\'' } } };
'`


## `vp staged`

**Exit code:** 1

```
✖ Validation Error:

  Invalid value for 'lint': { files: '*.ts', fixer: 'vp lint --fix' }

  Unknown option `fixer`. A rule can have `files`, `fix`, `check`, `passFiles`, `inputs`.

✖ Validation Error:

  Invalid value for 'types': { files: '*.ts', fix: 'vp fmt', inputs: 'src' }

  `inputs` decide when to skip `check`, and this rule has no `check` command.
```
