fn process_user(user: User) -> String {
    let name = user.name.clone();
    let email = user.email.clone();
    format!("{} <{}>", name, email)
}

fn main() {
    let user = User::new("Alice", "alice@example.com");
    let display = process_user(user.clone());
    println!("{}", display);
    println!("Original: {}", user.name);
}
