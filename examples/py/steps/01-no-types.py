def process_user(user):
    return {
        "name": user["name"],
        "email": user["email"],
        "age": user.get("age")
    }

def get_users(ids):
    users = []
    for id in ids:
        user = fetch_user(id)
        users.append(user)
    return users
