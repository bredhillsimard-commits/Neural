#!/bin/sh
cd "$(dirname "$0")" || exit 1
if [ ! -x .venv/bin/python ]; then
  echo "Python environment missing. Set it up once with:"
  echo "  ~/.local/bin/uv venv --python 3.12 .venv"
  echo "  ~/.local/bin/uv pip install --python .venv/bin/python anthropic"
  exit 1
fi
exec .venv/bin/python server.py "$@"
