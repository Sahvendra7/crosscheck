# CrossCheck

CrossCheck is an autonomous overnight crew that finds and closes cross-user
authorization gaps (BOLA/IDOR) in a REST API. Its first target is a fork of the
Umami analytics app.

Status: under construction

## Path options

`--spec`, `--roles`, `--out`, `--db`, `--policy` and `--repo` must point inside the
directory you run `crosscheck` from. To allow one more directory tree, set
`CROSSCHECK_ALLOWED_ROOT` to it.

The fork checkout usually sits next to this repository, so `--repo ../umami-fork`
needs the parent folder as the allowed root:

```sh
export CROSSCHECK_ALLOWED_ROOT="$(dirname "$PWD")"
crosscheck run --db runs/night.db --policy runs/policy.json --policy-sha <sha> --repo ../umami-fork
```
