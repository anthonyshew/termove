class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
    this.name = 'ApiError'
  }
}

async function loadUserProfile(userId) {
  try {
    const response = await fetch('/api/users/' + userId)

    if (!response.ok) {
      throw new ApiError(response.status, 'Failed to load user')
    }

    const user = await response.json()
    return user
  } catch (error) {
    console.error(error)
    return null
  }
}
