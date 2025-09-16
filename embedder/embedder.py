# embedder/embedder.py
# Usage: uvicorn embedder:app --host 0.0.0.0 --port 8000
from fastapi import FastAPI
from pydantic import BaseModel
from sentence_transformers import SentenceTransformer
from typing import List

app = FastAPI()
MODEL_NAME = "all-MiniLM-L6-v2"
model = SentenceTransformer(MODEL_NAME)

class Req(BaseModel):
    texts: List[str]

@app.post("/embed")
def embed(req: Req):
    vecs = model.encode(req.texts).tolist()
    return {"vectors": vecs}

