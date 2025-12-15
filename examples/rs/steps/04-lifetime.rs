fn process_user(user: &User) -> String {
    format!("{} <{}>", user.name, user.email)
}

fn update_email(user: &mut User, email: &str) {
    user.email = email.to_string();
}

fn get_display_name<'a>(user: &'a User, prefix: &'a str) -> &'a str {
    if prefix.is_empty() { &user.name } else { prefix }
}

fn main() {
    let mut user = User::new("Alice", "alice@example.com");
    let prefix = "Admin";
    let name = get_display_name(&user, prefix);
    println!("Name: {}", name);
    update_email(&mut user, "new@example.com");
}
