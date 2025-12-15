interface User {
  name: string
  email: string
  age?: number
  role?: string
}

function processEntity<T extends { name: string }>(entity: T): T & { processed: boolean } {
  return {
    ...entity,
    processed: true
  }
}

const user = processEntity<User>({ name: 'Alice', email: 'alice@example.com' })
