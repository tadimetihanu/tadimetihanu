# CloudObjectIQ

SQL query execution and pre-execution cost prediction for object storage data lakes (Parquet, CSV, and ORC across Amazon S3, Azure Blob / ADLS Gen2, and MinIO).

## Core Capabilities

- **Pre-Execution Cost & Scan Prediction:** Estimates bytes scanned, execution latency, and query cost before running a query via `ml_service` and query plan feature extraction.
- **Multi-Format Object Storage SQL:** Queries Parquet, CSV, and ORC files directly in S3, Azure Blob/ADLS, and MinIO using DuckDB, with optional routing to Apache Spark (`sql_bridge.py`) or Apache Doris.
- **Live File Exploration:** Upload and query files directly or connect external object storage targets with role-based access control.
- **Telemetry & Optimization:** Tracks predicted vs. actual scan bytes and cost (`prediction_feedback`, `query_telemetry`) and provides SQL optimization recommendations.

## Repository Layout

- `src/` — Node.js/Express API server, auth middleware, storage drivers, DuckDB/Spark/Doris query engines, and ML service clients
- `public/` — Web UI assets (`index.html`, `app.js`, `style.css`)
- `ml_service/` — FastAPI predictive cost & document intelligence service
- `scripts/` — Operational, deployment, data generation, and legacy utility scripts
- `tests/` — Playwright end-to-end tests
- `docs/` — Architecture and deployment guides
- `infra/`, `k8s/` — Azure Bicep and Kubernetes deployment manifests

## Quick Start

### Prerequisites

- Node.js 20+
- Python 3.11+
- Optional: Docker & Docker Compose (for local MinIO, PostgreSQL, Spark, or Doris)

### 1. Configure environment variables

```bash
cp .env.example .env
```

Set `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, and `ML_SERVICE_API_KEY` in `.env` (required when `NODE_ENV=production`). Leave `DATABASE_URL` unset to use local SQLite (`./data/metadata.db`).

### 2. Install dependencies

```bash
npm install
pip install -r ml_service/requirements.txt
```

### 3. Run the services

Start the Python ML service (port `8000`):

```bash
npm run start:ml
```

In a second terminal, start the Node.js server (port `3001`):

```bash
npm start
```

Open `http://localhost:3001` in your browser.

### Optional: Local Docker services

```bash
docker compose up -d
```

## Running Tests

```bash
npm test          # Core integration check
npm run test:ml   # ML service tests
npm run test:e2e  # Playwright E2E suite
```

## Security

- Never commit `.env`, `*.db`, `postgres_data/`, logs, or storage credentials.
- In production, always set strong `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET`, and `ML_SERVICE_API_KEY` environment variables.
