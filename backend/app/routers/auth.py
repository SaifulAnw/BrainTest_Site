from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.dependencies import get_current_admin, get_db
from app.core.limiter import limiter
from app.schemas.auth import AdminResponse, LoginRequest, RefreshRequest, TokenResponse
from app.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=TokenResponse)
@limiter.limit("10/15minute")
async def login(
    request: Request,
    body: LoginRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    return await AuthService(db).login(body.email, body.password)


@router.post("/refresh", response_model=TokenResponse)
async def refresh(
    body: RefreshRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    return await AuthService(db).refresh(body.refresh_token)


@router.post("/logout")
async def logout(
    admin=Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await AuthService(db).logout(admin)
    return {"message": "Logged out"}


@router.get("/me", response_model=AdminResponse)
async def me(
    admin=Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminResponse:
    return AuthService(db).get_me(admin)
