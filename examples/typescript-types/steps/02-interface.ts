interface User {
  name: string
  email: string
  age: number
}

function processUser(user: User) {
  return {
    name: user.name,
    email: user.email,
    age: user.age
  }
}
