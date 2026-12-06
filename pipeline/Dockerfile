FROM python:3.15-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

RUN groupadd --system app && useradd --system --gid app --create-home app

WORKDIR /app

COPY pipeline/pyproject.toml ./pyproject.toml
COPY pipeline/pipeline ./pipeline
RUN pip install --no-cache-dir .

COPY pipeline/companies.json ./companies.json
COPY shared/skills.json ./shared/skills.json
COPY shared/embedding.json ./shared/embedding.json
COPY shared/decoder.json ./shared/decoder.json

RUN chown -R app:app /app

USER app

ENTRYPOINT ["python", "-m", "pipeline.run"]
