interface User {
  name: string
  email: string
  age?: number
  role?: string
}

type CreateUserInput = Omit<User, 'role'>
type UpdateUserInput = Partial<Pick<User, 'name' | 'email'>>
type ReadonlyUser = Readonly<Required<User>>

function createUser(input: CreateUserInput): User {
  return { ...input, role: 'guest' }
}

function updateUser(id: string, updates: UpdateUserInput): void {
  // update logic
}
