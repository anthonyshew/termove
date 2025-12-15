async function loadUserProfile(userId) {
  const response = await fetch('/api/users/' + userId)
  const user = await response.json()
  return user
}
