FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
ENV 数据目录=/data
ENV 语料目录=/fuzz/corpus
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "12990"]
