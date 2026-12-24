"""FastAPI entrypoint for the MTKD4SER Enterprise Platform."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError

from app.config import settings
from app.database import init_db
from app.limits import BodySizeLimitMiddleware
from app.routers import alerts, auth, qa, sessions

APP_NAME = "MTKD4SER Enterprise API"


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db(seed=settings.seed_demo_data)
    yield


app = FastAPI(
    title=APP_NAME,
    version="1.0.0",
    description="Edge AI Speech Emotion Recognition Enterprise Backend — emotion metadata and opt-in transcripts; audio stays on-device (MTKD4SER)",
    lifespan=lifespan,
    # No public /docs, /redoc or /openapi.json: they would list every admin endpoint to anyone who
    # can reach the port. Set API_DOCS=true in development to get them back.
    docs_url="/docs" if settings.api_docs else None,
    redoc_url="/redoc" if settings.api_docs else None,
    openapi_url="/openapi.json" if settings.api_docs else None,
)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
    """422 with the location and message of each error, but without echoing the submitted values.

    FastAPI's default handler echoes the input, which cannot be serialised when it holds NaN or
    Infinity (Python's JSON parser accepts them), so the response would be a 500 instead.
    """
    errors = [{"loc": list(e.get("loc", ())), "msg": e.get("msg", ""), "type": e.get("type", "")} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})


@app.exception_handler(DataError)
async def data_error_handler(_: Request, _exc: DataError) -> JSONResponse:
    """A value PostgreSQL cannot store or compare (a NUL in a path id, an offset past bigint) is the
    client's mistake, not a server error. Request bodies are already checked by the schemas."""
    return JSONResponse(status_code=422, content={"detail": [{"loc": [], "msg": "a value is out of range", "type": "data_error"}]})


# Added before CORS so that CORS is the outer layer and a 413 still carries CORS headers.
app.add_middleware(BodySizeLimitMiddleware)
# Only requests addressed to ALLOWED_HOSTS (HTTP and WebSocket); see config.py for why.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.allowed_host_list)

# Bearer tokens only (no cookies), so credentials mode is not needed. Any chrome-extension:// origin
# is allowed because the extension id differs per install; it still needs a valid token.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"^chrome-extension://[a-p]{32}$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(auth.router)
app.include_router(sessions.router)
app.include_router(qa.router)
app.include_router(alerts.router)


@app.get("/health", tags=["system"])
def health_check():
    return {"status": "ok", "service": APP_NAME}
