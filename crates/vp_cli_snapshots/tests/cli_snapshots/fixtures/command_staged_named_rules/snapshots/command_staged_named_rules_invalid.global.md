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

## `vpt write-file vite.config.ts 'export default { staged: { files: '\''*.txt'\'', check: '\''node tool.mjs check'\'' } };
'`


## `vp staged`

Without a name, these would be two globs that match nothing.

**Exit code:** 1

```
✖ Validation Error:

  Invalid value for 'staged': { files: '*.txt', check: 'node tool.mjs check' }

  A rule with `files` needs a name, for example `staged: { lint: { files, fix } }`.
```

## `vpt write-file vite.config.ts 'export default { staged: { types: { files: '\''*.txt'\'', check: '\''node tool.mjs links'\'', inputs: '\''/src'\'' } } };
'`


## `vpt write-file a.txt 'a
'`


## `git add a.txt`


## `vp staged`

An unusable glob names its rule.

**Exit code:** 1

```
✖ Rule `types`: invalid entry `/src` in `inputs`: write a path relative to the config, without a slash at the start
```
