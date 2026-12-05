import os
import tempfile

os.environ["TOLI_AI_MODE"] = "mock"
os.environ["TOLI_STORE"] = "json"
os.environ["TOLI_DESK_STORE"] = "json"
os.environ["TOLI_PROOF_BUCKET"] = ""
os.environ["TOLI_DATA_DIR"] = tempfile.mkdtemp(prefix="toli-test-")
os.environ["TOLI_A2A_TRANSPORT"] = "asgi"  # A2A calls go through the app in-process during tests
