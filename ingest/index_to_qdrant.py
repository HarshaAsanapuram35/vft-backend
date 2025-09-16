# ingest/index_to_qdrant.py
# Usage: python3 index_to_qdrant.py
import pathlib, json, os
from sentence_transformers import SentenceTransformer
import requests

QDRANT_URL = os.getenv("QDRANT_URL", "http://localhost:6333")
COLLECTION = "news"
MODEL_NAME = "all-MiniLM-L6-v2"
data_dir = pathlib.Path("../data/news")

print("Loading model:", MODEL_NAME)
model = SentenceTransformer(MODEL_NAME)  # local model

# Create (recreate) collection
print("Creating collection in Qdrant (recreate)...")
requests.put(f"{QDRANT_URL}/collections/{COLLECTION}", json={
    "vectors": {"size": model.get_sentence_embedding_dimension(), "distance": "Cosine"}
})

def upsert_batch(points):
    url = f"{QDRANT_URL}/collections/{COLLECTION}/points?wait=true"
    r = requests.put(url, json={"points": points})
    r.raise_for_status()

batch = []
count = 0
for fp in data_dir.glob("*.json"):
    doc = json.load(open(fp, "r", encoding="utf-8"))
    for chunk in doc["chunks"]:
        vec = model.encode(chunk["text"]).tolist()
        point = {
            "id": chunk["id"],
            "vector": vec,
            "payload": {
                "doc_id": chunk["doc_id"],
                "url": chunk["url"],
                "title": chunk.get("title"),
                "text": chunk["text"]
            }
        }
        batch.append(point)
        if len(batch) >= 128:
            upsert_batch(batch)
            batch = []
            print("Uploaded 128 points")
    count += 1

if batch:
    upsert_batch(batch)
print("Indexed documents:", count)

