async function loadUserProfile(userId) {
  try {
    const response = await fetch('/api/users/' + userId)

    if (!response.ok) {
      throw new Error('HTTP ' + response.status)
    }

    const user = await response.json()
    return user
  } catch (error) {
    console.error(error)
    return null
  }
}
