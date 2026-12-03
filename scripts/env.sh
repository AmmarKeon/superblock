# Bash equivalent of env.ps1:  source scripts/env.sh
DEPS="$(cd "$(dirname "${BASH_SOURCE[0]}")/../dependencies" 2>/dev/null && pwd)"
if [ -x "$DEPS/cargo/bin/cargo.exe" ] || [ -x "$DEPS/cargo/bin/cargo" ]; then
  export RUSTUP_HOME="$DEPS/rustup" CARGO_HOME="$DEPS/cargo" PATH="$DEPS/cargo/bin:$PATH"
fi
