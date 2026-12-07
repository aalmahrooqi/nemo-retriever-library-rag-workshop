#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
#
# Prepare a fresh GPU instance for the lab and start the lab site. Safe to run more than once.
#
#   1. Python 3.12 environment with the lab's packages
#   2. A check that Docker can reach the GPU, with a fix for instances where it cannot
#   3. The lab site, on port 3000 (see start_site.sh)
#
# It does not download or start the model. Learners do both themselves in the lab.
set -euo pipefail
cd "$(dirname "$0")"

export PATH="$HOME/.local/bin:$PATH"

echo "== 1/3 Python environment"
if ! command -v uv >/dev/null; then
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
[ -d .venv ] || uv venv --python 3.12 .venv
uv pip install --quiet --python .venv/bin/python -r requirements.txt
echo "   packages installed in .venv"

echo "== 2/3 Docker and the GPU"
gpu_ok() { docker run --rm --gpus all ubuntu:22.04 nvidia-smi -L >/dev/null 2>&1; }
if ! gpu_ok; then
  # Some cloud images ship the NVIDIA container runtime in a mode whose device
  # list fails to generate, so `docker run --gpus all` cannot find the GPU.
  echo "   Docker cannot reach the GPU; switching the NVIDIA container runtime to legacy mode"
  cfg=/etc/nvidia-container-runtime/config.toml
  [ -f "$cfg.orig" ] || sudo cp "$cfg" "$cfg.orig"
  sudo nvidia-ctk config --set nvidia-container-runtime.mode=legacy --in-place
  gpu_ok || { echo "   Docker still cannot reach the GPU. Check the NVIDIA driver and container toolkit."; exit 1; }
fi
docker run --rm --gpus all ubuntu:22.04 nvidia-smi -L | sed 's/^/   /'

echo "== 3/3 The lab site"
./start_site.sh
