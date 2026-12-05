import os
import sys
import uuid
from datetime import datetime


def hash_password(password: str) -> str:
    # Import passlib here to avoid issues when module loads
    from passlib.context import CryptContext

    ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")
    return ctx.hash(password)


def main():
    email = os.environ.get("ADMIN_EMAIL")
    password = os.environ.get("ADMIN_PASSWORD")
    full_name = os.environ.get("ADMIN_FULL_NAME", "Administrator")

    if not email or not password:
        print("Error: ADMIN_EMAIL and ADMIN_PASSWORD must be set", file=sys.stderr)
        sys.exit(1)

    database_url = os.environ.get("DATABASE_URL_SYNC")
    if not database_url:
        print("Error: DATABASE_URL_SYNC must be set", file=sys.stderr)
        sys.exit(1)

    import psycopg2

    hashed = hash_password(password)
    admin_id = str(uuid.uuid4())
    now = datetime.utcnow()

    try:
        psycopg2_url = database_url
        for prefix in ("postgresql+psycopg2://", "postgresql+asyncpg://"):
            if psycopg2_url.startswith(prefix):
                psycopg2_url = "postgresql://" + psycopg2_url[len(prefix):]
                break

        conn = psycopg2.connect(psycopg2_url)
        cur = conn.cursor()
        cur.execute(
            """INSERT INTO admins (id, email, hashed_password, full_name, is_active, created_at, updated_at)
               VALUES (%s, %s, %s, %s, %s, %s, %s)
               ON CONFLICT (email) DO NOTHING""",
            (admin_id, email, hashed, full_name, True, now, now),
        )
        conn.commit()
        cur.close()
        conn.close()
        print(f"Admin '{email}' created successfully (or already exists).")
        sys.exit(0)
    except Exception as e:
        print(f"Failed to create admin: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
