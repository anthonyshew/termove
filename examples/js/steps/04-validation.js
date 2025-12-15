app.get('/users', async (req, res) => {
  try {
    const { limit = 10, offset = 0 } = req.query

    if (limit > 100) {
      return res.status(400).json({ error: 'Limit cannot exceed 100' })
    }

    const users = await db.query('SELECT * FROM users LIMIT ? OFFSET ?', [limit, offset])
    res.json(users)
  } catch (error) {
    console.error(error)
    res.status(500).json({ error: 'Internal server error' })
  }
})
