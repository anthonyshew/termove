def process_user(user: dict) -> dict:
    return {
        "name": user["name"],
        "email": user["email"],
        "age": user.get("age")
    }

def get_users(ids: list) -> list:
    users: list = []
    for id in ids:
        user: dict = fetch_user(id)
        users.append(user)
    return users
