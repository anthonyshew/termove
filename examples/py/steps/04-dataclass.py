from dataclasses import dataclass
from typing import Optional

@dataclass
class User:
    name: str
    email: str
    age: Optional[int] = None

def process_user(user: User) -> User:
    return User(
        name=user.name,
        email=user.email,
        age=user.age
    )

def get_users(ids: list[str]) -> list[User]:
    users: list[User] = []
    for id in ids:
        user: User = fetch_user(id)
        users.append(user)
    return users
