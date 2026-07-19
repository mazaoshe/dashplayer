Bundled resources copied into the packaged app's `Resources/` directory (see `tauri.conf.json` → `bundle.resources`). Not tracked in git — too large.

## dict/ecdict.db

The ECDICT SQLite dictionary, so a fresh install has word lookups working
without the user manually dragging in a `.db` file. To (re)populate:

```
mkdir -p src-tauri/resources/dict
cp /path/to/ecdict.db src-tauri/resources/dict/ecdict.db
```

Source: https://github.com/skywind3000/ECDICT (sqlite release, `ecdict-sqlite-*.zip` → `ecdict.db`).
