from fastapi import APIRouter

from app.api.deps import AnyUser, PublicDb
from app.schemas.auth import LoginRequest, TokenOut, UserOut
from app.schemas.common import ErrorOut
from app.services import auth as svc

router = APIRouter(prefix="/auth", tags=["Auth"])


@router.post(
    "/login",
    response_model=TokenOut,
    responses={401: {"model": ErrorOut}},
    summary="Exchange username/password for a JWT access token",
)
async def login(body: LoginRequest, db: PublicDb) -> TokenOut:
    return await svc.login(db, body.username, body.password)


@router.get("/me", response_model=UserOut, summary="The signed-in user")
async def me(user: AnyUser) -> UserOut:
    return UserOut(username=user.username, full_name=user.full_name, role=user.role, site_code=user.site_code)
