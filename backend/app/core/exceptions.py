from fastapi import Request
from fastapi.responses import JSONResponse


class AppException(Exception):
    def __init__(self, status_code: int, error_code: str, message: str, details: list = None):
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        self.details = details or []
        super().__init__(message)


class NotFoundError(AppException):
    def __init__(self, message: str = "Resource not found", details: list = None):
        super().__init__(404, "NOT_FOUND", message, details)


class UnauthorizedError(AppException):
    def __init__(self, message: str = "Unauthorized", details: list = None):
        super().__init__(401, "UNAUTHORIZED", message, details)


class ForbiddenError(AppException):
    def __init__(self, message: str = "Forbidden", details: list = None):
        super().__init__(403, "FORBIDDEN", message, details)


class ConflictError(AppException):
    def __init__(self, message: str = "Conflict", details: list = None):
        super().__init__(409, "CONFLICT", message, details)


class ValidationError(AppException):
    def __init__(self, message: str = "Validation error", details: list = None):
        super().__init__(422, "VALIDATION_ERROR", message, details)


async def app_exception_handler(request: Request, exc: AppException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": exc.error_code, "message": exc.message, "details": exc.details}},
    )
