import os

# Must be set before depthforge.api is imported (the engine is created at import time).
os.environ.setdefault("DEPTHFORGE_MODE", "demo")
