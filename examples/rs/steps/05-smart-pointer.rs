use std::rc::Rc;
use std::cell::RefCell;

fn process_user(user: &User) -> String {
    format!("{} <{}>", user.name, user.email)
}

fn get_display_name<'a>(user: &'a User, prefix: &'a str) -> &'a str {
    if prefix.is_empty() { &user.name } else { prefix }
}

fn main() {
    let user = Rc::new(RefCell::new(User::new("Alice", "alice@example.com")));
    
    let user_ref = Rc::clone(&user);
    println!("{}", process_user(&user_ref.borrow()));
    
    user.borrow_mut().email = "new@example.com".to_string();
    println!("Updated: {}", user.borrow().email);
}
