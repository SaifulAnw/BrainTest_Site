from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.exceptions import UnauthorizedError
from app.core.security import create_access_token, create_refresh_token, decode_token, verify_password
from app.models.admin import Admin
from app.repositories.admin_repo import AdminRepository
from app.schemas.auth import AdminResponse, TokenResponse


class AuthService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.repo = AdminRepository(db)

    async def login(self, email: str, password: str) -> TokenResponse:
        admin = await self.repo.get_by_email(email)
        if admin is None:
            raise UnauthorizedError("Invalid credentials")
        if not verify_password(password, admin.hashed_password):
            raise UnauthorizedError("Invalid credentials")
        if not admin.is_active:
            raise UnauthorizedError("Account is inactive")
        refresh_jti = str(uuid4())
        admin.refresh_token_jti = refresh_jti
        await self.db.flush()
        access_token = create_access_token({"sub": str(admin.id), "tv": admin.token_version})
        refresh_token = create_refresh_token({"sub": str(admin.id), "tv": admin.token_version, "jti": refresh_jti})
        return TokenResponse(
            access_token=access_token,
            refresh_token=refresh_token,
            expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )

    async def refresh(self, refresh_token: str) -> TokenResponse:
        payload = decode_token(refresh_token)
        if payload is None or payload.get("type") != "refresh":
            raise UnauthorizedError("Invalid or expired refresh token")
        sub = payload.get("sub")
        if not sub:
            raise UnauthorizedError("Invalid token payload")
        try:
            admin_id = UUID(sub)
        except (ValueError, TypeError, AttributeError):
            raise UnauthorizedError("Invalid token payload")
        admin = await self.repo.get_by_id_for_update(admin_id)
        if admin is None or not admin.is_active:
            raise UnauthorizedError("Admin not found or inactive")
        if payload.get("tv") != admin.token_version:
            raise UnauthorizedError("Refresh token has been revoked")
        if not payload.get("jti") or payload.get("jti") != admin.refresh_token_jti:
            raise UnauthorizedError("Refresh token has already been used or revoked")

        new_refresh_jti = str(uuid4())
        admin.refresh_token_jti = new_refresh_jti
        await self.db.flush()
        access_token = create_access_token({"sub": str(admin.id), "tv": admin.token_version})
        new_refresh_token = create_refresh_token(
            {"sub": str(admin.id), "tv": admin.token_version, "jti": new_refresh_jti}
        )
        return TokenResponse(
            access_token=access_token,
            refresh_token=new_refresh_token,
            expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )

    def get_me(self, admin: Admin) -> AdminResponse:
        return AdminResponse.model_validate(admin)

    async def logout(self, admin: Admin) -> None:
        admin.token_version += 1
        admin.refresh_token_jti = None
        await self.db.flush()
