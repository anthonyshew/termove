from typing import Optional, TypedDict

class UserDict(TypedDict):
    name: str
    email: str
    age: Optional[int]

def process_user(user: UserDict) -> UserDict:
    return {
        "name": user["name"],
        "email": user["email"],
        "age": user.get("age")
    }

def get_users(ids: list[str]) -> list[UserDict]:
    users: list[UserDict] = []
    for id in ids:
        user: UserDict = fetch_user(id)
        users.append(user)
    return users
