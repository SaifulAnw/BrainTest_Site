import pytest

from app.core.security import hash_password
from app.models.admin import Admin


@pytest.mark.asyncio
async def test_login_success(client, admin_data, db_session):
    admin = Admin(
        email=admin_data["email"],
        hashed_password=hash_password(admin_data["password"]),
        full_name=admin_data["full_name"],
        is_active=True,
    )
    db_session.add(admin)
    await db_session.flush()

    response = await client.post(
        "/api/v1/auth/login",
        json={"email": admin_data["email"], "password": admin_data["password"]},
    )
    assert response.status_code == 200
    data = response.json()
    assert "access_token" in data
    assert "refresh_token" in data


@pytest.mark.asyncio
async def test_login_wrong_password(client, admin_data, db_session):
    admin = Admin(
        email=admin_data["email"],
        hashed_password=hash_password(admin_data["password"]),
        full_name=admin_data["full_name"],
        is_active=True,
    )
    db_session.add(admin)
    await db_session.flush()

    response = await client.post(
        "/api/v1/auth/login",
        json={"email": admin_data["email"], "password": "wrongpassword"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_login_nonexistent_email(client):
    response = await client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@example.com", "password": "anypassword"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_login_inactive_admin(client, admin_data, db_session):
    admin = Admin(
        email=admin_data["email"],
        hashed_password=hash_password(admin_data["password"]),
        full_name=admin_data["full_name"],
        is_active=False,
    )
    db_session.add(admin)
    await db_session.flush()

    response = await client.post(
        "/api/v1/auth/login",
        json={"email": admin_data["email"], "password": admin_data["password"]},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_login_rate_limit(client, admin_data, db_session):
    admin = Admin(
        email=admin_data["email"],
        hashed_password=hash_password(admin_data["password"]),
        full_name=admin_data["full_name"],
        is_active=True,
    )
    db_session.add(admin)
    await db_session.flush()

    for _ in range(11):
        response = await client.post(
            "/api/v1/auth/login",
            json={"email": admin_data["email"], "password": "wrong"},
        )
    assert response.status_code == 429


@pytest.mark.asyncio
async def test_refresh_success(client, admin_data, db_session):
    admin = Admin(
        email=admin_data["email"],
        hashed_password=hash_password(admin_data["password"]),
        full_name=admin_data["full_name"],
        is_active=True,
    )
    db_session.add(admin)
    await db_session.flush()

    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": admin_data["email"], "password": admin_data["password"]},
    )
    assert login_resp.status_code == 200
    refresh_token = login_resp.json()["refresh_token"]

    refresh_resp = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": refresh_token},
    )
    assert refresh_resp.status_code == 200
    assert "access_token" in refresh_resp.json()


@pytest.mark.asyncio
async def test_refresh_invalid_token(client):
    response = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": "this.is.garbage"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_refresh_wrong_type(client, admin_data, db_session):
    admin = Admin(
        email=admin_data["email"],
        hashed_password=hash_password(admin_data["password"]),
        full_name=admin_data["full_name"],
        is_active=True,
    )
    db_session.add(admin)
    await db_session.flush()

    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": admin_data["email"], "password": admin_data["password"]},
    )
    assert login_resp.status_code == 200
    access_token = login_resp.json()["access_token"]

    response = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": access_token},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_me_authenticated(client, auth_headers, admin_data):
    response = await client.get("/api/v1/auth/me", headers=auth_headers)
    assert response.status_code == 200
    assert response.json()["email"] == admin_data["email"]


@pytest.mark.asyncio
async def test_me_unauthenticated(client):
    response = await client.get("/api/v1/auth/me")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_logout_success(client, auth_headers):
    response = await client.post("/api/v1/auth/logout", headers=auth_headers)
    assert response.status_code == 200


@pytest.mark.asyncio
async def test_refresh_token_cannot_be_reused(client, admin_data, db_session):
    admin = Admin(
        email=admin_data["email"],
        hashed_password=hash_password(admin_data["password"]),
        full_name=admin_data["full_name"],
        is_active=True,
    )
    db_session.add(admin)
    await db_session.flush()

    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": admin_data["email"], "password": admin_data["password"]},
    )
    refresh_token = login_resp.json()["refresh_token"]

    first = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    second = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert first.status_code == 200
    assert second.status_code == 401


@pytest.mark.asyncio
async def test_logout_revokes_access_and_refresh_tokens(client, auth_headers, admin_data, db_session):
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": admin_data["email"], "password": admin_data["password"]},
    )
    refresh_token = login_resp.json()["refresh_token"]

    logout_resp = await client.post("/api/v1/auth/logout", headers=auth_headers)
    me_resp = await client.get("/api/v1/auth/me", headers=auth_headers)
    refresh_resp = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})

    assert logout_resp.status_code == 200
    assert me_resp.status_code == 401
    assert refresh_resp.status_code == 401
