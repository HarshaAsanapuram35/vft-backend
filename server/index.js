// server/index.js
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createClient } from "redis";
import { v4 as uuidv4 } from "uuid";
import fetch from "node-fetch"; // node 18 has fetch; included for clarity

dotenv.config();
const PORT = process.env.PORT || 3000;
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const QDRANT_URL = process.env.QDRANT_URL || "http://localhost:6333";
const EMBEDDER_URL = process.env.EMBEDDER_URL || "http://localhost:8000/embed";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "text-bison-001";
const GEMINI_REST_URL = process.env.GEMINI_REST_URL || `https://generativeai.googleapis.com/v1/models/${GEMINI_MODEL}:generate`;
const SESSION_TTL = parseInt(process.env.SESSION_TTL_SECONDS || "604800", 10); // default 7 days

const app = express();
app.use(cors());
app.use(express.json());

const redis = createClient({ url: REDIS_URL });
redis.on("error", (err) => console.error("Redis Client Error", err));

async function startRedis(){
  await redis.connect();
}
startRedis();

app.post("/api/session", async (req, res) => {
  const sessionId = uuidv4();
  const metaKey = `session:${sessionId}`;
  await redis.hSet(metaKey, { createdAt: Date.now().toString() });
  await redis.expire(metaKey, SESSION_TTL);
  res.json({ sessionId });
});

app.get("/api/session/:id/history", async (req, res) => {
  const key = `session:${req.params.id}:history`;
  const items = await redis.lRange(key, 0, -1);
  const parsed = items.map(i => {
    try { return JSON.parse(i); } catch { return i; }
  });
  res.json({ history: parsed });
});

app.post("/api/session/:id/clear", async (req, res) => {
  const base = `session:${req.params.id}`;
  await redis.del(`${base}:history`);
  await redis.del(base);
  res.json({ ok: true });
});

async function embedTexts(texts){
  const r = await fetch(EMBEDDER_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ texts })
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error("Embedder error: " + t);
  }
  const j = await r.json();
  return j.vectors;
}

async function qdrantSearch(vector, topK = 5){
  const url = `${QDRANT_URL}/collections/news/points/search`;
  const body = { vector, limit: topK, with_payload: true };
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error("Qdrant search error: " + t);
  }
  const j = await r.json();
  return j.result || j; // depending on qdrant version
}

async function callGemini(prompt){
  if (!GEMINI_API_KEY) {
    // Fallback: echo prompt (for local demo when you don't have an API key)
    return "No GEMINI_API_KEY set. This is a local fallback answer. Replace callGemini() with your real Gemini API call.";
  }
  // Example for Google GenAI REST "generate" (adjust if your API shape is different)
  const payload = {
    prompt: { text: prompt },
    temperature: 0.0,
    maxOutputTokens: 700
  };
  const r = await fetch(GEMINI_REST_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${GEMINI_API_KEY}`
    },
    body: JSON.stringify(payload)
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error("Gemini API error: " + t);
  }
  const j = await r.json();
  // Try common fields; adapt depending on exact Gemini response
  if (j?.candidates?.[0]?.content) return j.candidates[0].content;
  if (j?.output?.[0]?.content) return j.output[0].content;
  if (j?.answer) return j.answer;
  return JSON.stringify(j);
}

function buildPrompt(question, hits){
  const intro = `You are a concise, accurate news assistant. Use the provided SOURCES to answer the USER question. Cite sources using the URL. If answer is not contained, say "I don't know." Keep answer short.`;
  let sources = hits.map((h, idx) => {
    const payload = h.payload || {};
    const txt = (payload.text || "").slice(0, 1000);
    const url = payload.url || "unknown";
    const title = payload.title || "";
    return `SOURCE ${idx+1}:\nTitle: ${title}\nURL: ${url}\n\n${txt}\n`;
  }).join("\n---\n");
  return `${intro}\n\nSOURCES:\n${sources}\n\nUSER QUESTION:\n${question}\n\nAnswer:`;
}

app.post("/api/query", async (req, res) => {
  try {
    const { sessionId, question } = req.body;
    if (!question) return res.status(400).json({ error: "Missing question" });

    // 1) embed
    const vectors = await embedTexts([question]);
    const vector = vectors[0];

    // 2) search Qdrant
    const search = await qdrantSearch(vector, 6);
    const hits = (search?.result ?? search) || [];

    // 3) build prompt
    const prompt = buildPrompt(question, hits);

    // 4) call Gemini / LLM
    const answer = await callGemini(prompt);

    // 5) save to redis history
    const key = `session:${sessionId}:history`;
    await redis.rPush(key, JSON.stringify({ role: "user", text: question, ts: Date.now() }));
    await redis.rPush(key, JSON.stringify({ role: "assistant", text: answer, ts: Date.now() }));
    await redis.expire(key, SESSION_TTL);

    res.json({ answer });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => console.log("Server listening on", PORT));

