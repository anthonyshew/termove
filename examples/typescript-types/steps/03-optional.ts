interface User {
  name: string
  email: string
  age?: number
  role?: string
}

function processUser(user: User) {
  return {
    name: user.name,
    email: user.email,
    age: user.age ?? 0,
    role: user.role ?? 'guest'
  }
}
