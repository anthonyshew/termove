async function fetchUserData(userId) {
  const user = await fetch('/api/users/' + userId)
  const posts = await fetch('/api/posts/' + user.id)
  return { user, posts }
}
