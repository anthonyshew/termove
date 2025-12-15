fn process_user(user: &User) -> String {
    format!("{} <{}>", user.name, user.email)
}

fn main() {
    let user = User::new("Alice", "alice@example.com");
    let display = process_user(&user);
    println!("{}", display);
    println!("Original: {}", user.name);
}
