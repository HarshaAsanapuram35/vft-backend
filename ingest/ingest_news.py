# ingest/ingest_news.py
# Usage: python3 ingest_news.py
import feedparser, uuid, json, pathlib, time
from newspaper import Article

RSS_FEEDS = [
    # add a few feeds; these are examples; add more to reach ~50
    "http://feeds.reuters.com/reuters/topNews",
    "http://feeds.reuters.com/Reuters/worldNews",
    "http://feeds.bbci.co.uk/news/rss.xml",
]

OUTDIR = pathlib.Path("../data/news")
OUTDIR.mkdir(parents=True, exist_ok=True)

def chunk_text(text, words_per_chunk=200):
    words = text.split()
    for i in range(0, len(words), words_per_chunk):
        yield " ".join(words[i:i+words_per_chunk])

count = 0
for feed in RSS_FEEDS:
    print("Parsing feed:", feed)
    f = feedparser.parse(feed)
    for entry in f.entries:
        url = entry.get("link")
        try:
            article = Article(url)
            article.download(); article.parse()
            text = article.text.strip()
            if not text or len(text.split()) < 150:
                continue
            doc_id = str(uuid.uuid4())
            chunks = []
            for i, c in enumerate(chunk_text(text, words_per_chunk=200)):
                chunks.append({
                    "id": f"{doc_id}_{i}",
                    "doc_id": doc_id,
                    "url": url,
                    "title": article.title,
                    "text": c
                })
            payload = {"id": doc_id, "url": url, "title": article.title, "chunks": chunks}
            with open(OUTDIR / f"{doc_id}.json", "w", encoding="utf-8") as fh:
                json.dump(payload, fh, ensure_ascii=False)
            count += 1
            print("Saved:", doc_id, "-", article.title)
            time.sleep(0.5)
            if count >= 60:
                break
        except Exception as e:
            print("skip", url, e)
    if count >= 60:
        break

print("Done. Articles saved:", count)

