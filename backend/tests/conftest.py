import os, sys, tempfile, pathlib
d = tempfile.mkdtemp(prefix="stemtest-")
os.environ.update(DATABASE_URL=f"sqlite:///{d}/t.db", STORAGE_ROOT=f"{d}/store", MODEL_CACHE=f"{d}/models")
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
