# SPDX-License-Identifier: Apache-2.0
"""Every model name and address the lab uses, in one place.

The lessons and the web app both read from this file. When a model is
renamed or retired on build.nvidia.com, this is the only file to change.
"""

from pathlib import Path

# --- The LLM you host yourself, on this machine's GPU -----------------------
NIM_IMAGE = "nvcr.io/nim/nvidia/nemotron-3.5-lightning-30b-a3b:2.1.7"
# The 4-bit, single-GPU variant. It needs 32 GB of GPU memory, so it fits one L40S (46 GB).
NIM_PROFILE = "2ef85c7286907e706eb0d6c4750a1aefa719447097d151ab34c7837fc02bdac4"
LOCAL_LLM_URL = "http://localhost:8000/v1"
LOCAL_LLM_MODEL = "nvidia/nemotron-3.5-lightning"

# --- The same LLM, hosted on build.nvidia.com (a fallback and a comparison) --
HOSTED_LLM_URL = "https://integrate.api.nvidia.com/v1"
HOSTED_LLM_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"

# --- Hosted models that read documents (NeMo Retriever Library calls these) --
PAGE_ELEMENTS_URL = "https://ai.api.nvidia.com/v1/cv/nvidia/nemotron-page-elements-v3"
OCR_URL = "https://ai.api.nvidia.com/v1/cv/nvidia/nemotron-ocr-v2"
TABLE_STRUCTURE_URL = "https://ai.api.nvidia.com/v1/cv/nvidia/nemotron-table-structure-v1"

# --- Hosted models that find the right passage -------------------------------
EMBED_URL = "https://integrate.api.nvidia.com/v1"
EMBED_MODEL = "nvidia/nemotron-3.5-embed-1b"
RERANK_URL = "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-1b/reranking"
RERANK_MODEL = "nvidia/nemotron-3.5-rerank-1b"

# --- Where things live on disk -----------------------------------------------
LAB_DIR = Path(__file__).resolve().parent
DATA_DIR = LAB_DIR / "data"
DB_DIR = LAB_DIR / "lancedb"
TABLE_NAME = "documents"
