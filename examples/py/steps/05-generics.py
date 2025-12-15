from dataclasses import dataclass
from typing import Optional, TypeVar, Generic, Protocol

class HasId(Protocol):
    id: str

T = TypeVar("T", bound=HasId)

@dataclass
class User:
    id: str
    name: str
    email: str
    age: Optional[int] = None

class Repository(Generic[T]):
    def get(self, id: str) -> Optional[T]: ...
    def get_many(self, ids: list[str]) -> list[T]: ...

class UserRepository(Repository[User]):
    def get(self, id: str) -> Optional[User]:
        return fetch_user(id)
    
    def get_many(self, ids: list[str]) -> list[User]:
        return [u for id in ids if (u := self.get(id))]
