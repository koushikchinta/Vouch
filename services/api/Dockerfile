FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY services/api/requirements.lock ./
RUN pip install --no-cache-dir -r requirements.lock && useradd --create-home vouch
COPY --chown=vouch:vouch services/api/ ./
USER vouch
EXPOSE 8000
CMD ["uvicorn", "vouch.main:app", "--host", "0.0.0.0", "--port", "8000"]
