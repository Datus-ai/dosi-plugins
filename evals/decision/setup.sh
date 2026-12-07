#!/bin/sh
# The machine the evaluation plays on: `dosi`, `dosi-server` and a `python3`
# with the `dosi_engine` package, from a dosi checkout that has been built.
#
#   sh setup.sh <dosi checkout> <directory>     then: run.py --bin <directory>/bin
#
# In the checkout, first (debug builds are enough):
#   cargo build --workspace --exclude dosi-py --features dosi-engine/exec-connectors --bins
#   PYO3_PYTHON=$(command -v python3.12) cargo build -p dosi-py --features extension-module
set -eu
dosi=$(CDPATH= cd -- "$1" && pwd)
mkdir -p "$2/bin"
here=$(CDPATH= cd -- "$2" && pwd)
# No newer DuckDB than dosi was built with: it could not read the file.
[ -d "$here/venv" ] || { uv venv -q --python 3.12 "$here/venv"; uv pip install -q --python "$here/venv/bin/python" "duckdb<=1.5.4" pyyaml pydantic; }
for name in dosi dosi-server; do
  strip -o "$here/bin/$name.new" "$dosi/target/debug/$name"
  mv "$here/bin/$name.new" "$here/bin/$name"
done
package=$("$here/venv/bin/python" -c 'import site; print(site.getsitepackages()[0])')/dosi_engine
rm -rf "$package"
mkdir "$package"
cp "$dosi"/crates/dosi-py/python/dosi_engine/*.py "$package/"
strip -o "$package/_native.abi3.so" "$dosi/target/debug/lib_native.so"
# Not a link: Python finds its packages from where it is started.
for name in python3 python; do
  printf '#!/bin/sh\nexec "%s/venv/bin/python" "$@"\n' "$here" > "$here/bin/$name"
  chmod +x "$here/bin/$name"
done
echo "$(git -C "$dosi" rev-parse HEAD)$([ -z "$(git -C "$dosi" status --porcelain -- crates)" ] || echo ' with changes')" > "$here/dosi-commit"
"$here/bin/dosi" --version
"$here/bin/python3" -c 'import dosi_engine; print("dosi_engine", dosi_engine.__version__)'
