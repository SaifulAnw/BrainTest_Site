# BrainTest Assessment Platform

An online assessment and performance analytics platform for creating, administering, and analyzing tests with integrity monitoring.

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) & [Docker Compose](https://docs.docker.com/compose/)
- [Node.js 20](https://nodejs.org/) (for local frontend development)
- [Python 3.12](https://www.python.org/) (for local backend development)

## Quick Start

```bash
# 1. Copy and configure environment variables
cp .env.example .env
# Edit .env and set a strong SECRET_KEY

# 2. Build and start all services
docker compose up --build

# 3. Run database migrations
docker compose exec backend alembic upgrade head

# 4. (Optional) Create the first admin user
docker compose exec -e ADMIN_EMAIL=admin@example.com \
  -e ADMIN_PASSWORD=YourSecurePassword123! \
  -e ADMIN_FULL_NAME="Administrator" \
  -e DATABASE_URL_SYNC="postgresql+psycopg2://braintest:changeme_in_production@db:5432/braintest" \
  backend python scripts/create_admin.py
```

## URLs

| Service         | URL                                     |
|-----------------|-----------------------------------------|
| Frontend        | http://localhost:3000                   |
| Backend API     | http://localhost:8000                   |
| API Docs        | http://localhost:8000/docs              |
| Health Check    | http://localhost:8000/api/v1/health     |
| DB Health       | http://localhost:8000/api/v1/health/db  |

## Development

### Backend

```bash
cd backend
cp .env.example .env   # configure for local DB
pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

## Running Tests

### Backend tests

```bash
docker compose exec backend pytest tests/ -v
# or locally:
cd backend && pytest tests/ -v
```

### Frontend tests

```bash
cd frontend && npm run test -- --run
```

## Migrations

```bash
# Apply all migrations
docker compose exec backend alembic upgrade head

# Create a new migration (after modifying models)
docker compose exec backend alembic revision --autogenerate -m "describe your change"
```

## Project Structure

```
BrainTest/
├── backend/          FastAPI application (Python 3.12)
│   ├── app/          Application code
│   ├── alembic/      Database migrations
│   ├── tests/        Test suite
│   └── scripts/      Utility scripts
├── frontend/         React + TypeScript + Vite application
│   └── src/          Application source
├── docker-compose.yml        Production-like compose
└── docker-compose.test.yml   Test compose
```
