function fetchUserData(userId) {
  let userData
  return fetch('/api/users/' + userId)
    .then(user => {
      userData = user
      return fetch('/api/posts/' + user.id)
    })
    .then(posts => {
      return { user: userData, posts }
    })
}
