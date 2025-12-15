async function fetchUserData(userId) {
  try {
    const user = await fetch('/api/users/' + userId)
    const posts = await fetch('/api/posts/' + user.id)
    return { user, posts }
  } catch (error) {
    console.error('Failed to fetch:', error)
    throw error
  }
}
