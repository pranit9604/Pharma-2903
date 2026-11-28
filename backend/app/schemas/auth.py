from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.core.security import Role


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=3, max_length=120, examples=["dr.chen@nyc01"])
    password: str = Field(min_length=1, max_length=256)


class UserOut(BaseModel):
    username: str
    full_name: str
    role: Role
    site_code: str | None


class TokenOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: UserOut
