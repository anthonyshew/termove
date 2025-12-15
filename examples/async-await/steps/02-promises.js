function fetchUserData(userId) {
  return fetch('/api/users/' + userId)
    .then(function(user) {
      return fetch('/api/posts/' + user.id)
        .then(function(posts) {
          return { user, posts }
        })
    })
}
