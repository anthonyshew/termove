fn process_user(user: &User) -> String {
    format!("{} <{}>", user.name, user.email)
}

fn update_email(user: &mut User, email: &str) {
    user.email = email.to_string();
}

fn main() {
    let mut user = User::new("Alice", "alice@example.com");
    let display = process_user(&user);
    println!("{}", display);
    update_email(&mut user, "new@example.com");
    println!("Updated: {}", user.email);
}
