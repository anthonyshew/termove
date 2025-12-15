app.get('/users', async (req, res) => {
  try {
    const users = await db.query('SELECT * FROM users')
    res.json(users)
  } catch (error) {
    console.error(error)
    res.status(500).json({ error: 'Internal server error' })
  }
})
