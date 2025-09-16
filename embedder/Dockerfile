FROM python:3.10-slim
WORKDIR /app
COPY requirements.txt .
RUN apt-get update && apt-get install -y build-essential git && \
    pip install --upgrade pip && pip install -r requirements.txt && \
    rm -rf /root/.cache
COPY embedder.py .
EXPOSE 8000
CMD ["uvicorn", "embedder:app", "--host", "0.0.0.0", "--port", "8000"]

