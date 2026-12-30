#!/usr/bin/env bash
# Usage: tools/build.sh   Builds web/engine.wasm and web/vendor/ (the panel). Needs Blood 0.0.28 and a wasm-ld (of LLVM or Rust; BLOOD_WASM_LD names it).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH=$HOME/.local/blood:$PATH
if [ -z "${BLOOD_WASM_LD:-}" ]; then
	for w in "$(command -v wasm-ld || true)" "$HOME"/.rustup/toolchains/*/lib/rustlib/*/bin/gcc-ld/wasm-ld; do
		if [ -x "$w" ] && "$w" --version > /dev/null 2>&1; then BLOOD_WASM_LD=$w; fi
	done
fi
export BLOOD_WASM_LD=${BLOOD_WASM_LD:?no wasm-ld found}
mkdir -p target web/vendor
# The browser host of Blood's UI, of the same version as the compiler.
version=0.0.28
host=target/host-$version
from=https://raw.githubusercontent.com/anomalyco/blood/v$version
if [ ! -f $host/ui.wgsl ]; then
	mkdir -p $host
	for f in abi trap host window render editor; do curl -fsSL "$from/pkg/ui/web/js/$f.js" -o $host/$f.js; done
	curl -fsSL "$from/pkg/ui/linux/shaders.wgsl.inc" -o $host/ui.wgsl
fi
cp $host/* web/vendor/
# The host keeps its module to itself. The page needs it to send news to the panel, and to see what the panel asks for.
python3 - <<'P'
def patch(name, old, new):
    path = f'web/vendor/{name}.js'
    text = open(path).read()
    if text.count(old) != 1:
        raise SystemExit(f'build.sh: {path} has changed, this patch no longer fits: {old}')
    open(path, 'w').write(text.replace(old, new))
patch('window', '    get dead() { return dead },', '    get dead() { return dead }, exports: e, handle,')
patch('host', '  runtimeReady = true\n', '  runtimeReady = true\n  globalThis.bloodPanel = { exports: ui.exports, handle: ui.handle, send: () => send() }\n')
patch('host', '      sync(frame, type === ev.down)\n', '      sync(frame, type === ev.down)\n      globalThis.bloodPanel?.onFrame?.()\n')
patch('host', "if (typeof document !== 'undefined' && document.getElementById('surface')) {\n  start().catch(fail)\n}", '')
for path in ('host', 'render'):
    text = open(f'web/vendor/{path}.js').read()
    for f in ('surface.wasm', 'ui.wgsl'):
        text = text.replace(f"load('{f}')", f"load('vendor/{f}')")
    open(f'web/vendor/{path}.js', 'w').write(text)
P
blood check && blood test engine && blood test panel
blood build engine --emit cdylib --target wasm32-unknown-unknown -o web/engine.wasm
blood build panel --emit cdylib --target wasm32-unknown-unknown -o web/vendor/surface.wasm
ls -l web/engine.wasm web/vendor/surface.wasm
