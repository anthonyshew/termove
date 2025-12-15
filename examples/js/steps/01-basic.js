app.get('/users', (req, res) => {
  const users = db.query('SELECT * FROM users')
  res.json(users)
})
