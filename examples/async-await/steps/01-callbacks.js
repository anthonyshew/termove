function fetchUserData(userId, callback) {
  fetch('/api/users/' + userId, function(err, user) {
    if (err) {
      callback(err)
      return
    }
    fetch('/api/posts/' + user.id, function(err, posts) {
      if (err) {
        callback(err)
        return
      }
      callback(null, { user, posts })
    })
  })
}
