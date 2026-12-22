# command_staged_named_rules_fix_only

With --check, a rule without a check command still runs its fixer, and the change is undone.

## `git init`


## `vpt write-file vite.config.ts 'export default { staged: { format: { files: '\''*.txt'\'', fix: '\''node tool.mjs fix'\'' } } };
'`


## `git add -A`


## `git -c 'user.name=Vite Plus' -c user.email=vite-plus@example.com commit -m init`


## `vpt write-file a.txt 'Hello
'`


## `git add a.txt`


## `vp staged --check`

**Exit code:** 1

```
⚠ Rule `format` has no `check` command, so `--check` runs its `fix` command.

✔ node tool.mjs fix
✖ These files need fixing: a.txt
✔ Done reverting to original state!
```

## `vpt print-file a.txt`

The file is as it was.

```
Hello
```

## `vp staged --check --fail-on-changes`

--fail-on-changes alone would keep the change.

**Exit code:** 1

```
⚠ Rule `format` has no `check` command, so `--check` runs its `fix` command.

✔ node tool.mjs fix
✖ These files need fixing: a.txt
✔ Done reverting to original state!
```

## `vpt print-file a.txt`

```
Hello
```
