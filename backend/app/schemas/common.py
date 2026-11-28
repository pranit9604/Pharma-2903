from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict

T = TypeVar("T")


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    limit: int
    offset: int


class SiteOut(ORMModel):
    site_code: str
    site_name: str
    city: str
    country: str
    timezone: str


class ErrorOut(BaseModel):
    detail: str
