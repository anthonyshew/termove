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
    return { success: true, data: user }
  } catch (error) {
    console.error(error)
    return { success: false, error: error.message }
  }
}

// Usage
const result = await loadUserProfile(123)
if (result.success) {
  console.log(result.data)
} else {
  showError(result.error)
}
