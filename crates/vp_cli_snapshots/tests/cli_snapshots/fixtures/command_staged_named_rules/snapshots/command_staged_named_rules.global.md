# command_staged_named_rules

Named rules say what fixes and what checks. A check with inputs is skipped when it already passed.

## `git init`


## `vpt write-file links.json '{}
'`


## `git add -A`


## `git -c 'user.name=Vite Plus' -c user.email=vite-plus@example.com commit -m init`


## `vpt write-file a.txt 'Hello
'`


## `vpt write-file b.gen.txt 'Generated
'`


## `git add a.txt b.gen.txt`


## `vp staged --check --no-concurrent`

--check runs the check command, which finds a problem.

**Exit code:** 1

```
✖ node tool.mjs check
↓ node tool.mjs links
✖ Failed to run tasks for staged files!
↓ Skipped staging changes from tasks…
✔ Done reverting to original state!

✖ node tool.mjs check:
found an upper case letter
```

## `vp staged --verbose`

The fixer runs first, and `links` gets no file names.

```
✔ node tool.mjs fix
✔ node tool.mjs links

→ node tool.mjs links:
links got 0 file name(s)
```

## `git show :a.txt :b.gen.txt`

The fix is staged. The excluded file stays as it was.

```
hello
Generated
```

## `vp staged`

`links` already passed with these inputs. Fixers always run.

```
✔ node tool.mjs fix
✔ links (already passed)
```

## `vp staged --no-cache`

--no-cache runs it again.

```
✔ node tool.mjs fix
✔ node tool.mjs links
```

## `vpt write-file links.json '[]
'`


## `vp staged`

So does a changed input.

```
✔ node tool.mjs fix
✔ node tool.mjs links
```

## `vp staged --check`

Everything passes.

```
✔ node tool.mjs check
✔ node tool.mjs links
```
