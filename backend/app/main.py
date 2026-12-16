import logging
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from app.routers.api import router as api_router

fastapi_app = FastAPI(title="TubeMind AI API")

fastapi_app.include_router(api_router)


@fastapi_app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Return unexpected errors as JSON so the frontend can show what went wrong."""
    logging.getLogger("tubemind").exception("Unhandled error on %s", request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": f"Server error while processing the request: {type(exc).__name__}: {exc}"},
    )

app = CORSMiddleware(
    app=fastapi_app,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)