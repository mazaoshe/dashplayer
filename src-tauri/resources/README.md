Bundled resources copied into the packaged app's `Resources/` directory (see `tauri.conf.json` → `bundle.resources`). Not tracked in git — too large.

## dict/ecdict.db

The ECDICT SQLite dictionary, so a fresh install has word lookups working
without the user manually dragging in a `.db` file. To (re)populate:

```
mkdir -p src-tauri/resources/dict
cp /path/to/ecdict.db src-tauri/resources/dict/ecdict.db
```

Source: https://github.com/skywind3000/ECDICT (sqlite release, `ecdict-sqlite-*.zip` → `ecdict.db`).

## models/ggml-base.en.bin

The whisper.cpp speech-recognition model used for shadowing practice, so a
fresh install doesn't need to download it from Hugging Face at runtime. To
(re)populate:

```
mkdir -p src-tauri/resources/models
curl -L -o src-tauri/resources/models/ggml-base.en.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin
```

SHA1 should be `137c40403d78fd54d454da0f9bd998f78703390c`.
