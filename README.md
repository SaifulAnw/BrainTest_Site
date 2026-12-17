# BrainTest

**Create assessments, share access, and track results in one place.**

BrainTest is an online assessment platform under active development. Admins can manage questions and assessment sessions, while participants take assessments using an access token without creating an account. The backend handles answer storage, grading, time limits, and assessment activity records.

> **Development note:** This project is being built in stages. Some parts of the application, including the dashboard flow for creating assessments and the participant test-taking experience, are still in development. Features available in the backend may not yet have a complete user interface.

## How it works

![BrainTest assessment workflow](docs/workflow.svg)

1. An admin prepares questions and assessment settings.
2. The admin publishes the assessment and shares an access token with participants.
3. Participants enter the token and the requested identity details.
4. Participants take the assessment; their answers are saved to the server.
5. When submitted or when time runs out, multiple-choice answers are graded automatically. An admin can review essay responses.
6. The admin reviews results and integrity records in the dashboard.

## Demo

Watch the [BrainTest demo video](docs/Demo%20Web.mp4) to see the application workflow.

## Key features

- **Assessment and question management:** categories, question banks, duration, passing score, attempt limits, and publication status.
- **Token-based participant access:** participants do not need an account. A name is required; email or participant ID can be required by assessment settings.
- **Timed assessments:** participant answers are saved, and attempts that pass their deadline can be finalized automatically.
- **Grading:** multiple-choice questions are graded automatically; admins can review and grade essay responses.
- **Integrity monitoring:** assessments can configure fullscreen requirements, copy-and-paste restrictions, violation limits, and actions such as warnings or termination.
- **Admin overview:** the dashboard shows assessment counts by status. Result analytics and other admin experiences are still being developed.

## Technical highlights

- **Automated attempt finalization:** attempts are finalized when their deadlines expire, while previously saved participant answers are preserved.
- **Hybrid grading:** multiple-choice questions are scored automatically, while essay responses support manual evaluation.
- **Token-based access:** participants can take assessments without creating individual user accounts.
- **Integrity monitoring:** assessment violations are recorded, with configurable integrity policies.
- **Database versioning:** Alembic manages incremental database schema changes.
- **Modular backend architecture:** API routes, schemas, repositories, services, and database models are organized into separate modules.
- **Automated testing:** backend and frontend test suites help validate application behavior.

## Technology

| Component | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend API | Python 3.12, FastAPI |
| Database | PostgreSQL, SQLAlchemy |
| Database migrations | Alembic |
| Local development | Docker Compose |

## Run with Docker

### Requirements

- Docker and Docker Compose
- Git

### Setup

1. Clone the repository:

   ```bash
   git clone https://github.com/SaifulAnw/BrainTest_Site.git
   cd BrainTest_Site
   ```

2. Create a local configuration file:

   ```bash
   cp .env.example .env
   ```

   Open `.env` and replace `POSTGRES_PASSWORD` and `SECRET_KEY` with strong values. This file is for your local environment—do not upload or share it.

3. Build and start the application:

   ```bash
   docker compose up --build
   ```

4. In another terminal, set up the database schema:

   ```bash
   docker compose exec backend alembic upgrade head
   ```

5. Create the first admin account:

   ```bash
   docker compose exec \
     -e ADMIN_EMAIL=admin@example.com \
     -e ADMIN_PASSWORD="ReplaceWithAStrongPassword" \
     -e ADMIN_FULL_NAME="Administrator" \
     backend python scripts/create_admin.py
   ```

   Replace the example email and password before using them.

## Open the application

| Service | URL |
| --- | --- |
| Web application | [http://localhost:3000](http://localhost:3000) |
| Backend API | [http://localhost:8000](http://localhost:8000) |
| API documentation | [http://localhost:8000/docs](http://localhost:8000/docs) |
| API health check | [http://localhost:8000/api/v1/health](http://localhost:8000/api/v1/health) |
| Database health check | [http://localhost:8000/api/v1/health/db](http://localhost:8000/api/v1/health/db) |

## Local development

### Backend

You need Python 3.12 and a PostgreSQL database that is accessible from your computer.

```bash
cd backend
cp .env.example .env
```

Update the database URL and `SECRET_KEY` in `backend/.env`, then run:

```bash
pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload
```

### Frontend

You need Node.js 20. Update `VITE_API_URL` in `frontend/.env` if your API URL differs from the example.

```bash
cd frontend
npm ci
npm run dev
```

## Run tests

Backend:

```bash
cd backend
pytest tests/ -v
```

Frontend:

```bash
cd frontend
npm run test -- --run
```

## Database migrations

After changing database models, generate and apply a migration:

```bash
docker compose exec backend alembic revision --autogenerate -m "describe the change"
docker compose exec backend alembic upgrade head
```

## Project structure

```text
BrainTest/
├── backend/
│   ├── app/          API, models, and application logic
│   ├── alembic/      Database migration history
│   ├── scripts/      Utility scripts
│   └── tests/        Backend tests
├── frontend/
│   └── src/          React application
├── docs/
│   ├── Demo Web.mp4  Product demo video
│   └── workflow.svg  Assessment workflow diagram
├── docker-compose.yml
└── docker-compose.test.yml
```

## Security

- Do not commit `.env` files, passwords, secret keys, or participant tokens.
- Use strong, unique secrets and passwords for each environment.
- Restrict CORS and database access appropriately when deploying.
- Avoid using real participant data in demo or test environments.

## License

This repository does not currently include a license. Until one is added, usage and distribution remain subject to the repository owner's rights.
