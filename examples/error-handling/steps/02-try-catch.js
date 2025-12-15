async function loadUserProfile(userId) {
  try {
    const response = await fetch('/api/users/' + userId)
    const user = await response.json()
    return user
  } catch (error) {
    console.error(error)
    return null
  }
}
